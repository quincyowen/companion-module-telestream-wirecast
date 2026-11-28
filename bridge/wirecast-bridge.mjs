#!/usr/bin/env node
/**
 * Wirecast Bridge: a tiny HTTP server that runs on the Mac where Wirecast is installed.
 *
 * Wirecast has no network API. On Mac it is scripted locally through AppleScript
 * (the "Wirecast Scripting" suite: go, active/live/preview shot, auto live, start/stop
 * broadcasting and recording, snapshot, playlist next/previous). This bridge wraps those
 * calls in a small JSON API so the Companion module can run on any machine.
 *
 *   node wirecast-bridge.mjs                  # listens on 127.0.0.1:7390
 *   TOKEN=secret HOST=0.0.0.0 node wirecast-bridge.mjs   # reachable from other machines
 *   node wirecast-bridge.mjs --mock           # simulated Wirecast, for testing without it
 *   node wirecast-bridge.mjs --selftest       # run each AppleScript read against real Wirecast
 *
 * Settings (environment): PORT (7390), HOST, TOKEN, DOCUMENT (name; default = first document),
 * METERS=0 to turn audio meters off.
 *
 * Audio meters come from WirecastMeter.app (next to this file, built from meter/), which taps the
 * audio Wirecast plays to the Mac's default output. The bridge starts it the first time /meters is
 * asked for and it quits when the bridge stops.
 *
 * Wirecast does not expose streaming or recording state to AppleScript, so the bridge
 * reports the state of the last start/stop command it sent ("assumed").
 *
 * NDI output is not in Wirecast's scripting dictionary either. The bridge reads and clicks
 * Output > NDI™ Output > Start/Stop through System Events, which needs Accessibility permission
 * for whatever runs the bridge (Terminal, or node when started by launchd).
 *
 * Wirecast 16.5.3 also returns nothing for the "active transition popup" and "transition speed"
 * properties, so the transition (Cut, Smooth, ...) and its speed are read from and set through
 * the Switch menu the same way.
 */
import http from 'node:http'
import dgram from 'node:dgram'
import { existsSync } from 'node:fs'
import { spawn, execFile } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const TAB = '\t'

// ---------------------------------------------------------------- AppleScript helpers

