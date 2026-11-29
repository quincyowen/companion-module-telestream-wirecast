import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transitionSpeedScript } from '../bridge/wirecast-bridge.mjs'

// The menu item a script clicks, e.g. 'click menu item "Faster"'.
const clicked = (script) => script.match(/click menu item "[^"]+"/)[0]

// Tests go below this line.
