import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawMeter } from '../dist/meter.js'

// RGBA of pixel (x, y) in a buffer that is w pixels wide.
const px = (buf, w, x, y) => Array.from(buf.slice(4 * (y * w + x), 4 * (y * w + x) + 4))

// Tests go below this line.

test('left bar at -30 dB lights the lower half', () => {
    const b = drawMeter({ width: 10, height: 20, placement: 'left', bars: [{ db: -30 }] });
    assert.equal(b.length, 800);
    assert.deepEqual(px(b, 10, 2, 17), [30, 200, 80, 255]);
    assert.deepEqual(px(b, 10, 4, 10), [30, 200, 80, 255]);
    assert.deepEqual(px(b, 10, 2, 9), [45, 45, 50, 255]);
    assert.deepEqual(px(b, 10, 5, 17), [0, 0, 0, 0]);
    assert.deepEqual(px(b, 10, 2, 1), [0, 0, 0, 0]);
});

test('muted shows an amber track', () => {
    const b = drawMeter({ width: 10, height: 20, placement: 'left', bars: [{ db: -30 }], muted: true });
    assert.deepEqual(px(b, 10, 2, 17), [110, 75, 0, 255]);
});

test('full scale is red at the top', () => {
    const b = drawMeter({ width: 10, height: 20, placement: 'left', bars: [{ db: 0 }] });
    assert.deepEqual(px(b, 10, 2, 2), [230, 40, 40, 255]);
    assert.deepEqual(px(b, 10, 2, 17), [30, 200, 80, 255]);
});

test('silence draws only the track', () => {
    const b = drawMeter({ width: 10, height: 20, placement: 'left', bars: [{}] });
    assert.deepEqual(px(b, 10, 2, 17), [45, 45, 50, 255]);
});

test('bottom bar with a peak mark', () => {
    const b = drawMeter({ width: 20, height: 10, placement: 'bottom', bars: [{ db: -60, peakDb: -30 }] });
    assert.deepEqual(px(b, 20, 10, 7), [255, 255, 255, 255]);
    assert.deepEqual(px(b, 20, 9, 7), [45, 45, 50, 255]);
    assert.deepEqual(px(b, 20, 10, 4), [0, 0, 0, 0]);
});
