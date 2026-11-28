// Wirecast Meter: measures the audio Wirecast plays to the Mac's default output device and sends
// the levels to the Wirecast Bridge as JSON over UDP on 127.0.0.1.
//
// It uses a Core Audio process tap (macOS 14.2+) that listens only to Wirecast's own audio to the
// current default output device, so it needs no virtual devices and no routing. Wirecast is found by
// bundle id (any version or bundle name), and the default output is re-checked on every tick, so
// changing the audio interface just moves the tap. The tap never mutes what you hear.
//
// macOS asks once for "System Audio Recording" permission for this app. It must be launched as an
// app (the bridge uses `open`), because that permission belongs to the app that starts the tap.
//
//   WirecastMeter --port 7391 [--parent <pid>] [--interval 50]
//
// Packets: {"ok":true,"device":"Studio 1824c","peak":[-12.1,-12.4],"rms":[-21.3,-22.0],"frames":2400}
// (levels in dBFS, null for silence) or {"ok":false,"status":"no-wirecast"|"error","error":"..."}.

import AudioToolbox
import CoreAudio
import Foundation

// ---------------------------------------------------------------- arguments

var port: UInt16 = 7391
var parentPid: pid_t = 0
var intervalMs = 50
do {
	var it = CommandLine.arguments.dropFirst().makeIterator()
	while let a = it.next() {
		switch a {
		case "--port": port = UInt16(it.next() ?? "") ?? port
		case "--parent": parentPid = pid_t(it.next() ?? "") ?? 0
		case "--interval": intervalMs = max(20, Int(it.next() ?? "") ?? intervalMs)
		default: break
		}
	}
}

// ---------------------------------------------------------------- UDP out

let sock = socket(AF_INET, SOCK_DGRAM, 0)
var dest = sockaddr_in()
dest.sin_family = sa_family_t(AF_INET)
dest.sin_port = port.bigEndian
dest.sin_addr.s_addr = inet_addr("127.0.0.1")

func send(_ obj: [String: Any]) {
	guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
	data.withUnsafeBytes { buf in
		withUnsafePointer(to: &dest) {
			$0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
				_ = sendto(sock, buf.baseAddress, buf.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
			}
		}
	}
}

// ---------------------------------------------------------------- Core Audio helpers

