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

const cutSelected = { switcher: { transitions: [{ name: 'Cut', selected: true }, { name: 'Smooth', selected: false }], speed: '' } }
const smoothSelected = { switcher: { transitions: [{ name: 'Cut', selected: false }, { name: 'Smooth', selected: true }], speed: '' } }

test('Cut selected switches to Smooth', async () => {
	const h = harness(cutSelected);
	await h.run('transition_toggle', { a: 'Cut', b: 'Smooth' });
	assert.deepEqual(h.sent, [{ cmd: 'transition', name: 'Smooth' }]);
});

test('Smooth selected switches back to Cut', async () => {
	const h = harness(smoothSelected);
	await h.run('transition_toggle', { a: 'Cut', b: 'Smooth' });
	assert.deepEqual(h.sent, [{ cmd: 'transition', name: 'Cut' }]);
});

test('no state yet picks the first transition', async () => {
	const h = harness(null);
	await h.run('transition_toggle', { a: 'Cut', b: 'Smooth' });
	assert.deepEqual(h.sent, [{ cmd: 'transition', name: 'Cut' }]);
});

test('names are trimmed', async () => {
	const h = harness(cutSelected);
	await h.run('transition_toggle', { a: ' Smooth ', b: 'Cut' });
	assert.deepEqual(h.sent, [{ cmd: 'transition', name: 'Smooth' }]);
});

test('a missing name only logs a warning', async () => {
	const h = harness(cutSelected);
	await h.run('transition_toggle', { a: '', b: 'Cut' });
	assert.deepEqual(h.sent, []);
	assert.deepEqual(h.logs, [['warn', 'Toggle transitions: choose both transitions']]);
});
