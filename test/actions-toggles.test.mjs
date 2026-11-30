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
