import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTally, mergeTally } from '../bridge/wirecast-bridge.mjs'

const full = {
	document: { name: 'S', id: 1, autoLive: false, monitorMuted: false, transitionSpeed: 'normal', transitionPopup: null },
	documents: ['S'],
	layers: [{ id: 1, name: 'Cameras', live: null, preview: null }],
}
const names = new Map([[5, 'Pulpit']])

// Tests go below this line.

test('empty tally text gives defaults', () => {
    assert.deepEqual(parseTally(''), { autoLive: false, monitorMuted: false, layers: [] });
});

test('CR-only line endings', () => {
    assert.deepEqual(parseTally('TDOC\ttrue\ttrue\rT\t1\t\t5\r'), { autoLive: true, monitorMuted: true, layers: [{ id: 1, live: null, preview: 5 }] });
});

test('merge fills shot names and document flags without changing the full read', () => {
    const st = mergeTally(full, parseTally('TDOC\ttrue\ttrue\nT\t1\t\t5\n'), names);
    assert.deepEqual(st.layers, [{ id: 1, name: 'Cameras', live: null, preview: { id: 5, name: 'Pulpit' } }]);
    assert.equal(st.document.autoLive, true);
    assert.equal(st.document.monitorMuted, true);
    assert.equal(st.document.name, 'S');
    assert.equal(full.document.autoLive, false);
});

test('merge gives null without a full read or when layer ids differ', () => {
    assert.equal(mergeTally(null, parseTally('T\t1\t\t\n'), names), null);
    assert.equal(mergeTally(full, parseTally('TDOC\tfalse\tfalse\nT\t2\t\t\n'), names), null);
});
