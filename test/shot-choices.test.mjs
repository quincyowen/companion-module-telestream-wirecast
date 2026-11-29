import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layerChoices, shotChoices, targetMatches, NO_SHOT } from '../dist/shots.js'

const layers = [{ id: 1, name: 'Cameras', live: null, preview: null, shots: [{ id: 10, name: 'Wide', playlist: false }, { id: 11, name: 'Pulpit', playlist: false }] }, { id: 2, name: 'Titles', live: null, preview: null }]
const ref = { id: 10, name: 'Wide' }

test('layerChoices([])', () => {
    assert.deepEqual(layerChoices([]), [{ id: -1, label: '(not connected to Wirecast yet)' }])
})

test('layerChoices(layers)', () => {
    assert.deepEqual(layerChoices(layers), [{ id: 1, label: 'Cameras' }, { id: 2, label: 'Titles' }])
})

test('shotChoices(layers)', () => {
    assert.deepEqual(shotChoices(layers), [{ id: '1:10', label: 'Cameras: Wide' }, { id: '1:11', label: 'Cameras: Pulpit' }])
})

test('NO_SHOT is \'__none__\' and shotChoices([])', () => {
    assert.equal(NO_SHOT, '__none__')
    assert.deepEqual(shotChoices([]), [{ id: '__none__', label: '(no shots found yet; connect to Wirecast)' }])
})

test('targetMatches: (layers[0], ref, { layerId: 1, shotId: 10 })', () => {
    assert.equal(targetMatches(layers[0], ref, { layerId: 1, shotId: 10 }), true)
})

test('targetMatches: (layers[0], ref, { layerId: 1, shotId: 11 })', () => {
    assert.equal(targetMatches(layers[0], ref, { layerId: 1, shotId: 11 }), false)
})

test('targetMatches: (layers[0], ref, { layerId: 1, shotName: \'Wide\' })', () => {
    assert.equal(targetMatches(layers[0], ref, { layerId: 1, shotName: 'Wide' }), true)
})

test('targetMatches: (layers[0], ref, { layerId: 1, shotName: \'wide\' })', () => {
    assert.equal(targetMatches(layers[0], ref, { layerId: 1, shotName: 'wide' }), false)
})

test('targetMatches: (undefined, ref, { layerId: 1, shotId: 10 })', () => {
    assert.equal(targetMatches(undefined, ref, { layerId: 1, shotId: 10 }), false)
})

test('targetMatches: (layers[0], null, { layerId: 1, shotId: 10 })', () => {
    assert.equal(targetMatches(layers[0], null, { layerId: 1, shotId: 10 }), false)
})
