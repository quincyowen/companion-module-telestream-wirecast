import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

mock.module('@companion-module/base', {
	namedExports: {
		combineRgb: (r, g, b) => r * 65536 + g * 256 + b,
		splitRgb: (c) => ({ r: (c >> 16) & 255, g: (c >> 8) & 255, b: c & 255 }),
	},
})
const { getFeedbacks } = await import('../dist/feedbacks.js')

// A stand-in for the module instance. check(id, options) runs one feedback's callback.
function harness(state, layers = []) {
	const self = { layers, transitionNames: ['Cut', 'Smooth'], state, meter: null }
	const feedbacks = getFeedbacks(self)
	const context = { parseVariablesInString: async (s) => s }
	const check = (id, options = {}) => feedbacks[id].callback({ options }, context)
	return { self, check }
}

// Tests go below this line.
