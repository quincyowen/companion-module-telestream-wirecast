// Wirecast Bridge: a menu-bar app that runs the Wirecast Bridge (bundled Node.js + wirecast-bridge.mjs)
// and the Wirecast Meter helper, starts at login, and shows which macOS permissions are still missing.
//
// Everything the bridge starts (node, osascript, WirecastMeter) runs as a child of this app, so macOS
// asks for and remembers each permission for "Wirecast Bridge" itself.

import AppKit
import ApplicationServices
import ServiceManagement

let bridgePort = 7390
let wirecastBundleID = "net.telestream.wirecast"
let systemEventsBundleID = "com.apple.systemevents"
let oldAgentLabel = "com.quincyowen.wirecast-bridge"
let logURL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/Wirecast Bridge.log")

// ---------------------------------------------------------------- settings

enum Settings {
	static var token: String {
		get { UserDefaults.standard.string(forKey: "token") ?? "" }
		set { UserDefaults.standard.set(newValue, forKey: "token") }
	}
	static var welcomed: Bool {
		get { UserDefaults.standard.bool(forKey: "welcomed") }
		set { UserDefaults.standard.set(newValue, forKey: "welcomed") }
	}
}

// ---------------------------------------------------------------- the bridge process

final class Bridge {
	private var process: Process?
	private var stopping = false
	private var restartDelay: TimeInterval = 1
	private(set) var lastError = ""
	var onChange: (() -> Void)?

	var isRunning: Bool { process?.isRunning ?? false }

	private var helpers: URL { Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers") }

	func start() {
		guard process == nil else { return }
		stopping = false
		let node = helpers.appendingPathComponent("node")
		let script = Bundle.main.resourceURL!.appendingPathComponent("bridge/wirecast-bridge.mjs")
		let p = Process()
		p.executableURL = node
		p.arguments = [script.path]
		var env = ProcessInfo.processInfo.environment
		env["PORT"] = String(bridgePort)
		env["TOKEN"] = Settings.token
		env["HOST"] = Settings.token.isEmpty ? "127.0.0.1" : "0.0.0.0"
		env["METER_BIN"] = helpers.appendingPathComponent("WirecastMeter").path
		p.environment = env

		FileManager.default.createFile(atPath: logURL.path, contents: nil, attributes: nil)
		let log = try? FileHandle(forWritingTo: logURL)
		log?.seekToEndOfFile()
		let errPipe = Pipe()
		p.standardOutput = log
		p.standardError = errPipe
		errPipe.fileHandleForReading.readabilityHandler = { [weak self] h in
			let data = h.availableData
			guard !data.isEmpty else { return }
			log?.write(data)
			if let s = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
				let line = s.components(separatedBy: "\n").last(where: { $0.contains("Error") || $0.contains("EADDRINUSE") }) ?? ""
				if !line.isEmpty { DispatchQueue.main.async { self?.lastError = line } }
			}
		}
		p.terminationHandler = { [weak self] _ in
			DispatchQueue.main.async {
				guard let self else { return }
				self.process = nil
				self.onChange?()
				if !self.stopping {
					// Restart after a crash, backing off up to 30 s.
					DispatchQueue.main.asyncAfter(deadline: .now() + self.restartDelay) { self.start() }
					self.restartDelay = min(30, self.restartDelay * 2)
				}
			}
		}
		do {
			try p.run()
			process = p
			lastError = ""
			DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
				if self?.process === p { self?.restartDelay = 1 }
			}
		} catch {
			lastError = "Could not start the bridge: \(error.localizedDescription)"
		}
		onChange?()
	}

	func stop() {
		stopping = true
		process?.terminate()
		process = nil
	}

	func restart() {
		guard let p = process else { return start() }
		stopping = true
		p.terminationHandler = { [weak self] _ in DispatchQueue.main.async { self?.process = nil; self?.start() } }
		p.terminate()
	}
}

// ---------------------------------------------------------------- status checks

struct Status {
	var bridgeUp = false
	var wirecastRunning = false
	var meter = ""
	var meterOK = false
	var accessibility = false
	var automationWirecast: OSStatus = OSStatus(procNotFound)
	var automationSystemEvents: OSStatus = OSStatus(procNotFound)
}

/** Whether this app may send Apple Events to the app with this bundle id (noErr, errAEEventNotPermitted, or -1744 "would ask"). */
func automationPermission(_ bundleID: String, ask: Bool) -> OSStatus {
	let target = NSAppleEventDescriptor(bundleIdentifier: bundleID)
	return AEDeterminePermissionToAutomateTarget(target.aeDesc, typeWildCard, typeWildCard, ask)
}

