import { test, mock, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { startServer, createMockBackend, asString, parseState, commandScript, stateScript, parseNdi, ndiStateScript, ndiCommandScript, parseSwitchMenu, switchMenuScript, selectTransitionScript, transitionSpeedScript } from '../bridge/wirecast-bridge.mjs'

// ---- Fake Companion base so the real compiled module can run outside Companion ----
class FakeBase {
	label = 'wirecast'
	calls = { actions: null, feedbacks: null, presets: null, variableDefs: null, variables: {}, status: [], logs: [] }
	setActionDefinitions(d) { this.calls.actions = d }
	setFeedbackDefinitions(d) { this.calls.feedbacks = d }
	setPresetDefinitions(d) { this.calls.presets = d }
	setVariableDefinitions(d) { this.calls.variableDefs = d }
	setVariableValues(v) { Object.assign(this.calls.variables, v) }
	checkFeedbacks() {}
	updateStatus(s, m) { this.calls.status.push([s, m]) }
	log(level, msg) { this.calls.logs.push([level, msg]) }
}
mock.module('@companion-module/base', {
	namedExports: {
		InstanceBase: FakeBase,
		InstanceStatus: { Ok: 'ok', Connecting: 'connecting', ConnectionFailure: 'connection_failure', UnknownWarning: 'unknown_warning' },
		runEntrypoint() {},
		combineRgb: (r, g, b) => r * 65536 + g * 256 + b,
	},
})
const { WirecastInstance } = await import('../dist/main.js')

const parse = async (s) => s
const lastStatus = (inst) => inst.calls.status.at(-1)?.[0]
async function waitFor(fn, ms = 4000) {
	const end = Date.now() + ms
	while (Date.now() < end) {
		if (await fn()) return
		await sleep(40)
	}
	throw new Error('timed out waiting for condition')
}
const cfg = (port, extra = {}) => ({ host: '127.0.0.1', port, token: '', pollMs: 200, ...extra })

// ---- AppleScript generation / parsing (cannot run AppleScript here, so check the text) ----
test('asString escapes quotes and backslashes', () => {
	assert.equal(asString('a"b\\c'), '"a\\"b\\\\c"')
})

test('commandScript builds one balanced tell block with id lookups', () => {
	const s = commandScript({ cmd: 'take', layerId: 2, shotId: 105, live: true }, { documentName: '' })
	assert.match(s, /^tell application "Wirecast"/)
	assert.match(s, /end tell$/)
	assert.equal((s.match(/tell application/g) || []).length, 1)
	assert.match(s, /set active shot of theLayer to theShot/)
	assert.match(s, /is false then go theLayer/)
	assert.throws(() => commandScript({ cmd: 'take', layerId: '2; do shell script', shotId: 1 }, { documentName: '' }))
	assert.match(commandScript({ cmd: 'broadcast', value: 'stop' }, { documentName: 'My "Doc"' }), /document "My \\"Doc\\""/)
	assert.match(commandScript({ cmd: 'snapshot', path: '/tmp/a "b".png' }, { documentName: '' }), /save snapshot theDoc to "\/tmp\/a \\"b\\"\.png"/)
	assert.match(stateScript({ documentName: '', withShots: true }), /SHOT/)
})

test('parseState reads the tab-delimited AppleScript output', () => {
	const text = [
		'DOCNAME\tSunday',
		'DOC\tSunday\t7\ttrue\tfalse\tnormal\t1',
		'LAYER\t1\tMaster Layer 1\t11\tCam A\t12\tCam B',
		'LAYER\t2\tMaster Layer 2\t\t\t\t',
		'SHOT\t1\t11\tCam A\tfalse',
		'SHOT\t1\t12\tCam B\tfalse',
		'SHOT\t1\t13\tLyrics\ttrue',
		'',
	].join('\r')
	const st = parseState(text, true)
	assert.equal(st.document.autoLive, true)
	assert.equal(st.document.monitorMuted, false)
	assert.deepEqual(st.layers[0].live, { id: 11, name: 'Cam A' })
	assert.equal(st.layers[1].live, null)
	assert.equal(st.layers[0].shots.length, 3)
	assert.equal(st.layers[0].shots[2].playlist, true)
})

// ---- Module + bridge end to end (mock Wirecast) ----
let bridge
let inst
before(async () => {
	bridge = await startServer({ backend: createMockBackend(), port: 0 })
	inst = new WirecastInstance({})
	await inst.init(cfg(bridge.port))
	await waitFor(() => lastStatus(inst) === 'ok' && inst.calls.presets && Object.keys(inst.calls.presets).length > 10)
})
after(async () => {
	await inst.destroy()
	bridge.server.close()
})

test('connects, loads layers and shots, builds presets and variables', () => {
	assert.equal(inst.layers.length, 5)
	assert.ok(inst.calls.actions.take_live)
	assert.ok(inst.calls.presets['shot_1_101'])
	assert.equal(inst.calls.variables.document, 'Sunday Service')
	assert.equal(inst.calls.variables.layer3_name, 'Master Layer 3')
	const shotDropdown = inst.calls.actions.take_live.options.find((o) => o.id === 'shot')
	assert.ok(shotDropdown.choices.some((c) => c.label === 'Master Layer 1: Cam 1A'))
})

test('take shot live from the list updates live shot, variables and feedback', async () => {
	const a = inst.calls.actions.take_live
	await a.callback({ options: { mode: 'pick', shot: '1:101', layer: 1, name: '' } }, { parseVariablesInString: parse })
	await waitFor(() => inst.calls.variables.layer1_live === 'Cam 1A')
	const fb = inst.calls.feedbacks.shot_live
	const opts = { mode: 'pick', shot: '1:101', layer: 1, name: '' }
	assert.equal(await fb.callback({ options: opts }, { parseVariablesInString: parse }), true)
	assert.equal(await fb.callback({ options: { ...opts, shot: '1:102' } }, { parseVariablesInString: parse }), false)
})

test('preview then Go (auto live off) only goes live on Go', async () => {
	const ctx = { parseVariablesInString: parse }
	await inst.calls.actions.preview_shot.callback({ options: { mode: 'name', layer: 2, name: 'Cam 2B', shot: '', } }, ctx)
	await waitFor(() => inst.calls.variables.layer2_preview === 'Cam 2B')
	assert.equal(inst.calls.variables.layer2_live, '')
	await inst.calls.actions.go.callback({ options: { target: 2 } })
	await waitFor(() => inst.calls.variables.layer2_live === 'Cam 2B')
})

test('auto live toggle and its feedback', async () => {
	await inst.calls.actions.auto_live.callback({ options: { value: 'toggle' } })
	await waitFor(() => inst.calls.variables.auto_live === 'yes')
	assert.equal(inst.calls.feedbacks.auto_live.callback(), true)
	await inst.calls.actions.auto_live.callback({ options: { value: 'off' } })
	await waitFor(() => inst.calls.variables.auto_live === 'no')
})

test('streaming and recording toggles follow last command (assumed)', async () => {
	await inst.calls.actions.broadcast.callback({ options: { value: 'toggle' } })
	await waitFor(() => inst.calls.variables.broadcasting === 'yes')
	await inst.calls.actions.broadcast.callback({ options: { value: 'toggle' } })
	await waitFor(() => inst.calls.variables.broadcasting === 'no')
	await inst.calls.actions.record.callback({ options: { value: 'start' } })
	await waitFor(() => inst.calls.variables.recording === 'yes')
})

test('bad shot selection logs a warning instead of sending', async () => {
	const before = inst.calls.logs.length
	await inst.calls.actions.take_live.callback({ options: { mode: 'pick', shot: '__none__' } }, { parseVariablesInString: parse })
	assert.ok(inst.calls.logs.length > before)
})

test('unknown shot is reported by the bridge as an error, not a crash', async () => {
	await inst.calls.actions.take_live.callback({ options: { mode: 'name', layer: 1, name: 'Nope' } }, { parseVariablesInString: parse })
	assert.ok(inst.calls.logs.some(([lvl, m]) => lvl === 'error' && /Shot not found/.test(m)))
})

test('wrong token leaves the instance in connection failure', async () => {
	const b = await startServer({ backend: createMockBackend(), port: 0, token: 'secret' })
	const i = new WirecastInstance({})
	await i.init(cfg(b.port, { token: 'nope' }))
	await waitFor(() => lastStatus(i) === 'connection_failure')
	await i.configUpdated(cfg(b.port, { token: 'secret' }))
	await waitFor(() => lastStatus(i) === 'ok')
	await i.destroy()
	b.server.close()
})

test('Wirecast not running gives a warning, and commands are refused', async () => {
	const backend = { ...createMockBackend(), isRunning: async () => false }
	const b = await startServer({ backend, port: 0 })
	const i = new WirecastInstance({})
	await i.init(cfg(b.port))
	await waitFor(() => lastStatus(i) === 'unknown_warning')
	assert.equal(i.calls.variables.connected, 'no')
	assert.equal(i.calls.variables.ndi_output, 'unknown')
	assert.equal(i.calls.feedbacks.ndi_output.callback({ options: { state: 'unknown' } }), true)
	await i.destroy()
	b.server.close()
})

test('bridge unreachable gives connection failure', async () => {
	const i = new WirecastInstance({})
	await i.init(cfg(1)) // nothing listens on port 1
	await waitFor(() => lastStatus(i) === 'connection_failure')
	await i.destroy()
})

test('NDI menu scripts and parsing', () => {
	assert.deepEqual(parseNdi('Start\t\n'), { on: false, label: 'Start' })
	assert.deepEqual(parseNdi('Stop\t'), { on: true, label: 'Stop' })
	assert.equal(parseNdi('Start\t✓').on, true)
	assert.equal(parseNdi('Something else\t').on, null)
	assert.match(ndiStateScript(123), /unix id is 123/)
	assert.match(ndiCommandScript(123, 'start'), /if lbl starts with "Start" then click t/)
	assert.match(ndiCommandScript(123, 'stop'), /if lbl starts with "Stop" then click t/)
	assert.match(ndiCommandScript(123, 'toggle'), /if true then click t/)
	assert.throws(() => ndiStateScript('1 or true'))
})

test('NDI output toggle, start/stop, feedback and variable', async () => {
	const ndiFb = (state) => inst.calls.feedbacks.ndi_output.callback({ options: state ? { state } : {} })
	await waitFor(() => inst.calls.variables.ndi_output === 'no')
	assert.equal(ndiFb(), false)
	assert.equal(ndiFb('off'), true)
	assert.equal(ndiFb('unknown'), false)
	const preset = inst.calls.presets.ndi_output
	assert.equal(preset.style.text, 'NDI\nOFF')
	assert.deepEqual(preset.feedbacks.map((f) => f.options.state), ['on', 'unknown'])
	await inst.calls.actions.ndi_output.callback({ options: { value: 'toggle' } })
	await waitFor(() => inst.calls.variables.ndi_output === 'yes')
	assert.equal(ndiFb(), true)
	assert.equal(ndiFb('on'), true)
	assert.equal(ndiFb('off'), false)
	await inst.calls.actions.ndi_output.callback({ options: { value: 'start' } })
	await sleep(300)
	assert.equal(inst.calls.variables.ndi_output, 'yes')
	await inst.calls.actions.ndi_output.callback({ options: { value: 'stop' } })
	await waitFor(() => inst.calls.variables.ndi_output === 'no')
})

test('bridge rejects an unknown NDI value', async () => {
	const res = await fetch(`http://127.0.0.1:${bridge.port}/command`, { method: 'POST', body: JSON.stringify({ cmd: 'ndi', value: 'click' }) })
	assert.equal(res.status, 400)
})

test('Switch menu scripts and parsing', () => {
	const st = parseSwitchMenu('TRANS\tCut\t✓\nTRANS\tSmooth\t\nTRANS\tWindshield Wipe\t\nSPEED\tSlowest\t\nSPEED\tSlow\t✓\n')
	assert.deepEqual(st.transitions.map((t) => [t.name, t.selected]), [['Cut', true], ['Smooth', false], ['Windshield Wipe', false]])
	assert.equal(st.speed, 'Slow')
	assert.match(switchMenuScript(5), /menu bar item "Switch"/)
	assert.match(selectTransitionScript(5, 'Smooth "x"'), /menu item "Smooth \\"x\\"" of m/)
	assert.match(transitionSpeedScript(5, 'fast'), /click menu item "Faster" of menu 1 of menu item "Transition Speed"/)
	assert.throws(() => transitionSpeedScript(5, 'warp'))
})

test('transitions: select, toggle Cut/Smooth, feedback, variables, presets', async () => {
	await waitFor(() => inst.calls.variables.transition === 'Cut')
	assert.deepEqual(inst.transitionNames, ['Cut', 'Smooth', 'Windshield Wipe'])
	assert.ok(inst.calls.presets.transition_1 && inst.calls.presets.transition_toggle)
	const fb = (name) => inst.calls.feedbacks.transition_selected.callback({ options: { name } })
	assert.equal(fb('Cut'), true)
	await inst.calls.actions.transition.callback({ options: { name: 'Windshield Wipe' } })
	await waitFor(() => inst.calls.variables.transition === 'Windshield Wipe')
	const toggle = inst.calls.actions.transition_toggle
	await toggle.callback({ options: { a: 'Cut', b: 'Smooth' } })
	await waitFor(() => inst.calls.variables.transition === 'Cut')
	await toggle.callback({ options: { a: 'Cut', b: 'Smooth' } })
	await waitFor(() => inst.calls.variables.transition === 'Smooth')
	assert.equal(fb('Smooth'), true)
	assert.equal(fb('Cut'), false)
	await inst.calls.actions.transition_speed.callback({ options: { value: 'fast' } })
	await waitFor(() => inst.calls.variables.transition_speed === 'Faster')
	await inst.calls.actions.transition.callback({ options: { name: 'Nope' } })
	assert.ok(inst.calls.logs.some(([lvl, m]) => lvl === 'error' && /Transition Nope not found/.test(m)))
})

// ---- Audio meters ----
const { drawMeter } = await import('../dist/meter.js')
const pixel = (buf, w, x, y) => Array.from(buf.slice(4 * (y * w + x), 4 * (y * w + x) + 4))

test('drawMeter draws DL32R-style colours from the -60 dB end', () => {
	const w = 72
	const full = drawMeter({ width: w, height: w, placement: 'left', bars: [{ db: 0 }] })
	assert.equal(full.length, w * w * 4)
	assert.deepEqual(pixel(full, w, 5, 66), [30, 200, 80, 255]) // bottom of a left bar: green
	assert.deepEqual(pixel(full, w, 5, 6), [230, 40, 40, 255]) // top: red
	assert.equal(pixel(full, w, 40, 40)[3], 0) // middle of the button stays transparent
	const quiet = drawMeter({ width: w, height: w, placement: 'left', bars: [{ db: -50, peakDb: -20 }] })
	assert.deepEqual(pixel(quiet, w, 5, 6), [45, 45, 50, 255]) // unlit track
	const muted = drawMeter({ width: w, height: w, placement: 'bottom', bars: [{ db: -3 }], muted: true })
	assert.deepEqual(pixel(muted, w, 36, 66), [110, 75, 0, 255]) // amber track, nothing lit
})

test('meter source reads helper UDP packets and reports a missing helper', async () => {
	const { createMeterSource } = await import('../bridge/wirecast-bridge.mjs')
	const dgram = await import('node:dgram')
	const missing = createMeterSource({ appPath: '/nope/WirecastMeter.app' })
	assert.equal(missing.read().status, 'missing')
	assert.equal(createMeterSource({ enabled: false }).read().status, 'off')
	let launchedPort = 0
	const src = createMeterSource({ appPath: process.execPath, launch: (p) => (launchedPort = p) })
	assert.equal(src.read().status, 'starting')
	await waitFor(() => launchedPort > 0)
	const out = dgram.createSocket('udp4')
	out.send(JSON.stringify({ ok: true, device: 'Test Out', peak: [-12.34, null], rms: [-20, null] }), launchedPort, '127.0.0.1')
	await waitFor(() => src.read().available)
	assert.deepEqual(src.read(), { available: true, status: 'ok', device: 'Test Out', peak: [-12.3, null], rms: [-20, null] })
	out.send(JSON.stringify({ ok: false, status: 'no-wirecast' }), launchedPort, '127.0.0.1')
	await waitFor(() => src.read().status === 'no-wirecast')
	out.close()
	src.close()
})

test('module polls /meters: variables, muted state and meter feedback image', async () => {
	const res = await fetch(`http://127.0.0.1:${bridge.port}/meters`).then((r) => r.json())
	assert.equal(res.available, true)
	await waitFor(() => /^-?\d+$/.test(inst.calls.variables.meter_program ?? ''))
	assert.equal(inst.calls.variables.meter_device, 'Mock Output')
	const fb = inst.calls.feedbacks.program_meter
	const out = fb.callback({ options: { placement: 'left', channel: 'stereo', peak: true }, image: { width: 72, height: 58 } })
	assert.equal(out.imageBuffer.length, 72 * 58 * 4)
	assert.deepEqual(out.imageBufferEncoding, { pixelFormat: 'RGBA' })
	assert.ok(inst.calls.presets.program_meter && inst.calls.presets.monitor_mute_meter)
	await inst.calls.actions.monitor_mute.callback({ options: { value: 'on' } })
	await waitFor(() => inst.calls.variables.meter_program === 'muted')
	await inst.calls.actions.monitor_mute.callback({ options: { value: 'off' } })
	await waitFor(() => inst.calls.variables.meter_program !== 'muted')
})

// ---- Polling must not pile up ----
test('button presses never start extra poll loops', async () => {
	const backend = createMockBackend()
	let reads = 0
	const getState = backend.getState
	backend.getState = async (o) => {
		reads++
		await sleep(150) // a slow Wirecast read
		return getState(o)
	}
	const b = await startServer({ backend, port: 0 })
	const i = new WirecastInstance({})
	await i.init(cfg(b.port, { pollMs: 200, meters: false }))
	await waitFor(() => lastStatus(i) === 'ok')
	for (let n = 0; n < 15; n++) await i.calls.actions.auto_live.callback({ options: { value: 'toggle' } })
	await sleep(400)
	const start = reads
	await sleep(2000)
	// One loop: each cycle is ~150 ms read + 200 ms wait, so about 6 reads in 2 s. Many loops would be far more.
	assert.ok(reads - start <= 8, `expected one poll loop, saw ${reads - start} reads in 2 s`)
	await i.destroy()
	b.server.close()
})

test('simultaneous /state requests share one Wirecast read', async () => {
	const backend = createMockBackend()
	let reads = 0
	const getState = backend.getState
	backend.getState = async (o) => {
		reads++
		await sleep(300)
		return getState(o)
	}
	const b = await startServer({ backend, port: 0 })
	const url = `http://127.0.0.1:${b.port}/state`
	const replies = await Promise.all(Array.from({ length: 6 }, () => fetch(url).then((r) => r.json())))
	assert.ok(replies.every((r) => r.ok && r.running))
	assert.equal(reads, 1)
	b.server.close()
})

test('shot presets load preview on press, and red (live) is listed after green so it wins', () => {
	const p = inst.calls.presets['shot_1_101']
	assert.equal(p.steps[0].down[0].actionId, 'preview_shot')
	assert.deepEqual(p.feedbacks.map((f) => f.feedbackId), ['shot_preview', 'shot_live'])
	assert.equal(p.feedbacks[1].style.bgcolor, 200 * 65536)
})

// ---- Speed: persistent script host, light tally reads, instant feedback ----
const { createScriptHost, createRealBackend, tallyScript, parseTally, mergeTally } = await import('../bridge/wirecast-bridge.mjs')
const { EventEmitter } = await import('node:events')

function fakeHost(handler) {
	const spawned = []
	const spawnHost = () => {
		const c = new EventEmitter()
		c.stdout = new EventEmitter()
		c.stderr = new EventEmitter()
		c.killed = false
		c.kill = () => {
			c.killed = true
			setImmediate(() => c.emit('exit', null))
		}
		c.stdin = {
			write(line) {
				const req = JSON.parse(line)
				Promise.resolve(handler(req.script)).then((r) => {
					if (r === 'hang' || c.killed) return
					c.stdout.emit('data', JSON.stringify(r instanceof Error ? { id: req.id, ok: false, error: r.message } : { id: req.id, ok: true, result: r }) + '\n')
				})
			},
		}
		spawned.push(c)
		return c
	}
	return { spawnHost, spawned }
}

test('script host: results, errors, and a fresh host after a timeout', async () => {
	const f = fakeHost((script) => (script === 'slow' ? 'hang' : script === 'bad' ? new Error('Shot not found (-2700)') : `ran ${script}`))
	const h = createScriptHost({ spawnHost: f.spawnHost })
	assert.equal(await h.run('a'), 'ran a')
	await assert.rejects(h.run('bad'), /Shot not found/)
	await assert.rejects(h.run('slow', 50), /timed out/)
	assert.equal(f.spawned[0].killed, true)
	assert.equal(await h.run('b'), 'ran b') // the old host's exit must not fail this request
	assert.equal(f.spawned.length, 2)
	h.stop()
})

test('tally reads merge onto the last full read, and unknown shots force a full read', () => {
	assert.match(tallyScript({ documentName: '' }), /set out to out & "T" & tab & lid/)
	const tally = parseTally('TDOC\ttrue\tfalse\nT\t1.836282928E+9\t11\t12\nT\t7\t\t\n')
	assert.deepEqual(tally.layers[0], { id: 1836282928, live: 11, preview: 12 })
	assert.equal(tally.autoLive, true)
	const full = { document: { name: 'D', autoLive: false, monitorMuted: false }, layers: [{ id: 1836282928, name: 'L1' }, { id: 7, name: 'L2' }] }
	const names = new Map([[11, 'Cam A'], [12, 'Cam B']])
	const st = mergeTally(full, tally, names)
	assert.deepEqual(st.layers[0], { id: 1836282928, name: 'L1', live: { id: 11, name: 'Cam A' }, preview: { id: 12, name: 'Cam B' } })
	assert.equal(st.layers[1].live, null)
	assert.equal(st.document.autoLive, true)
	assert.equal(mergeTally(full, parseTally('TDOC\tfalse\tfalse\nT\t1836282928\t99\t12\nT\t7\t\t\n'), names), null)
	assert.equal(mergeTally(full, parseTally('TDOC\tfalse\tfalse\nT\t1836282928\t11\t12\n'), names), null)
})

test('real backend: full read first, then light tally reads; commands bypass reads', async () => {
	const reads = []
	const fullText = 'DOCNAME\tD\nDOC\tD\t1\tfalse\tfalse\t\t\nLAYER\t5\tMain Layer 1\t11\tCam A\t11\tCam A\nSHOT\t5\t11\tCam A\tfalse\nSHOT\t5\t12\tCam B\tfalse\n'
	let tallyText = 'TDOC\tfalse\tfalse\nT\t5\t11\t12\n'
	const reader = { run: async (s) => (reads.push(s.includes('"TDOC"') ? 'tally' : 'full'), s.includes('"TDOC"') ? tallyText : fullText) }
	const commands = []
	const commander = { run: async (s) => (commands.push(s), '') }
	const uiCalls = []
	const ui = { run: async (s) => (uiCalls.push(s), s.includes('NDI') ? 'Start\t' : 'TRANS\tCut\t✓\nSPEED\tSlow\t✓\n') }
	const lister = { run: async (s) => (reads.push('list'), fullText) }
	const b = createRealBackend({ hosts: { reader, lister, commander, ui }, findProcess: async () => ({ pid: 1, path: '/Applications/Wirecast.app' }), meters: { read: () => ({}) } })
	const first = await b.getState({ shots: true })
	assert.equal(first.layers[0].shots.length, 2)
	assert.equal(first.switcher.transitions[0].name, 'Cut')
	const second = await b.getState({ shots: false })
	assert.deepEqual(reads, ['list', 'full', 'tally'])
	assert.deepEqual(second.layers[0].preview, { id: 12, name: 'Cam B' })
	tallyText = 'TDOC\tfalse\tfalse\nT\t5\t13\t13\n' // a shot we have no name for yet
	await b.getState({ shots: false })
	assert.deepEqual(reads, ['list', 'full', 'tally', 'tally', 'full'])
	await b.run({ cmd: 'go' })
	assert.equal(commands.length, 1)
	const menuReads = uiCalls.length
	await b.run({ cmd: 'ndi', value: 'start' })
	assert.equal(uiCalls.length, menuReads + 1)
})

test('feedback changes the moment a shot is pressed, before the bridge answers', async () => {
	const backend = createMockBackend()
	const run = backend.run
	backend.run = async (cmd) => {
		await sleep(400) // a slow Wirecast
		return run(cmd)
	}
	const b = await startServer({ backend, port: 0 })
	const i = new WirecastInstance({})
	await i.init(cfg(b.port, { meters: false }))
	await waitFor(() => lastStatus(i) === 'ok' && i.layers[0]?.shots?.length)
	const opts = { mode: 'pick', shot: '1:102', layer: 1, name: '' }
	const ctx = { parseVariablesInString: parse }
	const pressed = i.calls.actions.preview_shot.callback({ options: opts }, ctx)
	await sleep(20)
	assert.equal(await i.calls.feedbacks.shot_preview.callback({ options: opts }, ctx), true) // already green
	assert.equal(await i.calls.feedbacks.shot_live.callback({ options: opts }, ctx), false)
	await pressed
	const go = i.calls.actions.go.callback({ options: { target: 1 } })
	await sleep(20)
	assert.equal(await i.calls.feedbacks.shot_live.callback({ options: opts }, ctx), true) // already red
	await go
	await sleep(600)
	assert.equal(await i.calls.feedbacks.shot_live.callback({ options: opts }, ctx), true) // confirmed by the bridge
	await i.destroy()
	b.server.close()
})

test('finds Wirecast by its program name, never the Wirecast Bridge app', async () => {
	const { parseWirecastPs } = await import('../bridge/wirecast-bridge.mjs')
	const ps = [
		'  412 /Applications/Wirecast Bridge.app/Contents/MacOS/WirecastBridge',
		'  413 /Applications/Wirecast Bridge.app/Contents/Helpers/WirecastMeter',
		'  850 /Applications/Wirecast 16.5.3.app/Contents/Resources/wirecastd',
		'  900 /Applications/Wirecast 16.5.3.app/Contents/MacOS/Wirecast',
	].join('\n')
	assert.deepEqual(parseWirecastPs(ps), { pid: 900, path: '/Applications/Wirecast 16.5.3.app' })
	assert.equal(parseWirecastPs('  412 /Applications/Wirecast Bridge.app/Contents/MacOS/WirecastBridge\n'), null)
	assert.deepEqual(parseWirecastPs(' 77 /Users/me/Apps/Wirecast.app/Contents/MacOS/Wirecast'), { pid: 77, path: '/Users/me/Apps/Wirecast.app' })
})
