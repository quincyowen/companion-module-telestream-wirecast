import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState } from '../bridge/wirecast-bridge.mjs'

// AppleScript output with Windows line endings: two documents, two layers, one shot for layer 1
// and one SHOT line for a layer (9) that does not exist.
const TEXT =
	'DOCNAME\tSunday.wcst\r\nDOCNAME\tRehearsal\r\nDOC\tSunday.wcst\t7\tfalse\ttrue\tnormal\t\r\n' +
	'LAYER\t1\tCameras\t11\tWide\t\t\r\nLAYER\t2\tTitles\t\t\t21\tLower Third\r\n' +
	'SHOT\t1\t11\tWide\tfalse\r\nSHOT\t9\t99\tOrphan\tfalse\r\n'

// Tests go below this line.

test('reads documents and the current document', () => {
    const st = parseState(TEXT, true);
    assert.deepEqual(st.documents, ['Sunday.wcst', 'Rehearsal']);
    assert.deepEqual(st.document, { name: 'Sunday.wcst', id: 7, autoLive: false, monitorMuted: true, transitionSpeed: 'normal', transitionPopup: null });
});

test('reads layers, live and preview shots, and skips shots for unknown layers', () => {
    assert.deepEqual(parseState(TEXT, true).layers, [
        { id: 1, name: 'Cameras', live: { id: 11, name: 'Wide' }, preview: null, shots: [{ id: 11, name: 'Wide', playlist: false }] },
        { id: 2, name: 'Titles', live: null, preview: { id: 21, name: 'Lower Third' }, shots: [] }
    ]);
});

test('without shots, layers carry no shot list', () => {
    const layers = parseState(TEXT, false).layers;
    assert.equal(layers[0].shots, undefined);
    assert.equal(layers[1].shots, undefined);
    assert.deepEqual(layers[1].preview, { id: 21, name: 'Lower Third' });
});

test('empty text', () => {
    assert.deepEqual(parseState('', true), { document: null, documents: [], layers: [] });
});
