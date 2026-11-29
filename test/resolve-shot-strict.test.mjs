import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveShot } from '../dist/shots.js'
const parse = async (s) => s

test('resolveShot with invalid shot "3:"', async () => {
    assert.deepEqual(await resolveShot({ mode: 'pick', shot: '3:' }, parse), null)
})

test('resolveShot with invalid shot ":4"', async () => {
    assert.deepEqual(await resolveShot({ mode: 'pick', shot: ':4' }, parse), null)
})

test('resolveShot with invalid shot "1:2:3"', async () => {
    assert.deepEqual(await resolveShot({ mode: 'pick', shot: '1:2:3' }, parse), null)
})

test('resolveShot with valid shot "1:10"', async () => {
    assert.deepEqual(await resolveShot({ mode: 'pick', shot: '1:10' }, parse), { layerId: 1, shotId: 10 })
})

test('resolveShot with valid shot "0:0"', async () => {
    assert.deepEqual(await resolveShot({ mode: 'pick', shot: '0:0' }, parse), { layerId: 0, shotId: 0 })
})

test('resolveShot with shot "__none__"', async () => {
    assert.deepEqual(await resolveShot({ mode: 'pick', shot: '__none__' }, parse), null)
})
