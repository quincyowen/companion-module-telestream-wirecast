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

test('take live and preview by list or by name', async () => {
	const h = harness();
	await h.run('take_live', { mode: 'pick', shot: '1:10' });
	await h.run('preview_shot', { mode: 'name', layer: 1, name: 'Wide' });
	assert.deepEqual(h.sent, [{ cmd: 'take', layerId: 1, shotId: 10, live: true }, { cmd: 'take', layerId: 1, shotName: 'Wide', live: false }]);
});

test('no shot selected only logs a warning', async () => {
	const h = harness();
	await h.run('take_live', { mode: 'pick', shot: '__none__' });
	assert.deepEqual(h.sent, []);
	assert.deepEqual(h.logs, [['warn', 'Take shot live: no shot selected']]);
});

test('snapshot path uses variables and is trimmed', async () => {
	const h = harness();
	await h.run('snapshot', { path: '$(custom:snapdir)/snap.png ' });
	assert.deepEqual(h.sent, [{ cmd: 'snapshot', path: '/Users/av/Pictures/snap.png' }]);
});

test('blank snapshot path only logs a warning', async () => {
	const h = harness();
	await h.run('snapshot', { path: '  ' });
	assert.deepEqual(h.sent, []);
	assert.deepEqual(h.logs, [['warn', 'Save snapshot: no file path given']]);
});

test('go and playlist', async () => {
	const h = harness();
	await h.run('go', { target: 'doc' });
	await h.run('go', { target: '1' });
	await h.run('playlist', { layer: '1', direction: 'prev' });
	assert.deepEqual(h.sent, [{ cmd: 'go' }, { cmd: 'go', layerId: 1 }, { cmd: 'playlist', layerId: 1, direction: 'prev' }]);
});
