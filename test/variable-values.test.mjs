import { test } from 'node:test'
import assert from 'node:assert/strict'
import { variableValues, variableDefinitions } from '../dist/variables.js'

test('disconnected state clears everything', () => {
    assert.deepEqual(variableValues(null, [], 2), { connected: 'no', document: '', auto_live: 'no', monitor_muted: 'no', transition: '', transition_speed: '', broadcasting: 'no', recording: 'no', ndi_output: 'unknown', layer1_name: '', layer1_live: '', layer1_preview: '', layer2_name: '', layer2_live: '', layer2_preview: '' })
})

const state = { ok: true, running: true, assumed: { broadcasting: true, recording: false }, document: { name: 'Sunday.wcst', id: 1, autoLive: true, monitorMuted: false, transitionSpeed: 'Normal', transitionPopup: null }, ndi: { on: false, label: 'NDI' }, switcher: { transitions: [{ name: 'Cut', selected: false }, { name: 'Smooth', selected: true }], speed: 'Fast' } }
const layers = [{ id: 1, name: 'Cameras', live: { id: 5, name: 'Wide' }, preview: null }]

test('connected state', () => {
    assert.deepEqual(variableValues(state, layers, 0), { connected: 'yes', document: 'Sunday.wcst', auto_live: 'yes', monitor_muted: 'no', transition: 'Smooth', transition_speed: 'Fast', broadcasting: 'yes', recording: 'no', ndi_output: 'no', layer1_name: 'Cameras', layer1_live: 'Wide', layer1_preview: '' })
})

test('definitions grow by three per layer', () => {
    assert.equal(variableDefinitions([]).length, 13)
    const two = variableDefinitions([{ id: 1, name: 'A', live: null, preview: null }, { id: 2, name: 'B', live: null, preview: null }])
    assert.equal(two.length, 19)
    assert.equal(two[two.length - 1].variableId, 'layer2_preview')
})
