import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bridgeUrl, BridgeClient } from '../dist/client.js'

test('plain addresses', () => {
	assert.equal(bridgeUrl('127.0.0.1', 7390, '/state'), 'http://127.0.0.1:7390/state')
	assert.equal(bridgeUrl(' wirecast-mac.local ', 7390, '/meters'), 'http://wirecast-mac.local:7390/meters')
})

test('pasted URLs lose their scheme and trailing slash', () => {
	assert.equal(bridgeUrl('http://192.168.10.20/', 7390, '/state'), 'http://192.168.10.20:7390/state')
	assert.equal(bridgeUrl('HTTPS://192.168.10.20', 7390, '/state'), 'http://192.168.10.20:7390/state')
})

test('IPv6 addresses get brackets', () => {
	assert.equal(bridgeUrl('::1', 7390, '/state'), 'http://[::1]:7390/state')
	assert.equal(bridgeUrl('[fe80::1]', 80, '/command'), 'http://[fe80::1]:80/command')
})

test('BridgeClient builds its URLs with bridgeUrl', () => {
	const c = new BridgeClient({ host: '::1', port: 7390, token: '', pollMs: 250, meters: true })
	assert.equal(c.url('/state'), 'http://[::1]:7390/state')
})
