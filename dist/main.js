import { InstanceBase, InstanceStatus, runEntrypoint } from '@companion-module/base';
import { getConfigFields } from './config.js';
import { BridgeClient } from './client.js';
import { getActions } from './actions.js';
import { getFeedbacks } from './feedbacks.js';
import { getPresets } from './presets.js';
import { meterVariableValues, variableDefinitions, variableValues } from './variables.js';
const SHOT_REFRESH_MS = 30000; // full shot-list refresh this often (a shot-list read takes a few seconds)
const MENU_HOLD_MS = 2500; // keep a predicted NDI / transition state this long while the bridge re-reads its menus
const METER_MS = 100; // meter refresh while meters are on and Wirecast is running
const METER_IDLE_MS = 1000; // check again this often while meters are off or unavailable
const PEAK_HOLD_MS = 1500;
export class WirecastInstance extends InstanceBase {
    config;
    client;
    state = null;
    layers = [];
    transitionNames = [];
    meter = null;
    meterStatus = 'off';
    timer;
    destroyed = false;
    pollCount = 0;
    shotsDirty = true;
    signature = '';
    lastLayerCount = 0;
    lastStatus = '';
    lastNdiError = '';
    polling = false;
    refreshPending = false;
    lastShotsAt = 0;
    cmdsInFlight = 0;
    cmdDoneAt = 0;
    menuHoldUntil = 0;
    meterTimer;
    holdAt = [0, 0];
    lastMeterVars = '';
    async init(config) {
        this.config = this.withDefaults(config);
        this.client = new BridgeClient(this.config);
        this.rebuildDefinitions();
        this.updateStatus(InstanceStatus.Connecting);
        void this.poll();
        void this.pollMeters();
    }
    async destroy() {
        this.destroyed = true;
        if (this.timer)
            clearTimeout(this.timer);
        if (this.meterTimer)
            clearTimeout(this.meterTimer);
    }
    async configUpdated(config) {
        this.config = this.withDefaults(config);
        this.client.setConfig(this.config);
        this.shotsDirty = true;
        this.refreshNow();
    }
    getConfigFields() {
        return getConfigFields();
    }
    withDefaults(c) {
        return {
            host: (c.host || '127.0.0.1').trim(),
            port: Number(c.port) || 7390,
            token: c.token ?? '',
            pollMs: Math.min(5000, Math.max(200, Number(c.pollMs) || 250)),
            meters: c.meters !== false,
        };
    }
    /**
     * Send a command to the bridge. Buttons change at once from a local prediction of the result;
     * the next poll (started right after the command finishes) confirms or corrects it.
     */
    async send(cmd) {
        this.predict(cmd);
        this.cmdsInFlight++;
        try {
            await this.client.command(cmd);
            this.log('debug', `Sent ${JSON.stringify(cmd)}`);
        }
        catch (e) {
            this.menuHoldUntil = 0;
            this.log('error', `Command ${String(cmd.cmd)} failed: ${e.message}`);
        }
        finally {
            this.cmdsInFlight--;
            this.cmdDoneAt = Date.now();
        }
        this.refreshNow();
    }
    /** Apply the expected result of a command to the local state, so feedback updates immediately. */
    predict(cmd) {
        const st = this.state;
        if (!st?.running || !st.document || !st.layers)
            return;
        const doc = st.document;
        const layerOf = (id) => st.layers.find((l) => l.id === Number(id));
        const flip = (v, cur) => (v === 'toggle' ? !cur : !!v);
        switch (cmd.cmd) {
            case 'take': {
                const l = layerOf(cmd.layerId);
                const shot = l?.shots?.find((s) => (cmd.shotId != null ? s.id === Number(cmd.shotId) : s.name === cmd.shotName));
                if (!l || !shot)
                    return;
                l.preview = { id: shot.id, name: shot.name };
                if (cmd.live || doc.autoLive)
                    l.live = { ...l.preview };
                break;
            }
            case 'go':
                for (const l of cmd.layerId != null ? [layerOf(cmd.layerId)] : st.layers)
                    if (l?.preview)
                        l.live = { ...l.preview };
                break;
            case 'autoLive':
                doc.autoLive = flip(cmd.value, doc.autoLive);
                break;
            case 'monitorMute':
                doc.monitorMuted = flip(cmd.value, doc.monitorMuted);
                break;
            case 'ndi': {
                const on = cmd.value === 'toggle' ? !st.ndi?.on : cmd.value === 'start';
                st.ndi = { ...(st.ndi ?? { label: '' }), on, label: on ? 'Stop' : 'Start' };
                this.menuHoldUntil = Date.now() + MENU_HOLD_MS;
                break;
            }
            case 'transition': {
                if (!st.switcher?.transitions.some((t) => t.name === cmd.name))
                    return;
                st.switcher = { ...st.switcher, transitions: st.switcher.transitions.map((t) => ({ ...t, selected: t.name === cmd.name })) };
                this.menuHoldUntil = Date.now() + MENU_HOLD_MS;
                break;
            }
            default:
                return;
        }
        this.pushVariables();
        this.checkAllFeedbacks();
    }
    /** Poll as soon as possible. Never starts a second poll loop: if one is in flight, it re-polls when done. */
    refreshNow() {
        if (this.destroyed)
            return;
        if (this.polling) {
            this.refreshPending = true;
            return;
        }
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = undefined;
        void this.poll();
    }
    async poll() {
        if (this.destroyed || this.polling)
            return;
        this.polling = true;
        this.refreshPending = false;
        const wantShots = this.shotsDirty || Date.now() - this.lastShotsAt > SHOT_REFRESH_MS;
        const startedAt = Date.now();
        try {
            const st = await this.client.getState(wantShots);
            // A read that started before a command finished shows the old state; drop it and read again.
            if (this.cmdsInFlight > 0 || startedAt < this.cmdDoneAt)
                this.refreshPending = true;
            else
                this.applyState(st, wantShots);
        }
        catch (e) {
            this.state = null;
            this.setStatus(InstanceStatus.ConnectionFailure, `Bridge unreachable: ${e.message}`);
            this.pushVariables();
            this.checkAllFeedbacks();
        }
        this.pollCount++;
        this.polling = false;
        if (this.destroyed)
            return;
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.poll(), this.refreshPending ? 0 : this.config.pollMs);
    }
    applyState(st, hadShots) {
        if (!st.running || !st.layers || !st.document) {
            this.state = { ...st, running: false };
            this.setStatus(InstanceStatus.UnknownWarning, 'Bridge connected, but Wirecast is not running');
            this.pushVariables();
            this.checkAllFeedbacks();
            return;
        }
        // Right after an NDI or transition press the bridge may still report its previous menu read.
        let { ndi, switcher } = st;
        if (Date.now() < this.menuHoldUntil && this.state) {
            const sel = (sw) => sw?.transitions.find((t) => t.selected)?.name;
            if (this.state.ndi && ndi?.on !== this.state.ndi.on)
                ndi = this.state.ndi;
            if (this.state.switcher && sel(switcher) !== sel(this.state.switcher))
                switcher = this.state.switcher;
        }
        // Keep the last shot lists when this poll did not ask for them.
        const prev = new Map(this.layers.map((l) => [l.id, l.shots]));
        const layers = st.layers.map((l) => ({ ...l, shots: l.shots ?? prev.get(l.id) }));
        this.state = { ...st, layers, ndi, switcher };
        this.layers = layers;
        if (hadShots) {
            this.shotsDirty = false;
            this.lastShotsAt = Date.now();
        }
        this.setStatus(InstanceStatus.Ok);
        const ndiError = st.ndi?.error ?? '';
        if (ndiError && ndiError !== this.lastNdiError) {
            this.log('warn', `Cannot read NDI output state (allow the bridge in Accessibility settings): ${ndiError}`);
        }
        this.lastNdiError = ndiError;
        // Keep the last known transition list if this poll could not read the Switch menu.
        const names = st.switcher?.transitions.map((t) => t.name) ?? [];
        if (names.length)
            this.transitionNames = names;
        const sig = JSON.stringify([
            layers.map((l) => [l.id, l.name, (l.shots ?? []).map((s) => [s.id, s.name])]),
            this.transitionNames,
        ]);
        if (sig !== this.signature) {
            this.signature = sig;
            this.rebuildDefinitions();
        }
        this.pushVariables();
        this.checkAllFeedbacks();
    }
    /** Separate fast loop for audio levels; the bridge serves these without AppleScript. */
    async pollMeters() {
        if (this.destroyed)
            return;
        let next = METER_IDLE_MS;
        if (this.config.meters && this.state?.running) {
            try {
                const r = await this.client.getMeters();
                if (r.available && r.peak && r.rms) {
                    this.applyMeter(r.device ?? '', r.peak, r.rms);
                    next = METER_MS;
                }
                else {
                    this.clearMeter(r.status + (r.error ? `: ${r.error}` : ''));
                    next = r.status === 'starting' || r.status === 'stale' ? 250 : METER_IDLE_MS;
                }
            }
            catch (e) {
                this.clearMeter(`bridge: ${e.message}`);
            }
        }
        else {
            this.clearMeter(this.config.meters ? 'Wirecast not running' : 'off');
        }
        if (!this.destroyed)
            this.meterTimer = setTimeout(() => void this.pollMeters(), next);
    }
    applyMeter(device, peak, rms) {
        const now = Date.now();
        const hold = [0, 1].map((i) => {
            const prev = this.meter?.hold[i] ?? null;
            const p = peak[i] ?? null;
            if (p !== null && (prev === null || p >= prev || now - this.holdAt[i] > PEAK_HOLD_MS)) {
                this.holdAt[i] = now;
                return p;
            }
            return now - this.holdAt[i] > PEAK_HOLD_MS ? p : prev;
        });
        this.meter = { device, peak, rms, hold };
        this.setMeterStatus('ok');
        this.meterChanged();
    }
    clearMeter(status) {
        this.setMeterStatus(status);
        if (this.meter === null && this.lastMeterVars)
            return;
        this.meter = null;
        this.meterChanged();
    }
    setMeterStatus(status) {
        if (status === this.meterStatus)
            return;
        this.meterStatus = status;
        if (status !== 'ok' && status !== 'off' && status !== 'starting' && status !== 'Wirecast not running') {
            this.log('warn', `Audio meter not available (${status})`);
        }
    }
    meterChanged() {
        const vars = meterVariableValues(this.meter, !!this.state?.document?.monitorMuted);
        const key = JSON.stringify([vars, this.meter?.peak, this.meter?.hold]);
        if (key === this.lastMeterVars)
            return;
        this.lastMeterVars = key;
        this.setVariableValues(vars);
        this.checkFeedbacks('program_meter');
    }
    setStatus(status, message) {
        const key = `${status}|${message ?? ''}`;
        if (key === this.lastStatus)
            return;
        this.lastStatus = key;
        this.updateStatus(status, message ?? null);
    }
    rebuildDefinitions() {
        this.setActionDefinitions(getActions(this));
        this.setFeedbackDefinitions(getFeedbacks(this));
        this.setPresetDefinitions(getPresets(this));
        this.setVariableDefinitions(variableDefinitions(this.layers));
    }
    pushVariables() {
        this.setVariableValues(variableValues(this.state, this.layers, this.lastLayerCount));
        this.lastLayerCount = this.layers.length;
    }
    checkAllFeedbacks() {
        this.checkFeedbacks('shot_live', 'shot_preview', 'auto_live', 'monitor_muted', 'broadcasting', 'recording', 'ndi_output', 'transition_selected', 'wirecast_ready');
    }
}
runEntrypoint(WirecastInstance, []);
//# sourceMappingURL=main.js.map