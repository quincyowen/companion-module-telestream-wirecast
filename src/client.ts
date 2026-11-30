import type { BridgeState, MeterReply } from './types.js'
import type { Config } from './config.js'

export function bridgeUrl(host: string, port: number, path: string): string {
	let h = host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '')
	let p = port
	const m = h.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/)
	if (m) {
		h = m[1]
		p = Number(m[2])
	} else if (!h.startsWith('[') && h.includes(':')) {
		h = `[${h}]`
	}
	return `http://${h}:${p}${path}`
}

export class BridgeClient {
	constructor(private config: Config) {}

	setConfig(config: Config): void {
		this.config = config
	}

	private url(path: string): string {
		return bridgeUrl(this.config.host, this.config.port, path)
	}

	private headers(): Record<string, string> {
		const h: Record<string, string> = { 'content-type': 'application/json' }
		if (this.config.token) h['x-token'] = this.config.token
		return h
	}

	private async request<T>(method: string, path: string, body?: unknown, timeoutMs = 4000): Promise<T> {
		const res = await fetch(this.url(path), {
			method,
			headers: this.headers(),
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(timeoutMs),
		})
		let data: any = null
		try {
			data = await res.json()
		} catch {
			// fall through; handled below
		}
		if (!res.ok || (data && data.ok === false)) {
			throw new Error(data?.error ?? `Bridge returned HTTP ${res.status}`)
		}
		return data as T
	}

	getState(withShots: boolean): Promise<BridgeState> {
		return this.request<BridgeState>('GET', `/state${withShots ? '?shots=1' : ''}`, undefined, 8000)
	}

	getMeters(): Promise<MeterReply> {
		return this.request<MeterReply>('GET', '/meters', undefined, 1000)
	}

	command(cmd: Record<string, unknown>): Promise<unknown> {
		return this.request('POST', '/command', cmd)
	}
}
