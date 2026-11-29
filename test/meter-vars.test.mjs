import { test } from 'node:test'
import assert from 'node:assert/strict'
import { meterVariableValues } from '../dist/variables.js'

const m = { device: 'MacBook Speakers', peak: [-12.4, -20.6], rms: [null, null], hold: [null, null] }

test('meterVariableValues(null, false)', () => {
    assert.deepEqual(meterVariableValues(null, false), { meter_program: '-', meter_program_l: '-', meter_program_r: '-', meter_device: '' })
})

test('meterVariableValues(m, true)', () => {
    assert.deepEqual(meterVariableValues(m, true), { meter_program: 'muted', meter_program_l: 'muted', meter_program_r: 'muted', meter_device: 'MacBook Speakers' })
})

test('meterVariableValues(m, false)', () => {
    assert.deepEqual(meterVariableValues(m, false), { meter_program: '-12', meter_program_l: '-12', meter_program_r: '-21', meter_device: 'MacBook Speakers' })
})

test('meterVariableValues({ ...m, peak: [null, -3.2] }, false)', () => {
    assert.deepEqual(meterVariableValues({ ...m, peak: [null, -3.2] }, false), { meter_program: '-3', meter_program_l: '-inf', meter_program_r: '-3', meter_device: 'MacBook Speakers' })
})

test('meterVariableValues({ ...m, peak: [null, null] }, false)', () => {
    assert.deepEqual(meterVariableValues({ ...m, peak: [null, null] }, false), { meter_program: '-inf', meter_program_l: '-inf', meter_program_r: '-inf', meter_device: 'MacBook Speakers' })
})
