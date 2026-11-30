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

const st = { running: true, assumed: { broadcasting: true, recording: false }, document: { autoLive: true, monitorMuted: false }, ndi: { on: false, label: 'NDI' }, switcher: { transitions: [{ name: 'Cut', selected: false }, { name: 'Smooth', selected: true }], speed: '' } }

test('NDI output state', async (t) => {
	const h = harness(st);
	assert.equal(h.check('ndi_output', { state: 'on' }), false);
	assert.equal(h.check('ndi_output', { state: 'off' }), true);
	assert.equal(h.check('ndi_output', { state: 'unknown' }), false);
	assert.equal(h.check('ndi_output', {}), false);
});

test('NDI unknown when the menu could not be read or there is no state', async (t) => {
	assert.equal(harness({ running: false, assumed: { broadcasting: false, recording: false }, ndi: { on: null, label: '' } }).check('ndi_output', { state: 'unknown' }), true);
	assert.equal(harness(null).check('ndi_output', { state: 'unknown' }), true);
});

test('selected transition', async (t) => {
	const h = harness(st);
	assert.equal(h.check('transition_selected', { name: 'Smooth' }), true);
	assert.equal(h.check('transition_selected', { name: 'Cut' }), false);
});

test('document and output flags', async (t) => {
	const h = harness(st);
	assert.equal(h.check('auto_live'), true);
	assert.equal(h.check('monitor_muted'), false);
	assert.equal(h.check('broadcasting'), true);
	assert.equal(h.check('recording'), false);
	assert.equal(h.check('wirecast_ready'), true);
});

test('everything is false with no state', async (t) => {
	const h = harness(null);
	assert.equal(h.check('auto_live'), false);
	assert.equal(h.check('wirecast_ready'), false);
	assert.equal(h.check('transition_selected', { name: 'Cut' }), false);
});