/** Quote a JS string as an AppleScript string literal. */
export function asString(s) {
	return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

function asInt(n) {
	const v = Number(n)
	if (!Number.isInteger(v)) throw new Error(`Expected an integer, got ${n}`)
	return String(v)
}

function asBool(b) {
	return b ? 'true' : 'false'
}

function docRef(documentName) {
	return documentName ? `document ${asString(documentName)}` : 'document 1'
}

/**
 * Script fragment that sets theDoc, theLayer (by id) and optionally theShot (by id or name).
 * Wirecast rejects "every ..." and "count of ..." on its collections, so everything is found by
 * stepping through indexes until Wirecast reports there are no more.
 */
function locate({ documentName, layerId, shotId, shotName }) {
	let s = `set theDoc to ${docRef(documentName)}\n`
	if (layerId != null) {
		s += `set theLayer to missing value\n`
		s += `set li to 0\n`
		s += `repeat\n`
		s += `  set li to li + 1\n`
		s += `  try\n`
		s += `    set cand to layer li of theDoc\n`
		s += `    set cid to id of cand\n`
		s += `  on error\n`
		s += `    exit repeat\n`
		s += `  end try\n`
		s += `  if cid is ${asInt(layerId)} then\n`
		s += `    set theLayer to cand\n`
		s += `    exit repeat\n`
		s += `  end if\n`
		s += `end repeat\n`
		s += `if theLayer is missing value then error "Layer ${asInt(layerId)} not found"\n`
		if (shotId != null || shotName != null) {
			s += `set theShot to missing value\n`
			s += `set si to 0\n`
			s += `repeat\n`
			s += `  set si to si + 1\n`
			s += `  try\n`
			s += `    set cand to shot si of theLayer\n`
			s += `    set cname to name of cand\n`
			s += `    set cid to id of cand\n`
			s += `  on error\n`
			s += `    exit repeat\n`
			s += `  end try\n`
			s += shotId != null ? `  if cid is ${asInt(shotId)} then\n` : `  if cname is ${asString(shotName)} then\n`
			s += `    set theShot to cand\n`
			s += `    exit repeat\n`
			s += `  end if\n`
			s += `end repeat\n`
			s += `if theShot is missing value then error "Shot not found"\n`
		}
	}
	return s
}

export function stateScript({ documentName, withShots, app = 'application "Wirecast"' }) {
	return `
tell ${app}
  set theDoc to ${docRef(documentName)}
  set out to ""
  repeat with n from 1 to 20
    try
      set dn to name of document n
    on error
      exit repeat
    end try
    set out to out & "DOCNAME" & tab & dn & linefeed
  end repeat
  set isMuted to false
  try
    set isMuted to audio muted to speaker of theDoc
  end try
  set speedTxt to ""
  try
    set speedTxt to transition speed of theDoc as text
  end try
  set popupIdx to ""
  try
    set popupIdx to active transition popup of theDoc as text
  end try
  set autoLv to false
  try
    set autoLv to auto live of theDoc
  end try
  set out to out & "DOC" & tab & (name of theDoc) & tab & (id of theDoc as text) & tab & (autoLv as text) & tab & (isMuted as text) & tab & speedTxt & tab & popupIdx & linefeed
  set li to 0
  repeat
    set li to li + 1
    try
      set theLayer to layer li of theDoc
      set lid to id of theLayer as text
      set lname to name of theLayer
    on error
      exit repeat
    end try
    set liveId to ""
    set liveName to ""
    set prevId to ""
    set prevName to ""
    try
      set sh to live shot of theLayer
      set liveId to id of sh as text
      set liveName to name of sh
    end try
    try
      set sh to preview shot of theLayer
      set prevId to id of sh as text
      set prevName to name of sh
    end try
    set out to out & "LAYER" & tab & lid & tab & lname & tab & liveId & tab & liveName & tab & prevId & tab & prevName & linefeed
${
	withShots
		? `    set si to 0
    repeat
      set si to si + 1
      try
        set sh to shot si of theLayer
        set sid to id of sh as text
        set sname to name of sh
      on error
        exit repeat
      end try
      set isPl to false
      try
        set isPl to playlist of sh
      end try
      set out to out & "SHOT" & tab & lid & tab & sid & tab & sname & tab & (isPl as text) & linefeed
    end repeat
`
		: ''
}  end repeat
  return out
end tell`
}

const clean = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim()

export function parseState(text, withShots) {
	const state = { document: null, documents: [], layers: [] }
	const byLayer = new Map()
	for (const line of text.split(/\r?\n|\r/)) {
		if (!line) continue
		const p = line.split(TAB)
		switch (p[0]) {
			case 'DOCNAME':
				state.documents.push(clean(p[1]))
				break
			case 'DOC':
				state.document = {
					name: clean(p[1]),
					id: Number(p[2]),
					autoLive: p[3] === 'true',
					monitorMuted: p[4] === 'true',
					transitionSpeed: clean(p[5]),
					transitionPopup: p[6] ? Number(p[6]) : null,
				}
				break
			case 'LAYER': {
				const layer = {
					id: Number(p[1]),
					name: clean(p[2]),
					live: p[3] ? { id: Number(p[3]), name: clean(p[4]) } : null,
					preview: p[5] ? { id: Number(p[5]), name: clean(p[6]) } : null,
					shots: withShots ? [] : undefined,
				}
				byLayer.set(layer.id, layer)
				state.layers.push(layer)
				break
			}
			case 'SHOT': {
				const layer = byLayer.get(Number(p[1]))
				if (layer && layer.shots) layer.shots.push({ id: Number(p[2]), name: clean(p[3]), playlist: p[4] === 'true' })
				break
			}
		}
	}
	return state
}

export function commandScript(cmd, ctx) {
	const documentName = ctx.documentName
	const app = ctx.app || 'application "Wirecast"'
	const tell = (body) => `tell ${app}\n${body}\nend tell`
	const loc = (extra = {}) => locate({ documentName, ...extra })
	switch (cmd.cmd) {
		case 'take': {
			// live:true  -> put the shot in preview, then Go (unless auto live already made it live)
			// live:false -> preview only (if auto live is on, Wirecast takes it live on its own)
			let s = loc({ layerId: cmd.layerId, shotId: cmd.shotId, shotName: cmd.shotName })
			s += `set active shot of theLayer to theShot\n`
			if (cmd.live) s += `if (auto live of theDoc) is false then go theLayer`
			return tell(s)
		}
		case 'go':
			return tell(loc(cmd.layerId != null ? { layerId: cmd.layerId } : {}) + `go ${cmd.layerId != null ? 'theLayer' : 'theDoc'}`)
		case 'autoLive':
			return tell(loc() + `set auto live of theDoc to ${asBool(cmd.value)}`)
		case 'monitorMute':
			return tell(loc() + `set audio muted to speaker of theDoc to ${asBool(cmd.value)}`)
		case 'transitionSpeed':
			return tell(loc() + `set transition speed of theDoc to ${asString(cmd.value)}`)
		case 'transitionPopup':
			return tell(loc() + `set active transition popup of theDoc to ${asInt(cmd.value)}`)
		case 'broadcast':
			return tell(loc() + `${cmd.value === 'start' ? 'start' : 'stop'} broadcasting theDoc`)
		case 'record':
			return tell(loc() + `${cmd.value === 'start' ? 'start' : 'stop'} recording theDoc`)
		case 'snapshot':
			return tell(loc() + `save snapshot theDoc to ${asString(cmd.path)}`)
		case 'playlist':
			return tell(loc({ layerId: cmd.layerId }) + `set pl to live shot of theLayer\n${cmd.direction === 'prev' ? 'PreviousShot' : 'NextShot'} pl`)
		default:
			throw new Error(`Unknown command ${cmd.cmd}`)
	}
}

// ---------------------------------------------------------------- NDI (menu scripting)

// Wirecast 16.5.3: Output > "NDI™ Output" > first item is "Start" (expected to read "Stop" while on).
function ndiItemRef(pid) {
	return `tell application "System Events" to tell (first process whose unix id is ${asInt(pid)})
  set ndiItem to first menu item of menu 1 of menu bar item "Output" of menu bar 1 whose name starts with "NDI"
  set t to menu item 1 of menu 1 of ndiItem
  set lbl to name of t
  set mk to ""
  try
    set mk to value of attribute "AXMenuItemMarkChar" of t
  end try
  if mk is missing value then set mk to ""
`
}

export function ndiStateScript(pid) {
	return ndiItemRef(pid) + `  return lbl & tab & mk
end tell`
}

/** value: 'start' | 'stop' | 'toggle'. Start and stop only click when the item says so. */
export function ndiCommandScript(pid, value) {
	const cond = value === 'start' ? 'lbl starts with "Start"' : value === 'stop' ? 'lbl starts with "Stop"' : 'true'
	return ndiItemRef(pid) + `  if ${cond} then click t
  return lbl
end tell`
}

/** On if the item says Stop or carries a checkmark, off if it says Start, otherwise unknown (null). */
export function parseNdi(text) {
	const [label = '', mark = ''] = String(text).replace(/[\r\n]+$/, '').split(TAB)
	const on = /^stop/i.test(label) || mark.trim() !== '' ? true : /^start/i.test(label) ? false : null
	return { on, label: clean(label) }
}

// ---------------------------------------------------------------- Switch menu (transitions)

// Wirecast 16.5.3 Switch menu: Go, ---, then one item per transition slot (Cut, Smooth, Windshield
// Wipe; the active one is checked; Smooth is a submenu whose first item "Select" picks it), then
// "Transition Speed" (submenu Slowest/Slow/Normal/Faster/Fastest).
const switchMenuRef = (pid) =>
	`tell application "System Events" to tell (first process whose unix id is ${asInt(pid)})
  set m to menu 1 of menu bar item "Switch" of menu bar 1
`
const markOf = (v) => `  set mk to ""
  try
    set mk to value of attribute "AXMenuItemMarkChar" of ${v}
  end try
  if mk is missing value then set mk to ""
`

export function switchMenuScript(pid) {
	return (
		switchMenuRef(pid) +
		`  set out to ""
  set seenSep to false
  repeat with t in menu items of m
    set n to name of t
    if n is missing value then
      set seenSep to true
    else if n is "Transition Speed" then
      repeat with u in menu items of menu 1 of t
        set un to name of u
        if un is not missing value then
${markOf('u')}          set out to out & "SPEED" & tab & un & tab & mk & linefeed
        end if
      end repeat
      exit repeat
    else if seenSep then
${markOf('t')}      set out to out & "TRANS" & tab & n & tab & mk & linefeed
    end if
  end repeat
  return out
end tell`
	)
}

export function parseSwitchMenu(text) {
	const transitions = []
	let speed = ''
	for (const line of String(text).split(/\r?\n|\r/)) {
		const [kind, name = '', mark = ''] = line.split(TAB)
		if (kind === 'TRANS') transitions.push({ name: clean(name), selected: mark.trim() !== '' })
		if (kind === 'SPEED' && mark.trim() !== '') speed = clean(name)
	}
	return { transitions, speed }
}

// Dictionary-style speed names (and the menu's own) to the Switch > Transition Speed items.
const SPEED_ITEMS = { slowest: 'Slowest', slow: 'Slow', normal: 'Normal', fast: 'Faster', faster: 'Faster', fastest: 'Fastest' }

export function selectTransitionScript(pid, name) {
	return (
		switchMenuRef(pid) +
		`  set t to menu item ${asString(name)} of m
  if (count of menus of t) > 0 then
    click menu item 1 of menu 1 of t
  else
    click t
  end if
end tell`
	)
}

export function transitionSpeedScript(pid, value) {
	const item = SPEED_ITEMS[String(value).toLowerCase()]
	if (!item) throw new Error(`Unknown transition speed ${value}`)
	return switchMenuRef(pid) + `  click menu item ${asString(item)} of menu 1 of menu item "Transition Speed" of m
end tell`
}

/**
 * The light read used for most polls: only Auto Live, monitor mute and each layer's live and preview
 * shot ids (about 30 Apple Events instead of about 55). Names come from the last full read.
 */
export function tallyScript({ documentName, app = 'application "Wirecast"' }) {
	return `
tell ${app}
  set theDoc to ${docRef(documentName)}
  set autoLv to false
  try
    set autoLv to auto live of theDoc
  end try
  set isMuted to false
  try
    set isMuted to audio muted to speaker of theDoc
  end try
  set out to "TDOC" & tab & (autoLv as text) & tab & (isMuted as text) & linefeed
  set li to 0
  repeat
    set li to li + 1
    try
      set theLayer to layer li of theDoc
      set lid to id of theLayer as text
    on error
      exit repeat
    end try
    set liveId to ""
    set prevId to ""
    try
      set sh to live shot of theLayer
      set liveId to id of sh as text
    end try
    try
      set sh to preview shot of theLayer
      set prevId to id of sh as text
    end try
    set out to out & "T" & tab & lid & tab & liveId & tab & prevId & linefeed
  end repeat
  return out
end tell`
}

export function parseTally(text) {
	const t = { autoLive: false, monitorMuted: false, layers: [] }
	for (const line of String(text).split(/\r?\n|\r/)) {
		const p = line.split(TAB)
		if (p[0] === 'TDOC') {
			t.autoLive = p[1] === 'true'
			t.monitorMuted = p[2] === 'true'
		}
		if (p[0] === 'T') t.layers.push({ id: Number(p[1]), live: p[2] ? Number(p[2]) : null, preview: p[3] ? Number(p[3]) : null })
	}
	return t
}

/**
 * Applies a tally to the last full state. Returns null when the full state no longer fits (layers
 * changed, or a shot id we have no name for), so the caller does a full read instead.
 */
export function mergeTally(full, tally, names) {
	if (!full?.document || full.layers.length !== tally.layers.length) return null
	const ref = (id) => (id == null ? null : names.has(id) ? { id, name: names.get(id) } : undefined)
	const layers = []
	for (let i = 0; i < tally.layers.length; i++) {
		const t = tally.layers[i]
		const l = full.layers[i]
		if (l.id !== t.id) return null
		const live = ref(t.live)
		const preview = ref(t.preview)
		if (live === undefined || preview === undefined) return null
		layers.push({ id: l.id, name: l.name, live, preview })
	}
	return { ...full, document: { ...full.document, autoLive: tally.autoLive, monitorMuted: tally.monitorMuted }, layers }
}

// ---------------------------------------------------------------- audio meters

const METER_FRESH_MS = 1000 // a reading older than this is not shown
const METER_RELAUNCH_MS = 10000 // relaunch the helper if it has been quiet this long

const round1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null)

