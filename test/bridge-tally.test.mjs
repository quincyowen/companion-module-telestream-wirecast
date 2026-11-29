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
