export function bridgeUrl(host, port, path) {
    let h = host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    let p = port;
    const m = h.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
    if (m) {
        h = m[1];
        p = Number(m[2]);
    }
    else if (!h.startsWith('[') && h.includes(':')) {
        h = `[${h}]`;
    }
    return `http://${h}:${p}${path}`;
}
export class BridgeClient {
    config;
    constructor(config) {
        this.config = config;
    }
    setConfig(config) {
        this.config = config;
    }
    url(path) {
        return bridgeUrl(this.config.host, this.config.port, path);
    }
    headers() {
        const h = { 'content-type': 'application/json' };
        if (this.config.token)
            h['x-token'] = this.config.token;
        return h;
    }
    async request(method, path, body, timeoutMs = 4000) {
        const res = await fetch(this.url(path), {
            method,
            headers: this.headers(),
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
        });
        let data = null;
        try {
            data = await res.json();
        }
        catch {
            // fall through; handled below
        }
        if (!res.ok || (data && data.ok === false)) {
            throw new Error(data?.error ?? `Bridge returned HTTP ${res.status}`);
        }
        return data;
    }
    getState(withShots) {
        return this.request('GET', `/state${withShots ? '?shots=1' : ''}`, undefined, 8000);
    }
    getMeters() {
        return this.request('GET', '/meters', undefined, 1000);
    }
    command(cmd) {
        return this.request('POST', '/command', cmd);
    }
}
//# sourceMappingURL=client.js.map