/**
 * Receives level packets from WirecastMeter.app over UDP. The helper is launched on first use with
 * `open`, so macOS asks for (and remembers) System Audio Recording permission for the helper itself.
 */
export function createMeterSource({
	// Inside the Wirecast Bridge app, METER_BIN points at the helper binary and it runs as a child, so
	// macOS asks for System Audio Recording for the app. Otherwise it is opened as WirecastMeter.app.
	binPath = process.env.METER_BIN || '',
	appPath = binPath || fileURLToPath(new URL('./WirecastMeter.app', import.meta.url)),
	enabled = true,
	launch = binPath
		? (port) => {
				const child = spawn(binPath, ['--port', String(port), '--parent', String(process.pid)], { stdio: 'ignore' })
				child.on('error', () => {})
				process.once('exit', () => child.kill())
			}
		: (port) => execFile('open', ['-g', '-n', appPath, '--args', '--port', String(port), '--parent', String(process.pid)]),
} = {}) {
	let sock = null
	let port = 0
	let last = null
	let lastAt = 0
	let launchedAt = 0

	const start = () => {
		sock = dgram.createSocket('udp4')
		sock.on('message', (m) => {
			try {
				last = JSON.parse(m.toString())
				lastAt = Date.now()
			} catch {
				// ignore malformed packets
			}
		})
		sock.bind(0, '127.0.0.1', () => {
			port = sock.address().port
			launchedAt = Date.now()
			launch(port)
		})
	}

	return {
		get port() {
			return port
		},
		read() {
			if (!enabled) return { available: false, status: 'off' }
			if (!existsSync(appPath)) return { available: false, status: 'missing', error: `Wirecast Meter helper not found at ${appPath}` }
			if (!sock) start()
			const age = Date.now() - lastAt
			if (port && age > METER_RELAUNCH_MS && Date.now() - launchedAt > METER_RELAUNCH_MS) {
				launchedAt = Date.now()
				launch(port)
			}
			if (!last || age > METER_FRESH_MS) return { available: false, status: lastAt ? 'stale' : 'starting' }
			if (!last.ok) return { available: false, status: last.status ?? 'error', error: last.error }
			return { available: true, status: 'ok', device: last.device, peak: (last.peak ?? []).map(round1), rms: (last.rms ?? []).map(round1) }
		},
		close() {
			sock?.close()
			sock = null
		},
	}
}

