import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getActions } from '../dist/actions.js'

// A stand-in for the module instance. run(id, options) calls one action's callback; every
// command the action sends lands in sent, every log line in logs.
function harness(state = null) {
	const sent = []
	const logs = []
	const self = {
		layers: [{ id: 1, name: 'Cameras', live: null, preview: null, shots: [{ id: 10, name: 'Wide', playlist: false }] }],
		transitionNames: ['Cut', 'Smooth'],
		state,
		log: (level, msg) => logs.push([level, msg]),
		send: async (cmd) => {
			sent.push(cmd)
		},
	}
	const actions = getActions(self)
	const context = { parseVariablesInString: async (s) => s.replace('$(custom:snapdir)', '/Users/av/Pictures') }
	const run = (id, options) => actions[id].callback({ options }, context)
	return { sent, logs, run }
}

// Tests go below this line.

test('on/off/toggle actions send true, false or toggle', async () => {
	const h = harness()
	await h.run('auto_live', { value: 'on' })
	await h.run('auto_live', { value: 'off' })
	await h.run('auto_live', { value: 'toggle' })
	await h.run('monitor_mute', { value: 'on' })
	assert.deepEqual(h.sent, [{ cmd: 'autoLive', value: true }, { cmd: 'autoLive', value: false }, { cmd: 'autoLive', value: 'toggle' }, { cmd: 'monitorMute', value: true }])
})

test('start/stop actions pass the choice through', async () => {
	const h = harness()
	await h.run('broadcast', { value: 'start' })
	await h.run('record', { value: 'stop' })
	await h.run('ndi_output', { value: 'toggle' })
	assert.deepEqual(h.sent, [{ cmd: 'broadcast', value: 'start' }, { cmd: 'record', value: 'stop' }, { cmd: 'ndi', value: 'toggle' }])
})

test('transition actions', async () => {
	const h = harness()
	await h.run('transition_popup', { value: '2' })
	await h.run('transition_speed', { value: 'fast' })
	await h.run('transition', { name: 'Smooth' })
	assert.deepEqual(h.sent, [{ cmd: 'transitionPopup', value: 2 }, { cmd: 'transitionSpeed', value: 'fast' }, { cmd: 'transition', name: 'Smooth' }])
})

test('blank transition name only logs a warning', async () => {
	const h = harness()
	await h.run('transition', { name: '' })
	assert.deepEqual(h.sent, [])
	assert.deepEqual(h.logs, [['warn', 'Select transition: no transition chosen']])
})
