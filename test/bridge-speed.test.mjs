import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transitionSpeedScript } from '../bridge/wirecast-bridge.mjs'

// The menu item a script clicks, e.g. 'click menu item "Faster"'.
const clicked = (script) => script.match(/click menu item "[^"]+"/)[0]

// Tests go below this line.

test('dictionary names map to menu items', () => {
    assert.equal(clicked(transitionSpeedScript(1234, 'fast')), 'click menu item "Faster"')
    assert.equal(clicked(transitionSpeedScript(1234, 'FASTEST')), 'click menu item "Fastest"')
    assert.equal(clicked(transitionSpeedScript(1234, 'Slow')), 'click menu item "Slow"')
    assert.equal(clicked(transitionSpeedScript(1234, 'normal')), 'click menu item "Normal"')
})

test('script targets the given process id', () => {
    assert.equal(transitionSpeedScript(1234, 'fast').includes('1234'), true)
})

test('unknown speed throws', () => {
    assert.throws(() => transitionSpeedScript(1, 'bogus'), /Unknown transition speed bogus/)
})