// ---------------------------------------------------------------- backends

// A long-running osascript (JavaScript) that compiles each AppleScript once and runs it on request.
// It saves starting osascript and compiling for every read and command (~150 ms each), and keeps the
// Apple Event connection to Wirecast warm. Requests and replies are JSON lines on stdin / stdout.
const HOST_SOURCE = `
ObjC.import('Foundation'); ObjC.import('stdlib')
const input = $.NSFileHandle.fileHandleWithStandardInput
const output = $.NSFileHandle.fileHandleWithStandardOutput
const compiled = {}
let buf = ''
const reply = (o) => output.writeData($(JSON.stringify(o) + '\\n').dataUsingEncoding($.NSUTF8StringEncoding))
// Reading NSAppleScript's error dictionary from JXA crashes osascript, so every script runs inside an
// AppleScript try block that returns its error as text after a marker instead.
const MARK = '\\u0001ERR'
function run(r) {
  let sc = compiled[r.script]
  if (!sc) {
    const src = 'try\\n' + r.script + '\\non error errMsg number errNum\\nreturn "' + MARK + '" & errMsg & " (" & errNum & ")"\\nend try'
    sc = $.NSAppleScript.alloc.initWithSource($(src))
    if (!sc.compileAndReturnError(null)) return { id: r.id, ok: false, error: 'AppleScript did not compile' }
    compiled[r.script] = sc
  }
  const out = sc.executeAndReturnError(null)
  if (out.isNil()) return { id: r.id, ok: false, error: 'AppleScript failed' }
  const t = out.stringValue
  const text = t.isNil() ? '' : ObjC.unwrap(t)
  if (text.indexOf(MARK) === 0) return { id: r.id, ok: false, error: text.slice(MARK.length) }
  return { id: r.id, ok: true, result: text }
}
for (;;) {
  const data = input.availableData
  if (data.length === 0) $.exit(0)
  buf += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding))
  let i
  while ((i = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    if (!line.trim()) continue
    let r
    try { r = JSON.parse(line) } catch (x) { continue }
    try { reply(run(r)) } catch (x) { reply({ id: r.id, ok: false, error: String(x) }) }
  }
}
`

