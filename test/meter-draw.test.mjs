import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawMeter } from '../dist/meter.js'

// RGBA of pixel (x, y) in a buffer that is w pixels wide.
const px = (buf, w, x, y) => Array.from(buf.slice(4 * (y * w + x), 4 * (y * w + x) + 4))

// Tests go below this line.
