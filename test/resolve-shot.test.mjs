import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveShot } from '../dist/shots.js'

const parse = async (s) => s.replace('$(internal:x)', 'Pulpit')

test('resolveShot mode pick shot 1:10', async () => {
    const options = { mode: 'pick', shot: '1:10' }
    const expected = { layerId: 1, shotId: 10 }
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode pick shot __none__', async () => {
    const options = { mode: 'pick', shot: '__none__' }
    const expected = null
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode pick shot abc', async () => {
    const options = { mode: 'pick', shot: 'abc' }
    const expected = null
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode pick shot 1:x', async () => {
    const options = { mode: 'pick', shot: '1:x' }
    const expected = null
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode name layer 2 name Pulpit', async () => {
    const options = { mode: 'name', layer: 2, name: '  Pulpit ' }
    const expected = { layerId: 2, shotName: 'Pulpit' }
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode name layer 2 name $(internal:x)', async () => {
    const options = { mode: 'name', layer: 2, name: '$(internal:x)' }
    const expected = { layerId: 2, shotName: 'Pulpit' }
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode name layer -1 name Wide', async () => {
    const options = { mode: 'name', layer: -1, name: 'Wide' }
    const expected = null
    assert.deepEqual(await resolveShot(options, parse), expected)
})

test('resolveShot mode name layer 2 name   ', async () => {
    const options = { mode: 'name', layer: 2, name: '   ' }
    const expected = null
    assert.deepEqual(await resolveShot(options, parse), expected)
})