/**
 * Runs AppleScripts one at a time through a persistent osascript host. If a script times out, the
 * host is killed (stopping the stuck script) and a fresh one starts with the next request.
 */
export function createScriptHost({ spawnHost = () => spawn('osascript', ['-l', 'JavaScript', '-e', HOST_SOURCE], { stdio: ['pipe', 'pipe', 'pipe'] }) } = {}) {
	let child = null
	let buf = ''
	let nextId = 0
	const waiting = new Map()

	const failAll = (err) => {
		for (const w of waiting.values()) {
			clearTimeout(w.timer)
			w.reject(err)
		}
		waiting.clear()
	}
	const stop = () => {
		if (!child) return
		const c = child
		child = null
		c.kill('SIGKILL')
	}
	const start = () => {
		buf = ''
		const c = spawnHost()
		child = c
		let stderr = ''
		c.stderr?.on('data', (d) => (stderr += d))
		c.stdout.on('data', (d) => {
			buf += d
			let i
			while ((i = buf.indexOf('\n')) >= 0) {
				const line = buf.slice(0, i)
				buf = buf.slice(i + 1)
				let msg
				try {
					msg = JSON.parse(line)
				} catch {
					continue
				}
				const w = waiting.get(msg.id)
				if (!w) continue
				waiting.delete(msg.id)
				clearTimeout(w.timer)
				msg.ok ? w.resolve(msg.result ?? '') : w.reject(new Error(msg.error || 'AppleScript error'))
			}
		})
		const gone = () => {
			if (child !== c) return // an old host we already replaced
			child = null
			failAll(new Error(stderr.trim() || 'osascript host exited'))
		}
		c.on('exit', gone)
		c.on('error', gone)
	}

	process.once('exit', stop)
	return {
		run(script, timeoutMs = 10000) {
			if (!child) start()
			return new Promise((resolve, reject) => {
				const id = ++nextId
				const timer = setTimeout(() => {
					waiting.delete(id)
					reject(new Error('osascript timed out'))
					stop() // kills the stuck script; queued requests fail and the next one restarts the host
					failAll(new Error('osascript host restarted after a timeout'))
				}, timeoutMs)
				waiting.set(id, { resolve, reject, timer })
				child.stdin.write(JSON.stringify({ id, script }) + '\n')
			})
		},
		stop,
	}
}

let procCache = { at: 0, value: null }
export function findWirecastProcess() {
	if (Date.now() - procCache.at < 1000) return Promise.resolve(procCache.value)
	return findWirecastProcessNow().then((v) => {
		procCache = { at: Date.now(), value: v }
		return v
	})
}

/**
 * Finds Wirecast in `ps -axo pid=,comm=` output. The bundle may be renamed ("Wirecast 16.5.3.app"),
 * but its program is always Contents/MacOS/Wirecast. Matching that name exactly matters: the Wirecast
 * Bridge app's own program is "WirecastBridge" and must never be mistaken for Wirecast.
 */
export function parseWirecastPs(text) {
	for (const line of String(text).split('\n')) {
		const m = line.match(/^\s*(\d+)\s+(.*\.app)\/Contents\/MacOS\/Wirecast$/)
		if (m) return { pid: Number(m[1]), path: m[2] }
	}
	return null
}

function findWirecastProcessNow() {
	return new Promise((resolve) => {
		execFile('ps', ['-axo', 'pid=,comm='], (err, out) => resolve(err ? null : parseWirecastPs(out)))
	})
}

/** Path of the running Wirecast bundle, e.g. "/Applications/Wirecast 17.app" (null if not running). */
export function findRunningWirecast() {
	return findWirecastProcess().then((p) => p?.path ?? null)
}

function isWirecastRunning() {
	return findRunningWirecast().then((p) => !!p)
}

const FULL_READ_MS = 15000 // re-read names and documents at least this often
const MENU_READ_MS = 2000 // NDI and transition menus change rarely; read them this often

