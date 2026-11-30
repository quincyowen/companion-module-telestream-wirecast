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

const layers = [{ id: 1, name: 'Cameras', live: { id: 10, name: 'Wide' }, preview: { id: 11, name: 'Pulpit' }, shots: [] }];

test('shot picked from the list', async () => {
	const h = harness({ running: true }, layers);
	assert.equal(await h.check('shot_live', { mode: 'pick', shot: '1:10' }), true);
	assert.equal(await h.check('shot_live', { mode: 'pick', shot: '1:11' }), false);
	assert.equal(await h.check('shot_preview', { mode: 'pick', shot: '1:11' }), true);
});

test('shot chosen by layer and name', async () => {
	const h = harness({ running: true }, layers);
	assert.equal(await h.check('shot_live', { mode: 'name', layer: 1, name: 'Wide' }), true);
	assert.equal(await h.check('shot_preview', { mode: 'name', layer: 1, name: 'Wide' }), false);
});

test('unknown layer or no shot is false', async () => {
	const h = harness({ running: true }, layers);
	assert.equal(await h.check('shot_live', { mode: 'pick', shot: '2:10' }), false);
	assert.equal(await h.check('shot_live', { mode: 'pick', shot: '__none__' }), false);
});
