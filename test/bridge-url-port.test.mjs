import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bridgeUrl } from '../dist/client.js'

test('a port typed into the address wins over the port field', () => {
	assert.equal(bridgeUrl('192.168.10.20:7391', 7390, '/state'), 'http://192.168.10.20:7391/state')
	assert.equal(bridgeUrl('wirecast-mac.local:7390', 7390, '/state'), 'http://wirecast-mac.local:7390/state')
	assert.equal(bridgeUrl('[fe80::1]:8080', 7390, '/state'), 'http://[fe80::1]:8080/state')
	assert.equal(bridgeUrl('http://192.168.10.20:7391/', 7390, '/state'), 'http://192.168.10.20:7391/state')
})

test('a pasted path after the address is dropped', () => {
	assert.equal(bridgeUrl('http://192.168.10.20/state', 7390, '/meters'), 'http://192.168.10.20:7390/meters')
})

test('addresses without a port still use the port field', () => {
	assert.equal(bridgeUrl('127.0.0.1', 7390, '/state'), 'http://127.0.0.1:7390/state')
	assert.equal(bridgeUrl('::1', 7390, '/state'), 'http://[::1]:7390/state')
	assert.equal(bridgeUrl('fe80::1', 7390, '/state'), 'http://[fe80::1]:7390/state')
	assert.equal(bridgeUrl('[fe80::1]', 80, '/command'), 'http://[fe80::1]:80/command')
})