export function createRealBackend({ documentName, meters = createMeterSource(), hosts, findProcess = findWirecastProcess } = {}) {
	// Separate hosts so a button press never waits behind a slow read, and the System Events menu
	// reads run alongside the Wirecast reads.
	const reader = hosts?.reader ?? createScriptHost()
	const lister = hosts?.lister ?? createScriptHost() // shot lists take seconds, so they never block tally reads
	const commander = hosts?.commander ?? createScriptHost()
	const ui = hosts?.ui ?? createScriptHost()
	// Wirecast bundles are often renamed per version, so address the running bundle by its path.
	const proc = async () => {
		const p = await findProcess()
		if (!p) throw new Error('Wirecast is not running')
		return p
	}
	const app = (p) => `application ${asString(p.path)}`

	let full = null // { at, pid, state } from the last full read
	const names = new Map() // shot id -> name
	const remember = (state) => {
		for (const l of state.layers) {
			for (const sh of l.shots ?? []) names.set(sh.id, sh.name)
			for (const r of [l.live, l.preview]) if (r) names.set(r.id, r.name)
		}
	}

	// The last full read with shot lists, refreshed in the background when shot lists are asked for.
	let listed = { state: null, at: 0, running: null }
	const readShotLists = (p) => {
		if (listed.running) return listed.running
		listed.running = (async () => {
			try {
				const state = parseState(await lister.run(stateScript({ documentName, withShots: true, app: app(p) }), 20000), true)
				remember(state)
				listed = { state, at: Date.now(), running: null }
			} catch (e) {
				listed = { ...listed, running: null }
				throw e
			}
		})()
		return listed.running
	}
	const shotsByLayer = () => new Map((listed.state?.layers ?? []).map((l) => [l.id, l.shots]))

	let menus = { ndi: undefined, switcher: undefined, at: 0, dueAt: 0, running: null }
	const readMenus = (pid) => {
		if (menus.running) return menus.running
		menus.running = (async () => {
			const ndi = await ui.run(ndiStateScript(pid), 5000).then(parseNdi, (e) => ({ on: null, label: '', error: e.message }))
			const switcher = await ui
				.run(switchMenuScript(pid), 5000)
				.then(parseSwitchMenu, (e) => ({ transitions: [], speed: '', error: e.message }))
			menus = { ...menus, ndi, switcher, at: Date.now(), running: null }
		})()
		return menus.running
	}
	/** Ask for a menu re-read soon (after a menu command; Wirecast updates its checkmarks a moment later). */
	const menusSoon = (ms = 300) => (menus.dueAt = Date.now() + ms)

	return {
		mock: false,
		isRunning: () => findProcess().then((p) => !!p),
		getMeters: () => meters.read(),
		async getState({ shots, waitMenus = false }) {
			const p = await proc()
			const now = Date.now()
			const menuDue = !menus.at || now - menus.at > MENU_READ_MS || (menus.dueAt && now >= menus.dueAt)
			if (menuDue) {
				menus.dueAt = 0
				const m = readMenus(p.pid)
				if (waitMenus || !menus.at) await m // only the very first read waits for the menus
			}
			// Shot lists: the first time, wait for them; after that, hand out the latest background read
			// and start a fresh one, so the slow read never holds up the live/preview tally.
			if (shots) {
				if (!listed.state) await readShotLists(p)
				else if (Date.now() - listed.at > 2000) readShotLists(p).catch(() => {})
			}
			let state = null
			if (full && full.pid === p.pid && now - full.at < FULL_READ_MS) {
				state = mergeTally(full.state, parseTally(await reader.run(tallyScript({ documentName, app: app(p) }))), names)
			}
			if (!state) {
				state = parseState(await reader.run(stateScript({ documentName, withShots: false, app: app(p) })), false)
				remember(state)
				full = { at: Date.now(), pid: p.pid, state }
			}
			if (shots) {
				const lists = shotsByLayer()
				state = { ...state, layers: state.layers.map((l) => ({ ...l, shots: lists.get(l.id) ?? [] })) }
			}
			const switcher = menus.switcher ?? { transitions: [], speed: '' }
			if (state.document && switcher.speed) state.document = { ...state.document, transitionSpeed: switcher.speed.toLowerCase() }
			return { ...state, ndi: menus.ndi ?? { on: null, label: '' }, switcher }
		},
		async run(cmd) {
			const p = await proc()
			if (cmd.cmd === 'ndi') {
				await ui.run(ndiCommandScript(p.pid, cmd.value), 5000)
				return void menusSoon()
			}
			if (cmd.cmd === 'transition') {
				await ui.run(selectTransitionScript(p.pid, cmd.name), 5000)
				return void menusSoon()
			}
			if (cmd.cmd === 'transitionSpeed') {
				await ui.run(transitionSpeedScript(p.pid, cmd.value), 5000)
				return void menusSoon(600)
			}
			await commander.run(commandScript(cmd, { documentName, app: app(p) }))
		},
	}
}