func get(_ path: String) async -> [String: Any]? {
	guard let url = URL(string: "http://127.0.0.1:\(bridgePort)\(path)") else { return nil }
	var req = URLRequest(url: url, timeoutInterval: 3)
	if !Settings.token.isEmpty { req.setValue(Settings.token, forHTTPHeaderField: "x-token") }
	guard let (data, _) = try? await URLSession.shared.data(for: req) else { return nil }
	return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
}

func checkStatus() async -> Status {
	var s = Status()
	s.accessibility = AXIsProcessTrusted()
	s.automationSystemEvents = automationPermission(systemEventsBundleID, ask: false)
	if let h = await get("/health") {
		s.bridgeUp = h["ok"] as? Bool ?? false
		s.wirecastRunning = h["wirecastRunning"] as? Bool ?? false
	}
	if s.wirecastRunning { s.automationWirecast = automationPermission(wirecastBundleID, ask: false) }
	if s.bridgeUp, let m = await get("/meters") {
		s.meterOK = m["available"] as? Bool ?? false
		s.meter = s.meterOK ? (m["device"] as? String ?? "") : (m["status"] as? String ?? "")
	}
	return s
}

func openSettings(_ anchor: String) {
	NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?\(anchor)")!)
}

// ---------------------------------------------------------------- the app

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
	let bridge = Bridge()
	var statusItem: NSStatusItem!
	var status = Status()
	var timer: Timer?
	var askedAutomation = Set<String>()

	func applicationDidFinishLaunching(_ notification: Notification) {
		statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
		let menu = NSMenu()
		menu.delegate = self
		statusItem.menu = menu
		bridge.onChange = { [weak self] in self?.refreshIcon() }
		if oldAgentInstalled() {
			// The old command-line bridge holds the same port; offer to remove it before starting.
			offerToRemoveOldAgent()
		}
		bridge.start()
		refreshIcon()
		timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.poll() }
		poll()
		if !Settings.welcomed { DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.welcome() } }
	}

	func applicationWillTerminate(_ notification: Notification) {
		bridge.stop()
	}

	func poll() {
		Task { @MainActor in
			self.status = await checkStatus()
			self.refreshIcon()
			self.askForAutomationIfNeeded()
		}
	}

	/**
	 * macOS only shows its "control Wirecast / System Events" prompt when asked, so ask once per launch
	 * as soon as Wirecast is running, instead of waiting for someone to find the menu. The question
	 * blocks until answered, so it runs off the main thread.
	 */
	func askForAutomationIfNeeded() {
		let wouldAsk = OSStatus(errAEEventWouldRequireUserConsent)
		var targets: [String] = []
		if status.wirecastRunning && status.automationWirecast == wouldAsk { targets.append(wirecastBundleID) }
		if status.wirecastRunning && status.automationSystemEvents == wouldAsk { targets.append(systemEventsBundleID) }
		targets = targets.filter { !askedAutomation.contains($0) }
		guard !targets.isEmpty else { return }
		askedAutomation.formUnion(targets)
		DispatchQueue.global(qos: .userInitiated).async {
			for t in targets { _ = automationPermission(t, ask: true) }
			DispatchQueue.main.async { self.bridge.restart(); self.poll() }
		}
	}

	/** Opening the app again (e.g. from Applications) shows its status, in case the menu-bar icon is hidden. */
	func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
		showStatusWindow()
		return false
	}

	func showStatusWindow() {
		let mark = { (ok: Bool) in ok ? "✓" : "⚠︎" }
		let lines = [
			"\(mark(status.bridgeUp)) Bridge " + (status.bridgeUp ? "running on port \(bridgePort)" : "not running"),
			"\(mark(status.wirecastRunning)) Wirecast " + (status.wirecastRunning ? "is running" : "is not running"),
			"\(mark(status.automationWirecast == noErr || !status.wirecastRunning)) Control Wirecast",
			"\(mark(status.automationSystemEvents == noErr)) System Events (NDI, transitions)",
			"\(mark(status.accessibility)) Accessibility (NDI, transitions)",
			"\(mark(status.meterOK)) Audio meter" + (status.meterOK ? ": \(status.meter)" : ""),
		]
		let fixes: [(Bool, String, () -> Void)] = [
			(status.automationWirecast != noErr && status.wirecastRunning, "Allow Control of Wirecast", fixWirecastAutomation),
			(status.automationSystemEvents != noErr, "Allow System Events", fixSystemEvents),
			(!status.accessibility, "Allow Accessibility", fixAccessibility),
			(!status.meterOK && status.bridgeUp, "Check System Audio Recording", fixAudio),
		]
		let next = fixes.first { $0.0 }
		let a = NSAlert()
		a.messageText = "Wirecast Bridge"
		a.informativeText = lines.joined(separator: "\n") + "\n\nThe same list is in the Wirecast Bridge menu (camera icon, right side of the menu bar)."
		if let next { a.addButton(withTitle: next.1) }
		a.addButton(withTitle: "OK")
		NSApp.activate(ignoringOtherApps: true)
		if a.runModal() == .alertFirstButtonReturn, let next { next.2() }
	}

	var problems: Bool {
		!status.bridgeUp || !status.wirecastRunning || !status.accessibility || status.automationWirecast != noErr
			|| status.automationSystemEvents != noErr || !status.meterOK
	}

	func refreshIcon() {
		let name = !status.bridgeUp ? "video.slash" : problems ? "exclamationmark.triangle" : "video"
		let img = NSImage(systemSymbolName: name, accessibilityDescription: "Wirecast Bridge")
		img?.isTemplate = true
		statusItem.button?.image = img
		statusItem.button?.toolTip = status.bridgeUp ? "Wirecast Bridge is running" : "Wirecast Bridge is not running"
	}

	// The menu is rebuilt each time it opens, so it always shows the current state.
	func menuNeedsUpdate(_ menu: NSMenu) {
		menu.removeAllItems()
		let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
		menu.addItem(info("Wirecast Bridge \(version)"))
		let net = Settings.token.isEmpty ? "this Mac only" : "network, with token"
		if status.bridgeUp {
			menu.addItem(info("✓ Bridge running (port \(bridgePort), \(net))"))
		} else {
			menu.addItem(info("⚠︎ Bridge not running" + (bridge.lastError.isEmpty ? "" : ": \(bridge.lastError.prefix(60))")))
		}
		menu.addItem(info(status.wirecastRunning ? "✓ Wirecast is running" : "⚠︎ Wirecast is not running"))

		menu.addItem(.separator())
		menu.addItem(info("Permissions"))
		menu.addItem(check(
			status.automationWirecast == noErr || !status.wirecastRunning, ok: "Control Wirecast",
			fix: "Allow control of Wirecast…", action: #selector(fixWirecastAutomation)))
		menu.addItem(check(
			status.automationSystemEvents == noErr, ok: "Read Wirecast's menus (System Events)",
			fix: "Allow System Events (NDI, transitions)…", action: #selector(fixSystemEvents)))
		menu.addItem(check(
			status.accessibility, ok: "Accessibility (NDI, transitions)", fix: "Allow Accessibility…",
			action: #selector(fixAccessibility)))
		menu.addItem(check(
			status.meterOK, ok: "Audio meter: \(status.meter)",
			fix: "Audio meter: \(status.meter.isEmpty ? "starting" : status.meter). Check System Audio Recording…",
			action: #selector(fixAudio)))

		menu.addItem(.separator())
		let login = NSMenuItem(title: "Start at Login", action: #selector(toggleLogin), keyEquivalent: "")
		login.state = SMAppService.mainApp.status == .enabled ? .on : .off
		menu.addItem(login)
		let network = NSMenuItem(title: "Allow Other Computers…", action: #selector(toggleNetwork), keyEquivalent: "")
		network.state = Settings.token.isEmpty ? .off : .on
		menu.addItem(network)
		if !Settings.token.isEmpty { menu.addItem(item("Copy Token", #selector(copyToken))) }
		if oldAgentInstalled() { menu.addItem(item("Remove Old Command-Line Bridge…", #selector(removeOldAgentAction))) }

		menu.addItem(.separator())
		menu.addItem(item("Open Log", #selector(openLog)))
		menu.addItem(item("Restart Bridge", #selector(restartBridge)))
		menu.addItem(item("Quit Wirecast Bridge", #selector(quit), key: "q"))
	}

	func info(_ title: String) -> NSMenuItem {
		let i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
		i.isEnabled = false
		return i
	}

	func item(_ title: String, _ action: Selector, key: String = "") -> NSMenuItem {
		let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
		i.target = self
		return i
	}

	func check(_ good: Bool, ok: String, fix: String, action: Selector) -> NSMenuItem {
		good ? info("✓ " + ok) : item("⚠︎ " + fix, action)
	}

	// ---------------------------------------------------------------- actions

	@objc func fixWirecastAutomation() {
		if !status.wirecastRunning { return alert("Open Wirecast first", "Wirecast Bridge asks for permission the first time it talks to Wirecast.") }
		if automationPermission(wirecastBundleID, ask: true) != noErr { openSettings("Privacy_Automation") }
		poll()
	}

	@objc func fixSystemEvents() {
		if automationPermission(systemEventsBundleID, ask: true) != noErr { openSettings("Privacy_Automation") }
		poll()
	}

	@objc func fixAccessibility() {
		let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
		if !AXIsProcessTrustedWithOptions(opts) { openSettings("Privacy_Accessibility") }
		alert(
			"Turn on Wirecast Bridge in Accessibility",
			"In System Settings > Privacy & Security > Accessibility, switch on Wirecast Bridge. Then choose Restart Bridge from the menu.")
	}

	@objc func fixAudio() {
		openSettings("Privacy_AudioCapture")
		alert(
			"Allow Wirecast Bridge to record system audio",
			"In System Settings > Privacy & Security > Screen & System Audio Recording, add Wirecast Bridge under \"System Audio Recording Only\". The meter measures what Wirecast plays to this Mac's default output, so it shows nothing while Wirecast's monitor audio is muted.")
	}

	@objc func toggleLogin() {
		do {
			if SMAppService.mainApp.status == .enabled {
				try SMAppService.mainApp.unregister()
			} else {
				try SMAppService.mainApp.register()
				if SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
			}
		} catch {
			alert("Could not change Start at Login", error.localizedDescription)
		}
	}

	@objc func toggleNetwork() {
		if !Settings.token.isEmpty {
			let a = NSAlert()
			a.messageText = "Stop allowing other computers?"
			a.informativeText = "Companion on other computers will no longer reach this bridge. Companion on this Mac keeps working."
			a.addButton(withTitle: "Stop Allowing")
			a.addButton(withTitle: "Cancel")
			NSApp.activate(ignoringOtherApps: true)
			guard a.runModal() == .alertFirstButtonReturn else { return }
			Settings.token = ""
			bridge.restart()
			return
		}
		let a = NSAlert()
		a.messageText = "Allow Companion on other computers"
		a.informativeText =
			"The bridge will accept connections on port \(bridgePort) from your network, but only with this token. In Companion, set the Wirecast connection's Bridge address to this Mac's IP address and enter the same token.\n\nThe connection is not encrypted, so only use this on your own network."
		let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
		field.stringValue = UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(16).lowercased()
		a.accessoryView = field
		a.addButton(withTitle: "Allow")
		a.addButton(withTitle: "Cancel")
		NSApp.activate(ignoringOtherApps: true)
		guard a.runModal() == .alertFirstButtonReturn else { return }
		let token = field.stringValue.trimmingCharacters(in: .whitespaces)
		guard !token.isEmpty else { return }
		Settings.token = token
		bridge.restart()
	}

	@objc func copyToken() {
		NSPasteboard.general.clearContents()
		NSPasteboard.general.setString(Settings.token, forType: .string)
	}

	@objc func openLog() { NSWorkspace.shared.open(logURL) }
	@objc func restartBridge() { bridge.restart() }
	@objc func quit() { NSApp.terminate(nil) }

	func alert(_ title: String, _ text: String) {
		let a = NSAlert()
		a.messageText = title
		a.informativeText = text
		NSApp.activate(ignoringOtherApps: true)
		a.runModal()
	}

	func welcome() {
		Settings.welcomed = true
		let a = NSAlert()
		a.messageText = "Wirecast Bridge is running"
		a.informativeText =
			"It lets Bitfocus Companion control Wirecast on this Mac. Look for its icon in the menu bar: it lists anything macOS still needs you to allow, with a button for each.\n\nStart Wirecast Bridge automatically when you log in?"
		a.addButton(withTitle: "Start at Login")
		a.addButton(withTitle: "Not Now")
		NSApp.activate(ignoringOtherApps: true)
		if a.runModal() == .alertFirstButtonReturn { toggleLogin() }
		if !AXIsProcessTrusted() { fixAccessibility() }
	}

	// ---------------------------------------------------------------- the old command-line install

	var oldAgentPlist: URL {
		FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents/\(oldAgentLabel).plist")
	}

	func oldAgentInstalled() -> Bool { FileManager.default.fileExists(atPath: oldAgentPlist.path) }

	func offerToRemoveOldAgent() {
		let a = NSAlert()
		a.messageText = "Replace the command-line Wirecast Bridge?"
		a.informativeText =
			"An older Wirecast Bridge set up from Terminal is installed as a login item and uses the same port. Wirecast Bridge (this app) replaces it. Your bridge folder is left in place."
		a.addButton(withTitle: "Replace")
		a.addButton(withTitle: "Keep Old One")
		NSApp.activate(ignoringOtherApps: true)
		if a.runModal() == .alertFirstButtonReturn { removeOldAgent() }
	}

	@objc func removeOldAgentAction() {
		offerToRemoveOldAgent()
		bridge.restart()
	}

	func removeOldAgent() {
		let p = Process()
		p.executableURL = URL(fileURLWithPath: "/bin/launchctl")
		p.arguments = ["bootout", "gui/\(getuid())/\(oldAgentLabel)"]
		try? p.run()
		p.waitUntilExit()
		try? FileManager.default.removeItem(at: oldAgentPlist)
		Thread.sleep(forTimeInterval: 1) // let the old bridge release the port
	}
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