func addr(_ sel: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
	AudioObjectPropertyAddress(mSelector: sel, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

func getValue<T>(_ obj: AudioObjectID, _ sel: AudioObjectPropertySelector, _ initial: T) -> T? {
	var a = addr(sel)
	var v = initial
	var size = UInt32(MemoryLayout<T>.size)
	return AudioObjectGetPropertyData(obj, &a, 0, nil, &size, &v) == noErr ? v : nil
}

func getString(_ obj: AudioObjectID, _ sel: AudioObjectPropertySelector) -> String? {
	var a = addr(sel)
	var v: Unmanaged<CFString>?
	var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
	guard AudioObjectGetPropertyData(obj, &a, 0, nil, &size, &v) == noErr, let s = v else { return nil }
	return s.takeRetainedValue() as String
}

let system = AudioObjectID(kAudioObjectSystemObject)

/** Core Audio's process object for the running Wirecast, whatever its bundle is named. */
func findWirecast() -> AudioObjectID? {
	var a = addr(kAudioHardwarePropertyProcessObjectList)
	var size: UInt32 = 0
	guard AudioObjectGetPropertyDataSize(system, &a, 0, nil, &size) == noErr else { return nil }
	var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
	guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &ids) == noErr else { return nil }
	return ids.first { getString($0, kAudioProcessPropertyBundleID) == "net.telestream.wirecast" }
}

func defaultOutput() -> (uid: String, name: String)? {
	guard let dev = getValue(system, kAudioHardwarePropertyDefaultOutputDevice, AudioObjectID(0)), dev != 0,
		let uid = getString(dev, kAudioDevicePropertyDeviceUID)
	else { return nil }
	return (uid, getString(dev, kAudioObjectPropertyName) ?? uid)
}

// ---------------------------------------------------------------- the tap

final class Levels {
	private let lock = NSLock()
	private var peak: [Float] = [0, 0]
	private var sumSq: [Double] = [0, 0]
	private var frames = 0

	func add(_ abl: UnsafeMutableAudioBufferListPointer) {
		lock.lock()
		defer { lock.unlock() }
		if abl.count == 1 {
			// Interleaved: L R L R ...
			let b = abl[0]
			guard let d = b.mData else { return }
			let ch = max(Int(b.mNumberChannels), 1)
			let f = d.assumingMemoryBound(to: Float.self)
			let n = Int(b.mDataByteSize) / 4
			for i in 0..<n {
				let c = min(i % ch, 1)
				let v = abs(f[i])
				if v > peak[c] { peak[c] = v }
				sumSq[c] += Double(v * v)
			}
			frames += n / ch
			if ch == 1 { peak[1] = peak[0]; sumSq[1] = sumSq[0] }
		} else {
			for (c, b) in abl.prefix(2).enumerated() {
				guard let d = b.mData else { continue }
				let f = d.assumingMemoryBound(to: Float.self)
				let n = Int(b.mDataByteSize) / 4
				for i in 0..<n {
					let v = abs(f[i])
					if v > peak[c] { peak[c] = v }
					sumSq[c] += Double(v * v)
				}
				if c == 0 { frames += n }
			}
		}
	}

	/** Levels since the last call, in dBFS (nil = silence), then reset. */
	func take() -> (peak: [Double?], rms: [Double?], frames: Int) {
		lock.lock()
		defer { peak = [0, 0]; sumSq = [0, 0]; frames = 0; lock.unlock() }
		let db = { (x: Double) -> Double? in x > 0 ? (20 * log10(x) * 10).rounded() / 10 : nil }
		let n = Double(max(frames, 1))
		return ([db(Double(peak[0])), db(Double(peak[1]))], [db((sumSq[0] / n).squareRoot()), db((sumSq[1] / n).squareRoot())], frames)
	}
}

final class Tap {
	let process: AudioObjectID
	let deviceUID: String
	let deviceName: String
	let levels = Levels()
	private var tapID = AudioObjectID(kAudioObjectUnknown)
	private var aggID = AudioObjectID(kAudioObjectUnknown)
	private var procID: AudioDeviceIOProcID?

	init(process: AudioObjectID, deviceUID: String, deviceName: String) throws {
		self.process = process
		self.deviceUID = deviceUID
		self.deviceName = deviceName

		let desc = CATapDescription(stereoMixdownOfProcesses: [process])
		desc.uuid = UUID()
		desc.isPrivate = true
		desc.muteBehavior = .unmuted
		desc.deviceUID = deviceUID
		desc.stream = 0
		try check(AudioHardwareCreateProcessTap(desc, &tapID), "create tap")

		let agg: [String: Any] = [
			kAudioAggregateDeviceNameKey: "Wirecast Meter",
			kAudioAggregateDeviceUIDKey: "com.quincyowen.wirecast-meter." + UUID().uuidString,
			kAudioAggregateDeviceIsPrivateKey: true,
			kAudioAggregateDeviceIsStackedKey: false,
			kAudioAggregateDeviceTapAutoStartKey: true,
			kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: desc.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]],
		]
		try check(AudioHardwareCreateAggregateDevice(agg as CFDictionary, &aggID), "create aggregate device")

		let levels = self.levels
		try check(
			AudioDeviceCreateIOProcIDWithBlock(&procID, aggID, nil) { _, inData, _, _, _ in
				levels.add(UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: inData)))
			}, "create IO proc")
		try check(AudioDeviceStart(aggID, procID), "start")
	}

	private func check(_ err: OSStatus, _ what: String) throws {
		if err != noErr {
			stop()
			throw NSError(domain: "WirecastMeter", code: Int(err), userInfo: [NSLocalizedDescriptionKey: "\(what) failed (\(err))"])
		}
	}

	func stop() {
		if let p = procID {
			AudioDeviceStop(aggID, p)
			AudioDeviceDestroyIOProcID(aggID, p)
			procID = nil
		}
		if aggID != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(aggID); aggID = AudioObjectID(kAudioObjectUnknown) }
		if tapID != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tapID); tapID = AudioObjectID(kAudioObjectUnknown) }
	}
}

// ---------------------------------------------------------------- main loop

var tap: Tap?
var lastError = ""
var retryAt = Date.distantPast

func tick() {
	if parentPid > 0 && kill(parentPid, 0) != 0 {
		tap?.stop()
		exit(0)
	}
	guard let wc = findWirecast() else {
		tap?.stop()
		tap = nil
		send(["ok": false, "status": "no-wirecast"])
		return
	}
	guard let out = defaultOutput() else {
		send(["ok": false, "status": "error", "error": "No default output device"])
		return
	}
	// Rebuild when Wirecast restarts or the default output changes.
	if let t = tap, t.process != wc || t.deviceUID != out.uid {
		t.stop()
		tap = nil
	}
	if tap == nil {
		guard Date() >= retryAt else {
			send(["ok": false, "status": "error", "error": lastError])
			return
		}
		do {
			tap = try Tap(process: wc, deviceUID: out.uid, deviceName: out.name)
			lastError = ""
		} catch {
			lastError = error.localizedDescription
			retryAt = Date().addingTimeInterval(2)
			send(["ok": false, "status": "error", "error": lastError])
			return
		}
	}
	let t = tap!
	let l = t.levels.take()
	send([
		"ok": true, "device": t.deviceName,
		"peak": l.peak.map { $0 as Any? ?? NSNull() }, "rms": l.rms.map { $0 as Any? ?? NSNull() }, "frames": l.frames,
	])
}

// Keep the timer on time while the app runs in the background (no App Nap).
let activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "Live audio meter")
signal(SIGTERM) { _ in tap?.stop(); exit(0) }
signal(SIGINT) { _ in tap?.stop(); exit(0) }
Timer.scheduledTimer(withTimeInterval: Double(intervalMs) / 1000, repeats: true) { _ in tick() }
RunLoop.main.run()