export function createMockBackend() {
	let nextId = 100
	const shot = (name, playlist = false) => ({ id: nextId++, name, playlist })
	const layers = [1, 2, 3, 4, 5].map((n) => ({
		id: n,
		name: `Master Layer ${n}`,
		live: null,
		preview: null,
		shots: [shot('Clear Layer'), shot(`Cam ${n}A`), shot(`Cam ${n}B`), shot(`Slides ${n}`), ...(n === 3 ? [shot('Lyrics Playlist', true)] : [])],
	}))
	const doc = { name: 'Sunday Service', id: 1, autoLive: false, monitorMuted: false, transitionSpeed: 'normal', transitionPopup: 1 }
	let ndiOn = false
	const transitions = ['Cut', 'Smooth', 'Windshield Wipe'].map((name, i) => ({ name, selected: i === 0 }))
	return {
		mock: true,
		isRunning: async () => true,
		getMeters() {
			// A slow wobble so meters visibly move in mock mode.
			const t = Date.now() / 1000
			const pk = [-14 + 6 * Math.sin(t * 2.1), -15 + 6 * Math.sin(t * 1.7)].map(round1)
			return { available: true, status: 'ok', device: 'Mock Output', peak: pk, rms: pk.map((v) => round1(v - 9)) }
		},
		async getState({ shots }) {
			return {
				document: { ...doc },
				documents: [doc.name],
				layers: layers.map((l) => ({
					id: l.id,
					name: l.name,
					live: l.live && { ...l.live },
					preview: l.preview && { ...l.preview },
					shots: shots ? l.shots.map((s) => ({ ...s })) : undefined,
				})),
				ndi: { on: ndiOn, label: ndiOn ? 'Stop' : 'Start' },
				switcher: { transitions: transitions.map((t) => ({ ...t })), speed: SPEED_ITEMS[doc.transitionSpeed] ?? '' },
			}
		},
		async run(cmd) {
			const layer = layers.find((l) => l.id === cmd.layerId)
			const pick = () => {
				if (!layer) throw new Error(`Layer ${cmd.layerId} not found`)
				const s = layer.shots.find((x) => (cmd.shotId != null ? x.id === cmd.shotId : x.name === cmd.shotName))
				if (!s) throw new Error('Shot not found')
				return s
			}
			switch (cmd.cmd) {
				case 'take': {
					const s = pick()
					layer.preview = { id: s.id, name: s.name }
					if (cmd.live && !doc.autoLive) layer.live = { ...layer.preview }
					else if (doc.autoLive) layer.live = { ...layer.preview }
					break
				}
				case 'go':
					for (const l of cmd.layerId != null ? [layer] : layers) if (l && l.preview) l.live = { ...l.preview }
					break
				case 'autoLive':
					doc.autoLive = !!cmd.value
					break
				case 'monitorMute':
					doc.monitorMuted = !!cmd.value
					break
				case 'transitionSpeed':
					if (!SPEED_ITEMS[cmd.value]) throw new Error(`Unknown transition speed ${cmd.value}`)
					doc.transitionSpeed = SPEED_ITEMS[cmd.value].toLowerCase()
					break
				case 'transition': {
					const t = transitions.find((x) => x.name === cmd.name)
					if (!t) throw new Error(`Transition ${cmd.name} not found`)
					for (const x of transitions) x.selected = x === t
					break
				}
				case 'transitionPopup':
					doc.transitionPopup = cmd.value
					break
				case 'ndi':
					ndiOn = cmd.value === 'toggle' ? !ndiOn : cmd.value === 'start'
					break
				case 'broadcast':
				case 'record':
				case 'snapshot':
				case 'playlist':
					break
				default:
					throw new Error(`Unknown command ${cmd.cmd}`)
			}
		},
	}
}

// ---------------------------------------------------------------- server

export function startServer({ backend, port = 7390, host = '127.0.0.1', token = '' } = {}) {
	const assumed = { broadcasting: false, recording: false }
	// Reads run one at a time, and so do commands, but a command never waits behind a read.
	const makeQueue = () => {
		let queue = Promise.resolve()
		return (fn) => {
			const p = queue.then(fn, fn)
			queue = p.catch(() => {})
			return p
		}
	}
	const serial = makeQueue()
	const serialCmd = makeQueue()
	// Short cache so several clients (or a fast poll) don't pile up osascript runs.
	const cache = { at: 0, withShots: false, state: null }
	let inflight = null

	const send = (res, code, body) => {
		res.writeHead(code, { 'content-type': 'application/json' })
		res.end(JSON.stringify(body))
	}

	const readBody = (req) =>
		new Promise((resolve, reject) => {
			let data = ''
			req.on('data', (c) => {
				data += c
				if (data.length > 100_000) reject(new Error('Body too large'))
			})
			req.on('end', () => {
				try {
					resolve(data ? JSON.parse(data) : {})
				} catch (e) {
					reject(new Error('Invalid JSON'))
				}
			})
		})

	const server = http.createServer(async (req, res) => {
		try {
			if (token && req.headers['x-token'] !== token) return send(res, 401, { ok: false, error: 'Bad or missing token' })
			const url = new URL(req.url, 'http://x')

			if (req.method === 'GET' && url.pathname === '/meters') {
				return send(res, 200, { ok: true, ...(backend.getMeters?.() ?? { available: false, status: 'off' }) })
			}

			if (req.method === 'GET' && url.pathname === '/health') {
				return send(res, 200, { ok: true, mock: backend.mock, wirecastRunning: await backend.isRunning() })
			}

			if (req.method === 'GET' && url.pathname === '/state') {
				const shots = url.searchParams.get('shots') === '1'
				if (!(await backend.isRunning())) return send(res, 200, { ok: true, running: false, assumed })
				const fresh = cache.state && Date.now() - cache.at < 200 && (cache.withShots || !shots)
				if (!fresh) {
					// Requests that arrive while a read is running share it, so slow reads never pile up.
					if (!(inflight && (inflight.withShots || !shots))) {
						const p = serial(() => backend.getState({ shots })).then((state) => {
							cache.state = state
							cache.at = Date.now()
							cache.withShots = shots
						})
						inflight = { withShots: shots, promise: p }
						p.finally(() => {
							if (inflight?.promise === p) inflight = null
						}).catch(() => {})
					}
					await inflight.promise
				}
				return send(res, 200, { ok: true, running: true, assumed, ...cache.state })
			}

			if (req.method === 'POST' && url.pathname === '/command') {
				const cmd = await readBody(req)
				if (!(await backend.isRunning())) return send(res, 503, { ok: false, error: 'Wirecast is not running' })
				if (cmd.cmd === 'transition' && !(typeof cmd.name === 'string' && cmd.name.trim())) {
					return send(res, 400, { ok: false, error: 'Transition name is required' })
				}
				if (cmd.cmd === 'ndi' && !['start', 'stop', 'toggle'].includes(cmd.value)) {
					return send(res, 400, { ok: false, error: 'NDI value must be start, stop or toggle' })
				}
				let resolved = cmd
				// Toggles are resolved here so the module does not need to read state first.
				if ((cmd.cmd === 'autoLive' || cmd.cmd === 'monitorMute') && cmd.value === 'toggle') {
					const st = cache.state && Date.now() - cache.at < 1500 ? cache.state : await serial(() => backend.getState({ shots: false }))
					resolved = { ...cmd, value: cmd.cmd === 'autoLive' ? !st.document.autoLive : !st.document.monitorMuted }
				}
				if ((cmd.cmd === 'broadcast' || cmd.cmd === 'record') && cmd.value === 'toggle') {
					const key = cmd.cmd === 'broadcast' ? 'broadcasting' : 'recording'
					resolved = { ...cmd, value: assumed[key] ? 'stop' : 'start' }
				}
				await serialCmd(() => backend.run(resolved))
				if (resolved.cmd === 'broadcast') assumed.broadcasting = resolved.value === 'start'
				if (resolved.cmd === 'record') assumed.recording = resolved.value === 'start'
				cache.at = 0
				return send(res, 200, { ok: true, assumed })
			}

			send(res, 404, { ok: false, error: 'Not found' })
		} catch (e) {
			send(res, 500, { ok: false, error: e.message })
		}
	})

	return new Promise((resolve, reject) => {
		server.once('error', reject)
		server.listen(port, host, () => resolve({ server, port: server.address().port, assumed }))
	})
}

