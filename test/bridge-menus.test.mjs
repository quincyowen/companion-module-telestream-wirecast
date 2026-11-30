import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseNdi, parseSwitchMenu } from '../bridge/wirecast-bridge.mjs'

// Tests go below this line.

test('NDI item with Windows line ending', () => {
    assert.deepEqual(parseNdi('Stop NDI Output\t\r\n'), { on: true, label: 'Stop NDI Output' });
});

test('empty NDI read is unknown', () => {
    assert.deepEqual(parseNdi(''), { on: null, label: '' });
});

test('Switch menu with nothing checked', () => {
    assert.deepEqual(parseSwitchMenu('TRANS\tCut\t\r\nTRANS\tSmooth\t\r\nSPEED\tNormal\t\r\n'), { transitions: [{ name: 'Cut', selected: false }, { name: 'Smooth', selected: false }], speed: '' });
});

test('empty Switch menu read', () => {
    assert.deepEqual(parseSwitchMenu(''), { transitions: [], speed: '' });
});