// ---------------------------------------------------------------- selftest + CLI

async function selftest(documentName) {
	console.log('Checking that Wirecast is running...')
	if (!(await isWirecastRunning())) {
		console.log('FAIL: Wirecast is not running. Open Wirecast with a document, then run this again.')
		process.exit(1)
	}
	console.log(`Found Wirecast at: ${await findRunningWirecast()}`)
	const backend = createRealBackend({ documentName })
	try {
		const st = await backend.getState({ shots: true, waitMenus: true })
		console.log(`OK: document "${st.document.name}" (auto live: ${st.document.autoLive}), ${st.layers.length} layers`)
		for (const l of st.layers) {
			console.log(`  Layer ${l.id} "${l.name}": live=${l.live?.name ?? '-'} preview=${l.preview?.name ?? '-'} shots=${l.shots.length}`)
		}
		const ndi = st.ndi
		if (ndi.error) {
			console.log(`NDI output: could not read the menu (${ndi.error})`)
			console.log('  Allow your terminal (or node) in System Settings > Privacy & Security > Accessibility.')
		} else {
			console.log(`NDI output: ${ndi.on == null ? 'unknown' : ndi.on ? 'on' : 'off'} (menu item "${ndi.label}")`)
		}
		const sw = st.switcher
		if (sw.error) console.log(`Transitions: could not read the Switch menu (${sw.error})`)
		else console.log(`Transitions: ${sw.transitions.map((t) => (t.selected ? `[${t.name}]` : t.name)).join(', ')}; speed ${sw.speed || '?'}`)
		let m = backend.getMeters()
		for (let i = 0; i < 30 && (m.status === 'starting' || m.status === 'stale'); i++) {
			await new Promise((r) => setTimeout(r, 200))
			m = backend.getMeters()
		}
		if (m.available) console.log(`Audio meter: ${m.device}: peak ${m.peak.join(' / ')} dB, rms ${m.rms.join(' / ')} dB`)
		else console.log(`Audio meter: not available (${m.status}${m.error ? `: ${m.error}` : ''})`)
		console.log('\nRead-only checks passed. No commands were sent to Wirecast.')
	} catch (e) {
		console.log('FAIL reading state:', e.message)
		console.log('If this mentions "Not authorized" or -1743, allow your terminal (or node) to control Wirecast in')
		console.log('System Settings > Privacy & Security > Automation.')
		process.exit(1)
	}
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const args = process.argv.slice(2)
	const documentName = process.env.DOCUMENT || ''
	if (args.includes('--selftest')) {
		await selftest(documentName)
		process.exit(0)
	} else {
		const mock = args.includes('--mock')
		const token = process.env.TOKEN || ''
		const host = process.env.HOST || (token ? '0.0.0.0' : '127.0.0.1')
		const port = Number(process.env.PORT || 7390)
		const meters = createMeterSource({ enabled: process.env.METERS !== '0' })
		const backend = mock ? createMockBackend() : createRealBackend({ documentName, meters })
		const { port: p } = await startServer({ backend, port, host, token })
		console.log(`Wirecast bridge listening on ${host}:${p}${mock ? ' (MOCK mode)' : ''}${token ? ' (token required)' : ''}`)
		if (!token && host !== '127.0.0.1') console.log('WARNING: no TOKEN set and listening beyond localhost.')
	}
}
