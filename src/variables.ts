import type { CompanionVariableDefinition, CompanionVariableValues } from '@companion-module/base'
import type { BridgeState, LayerState, MeterLevels } from './types.js'

export function variableDefinitions(layers: LayerState[]): CompanionVariableDefinition[] {
	const defs: CompanionVariableDefinition[] = [
		{ variableId: 'connected', name: 'Bridge reachable and Wirecast running (yes/no)' },
		{ variableId: 'document', name: 'Wirecast document name' },
		{ variableId: 'auto_live', name: 'Auto Live on (yes/no)' },
		{ variableId: 'monitor_muted', name: 'Monitor audio muted to speaker (yes/no)' },
		{ variableId: 'transition', name: 'Selected transition (Cut, Smooth, ...)' },
		{ variableId: 'transition_speed', name: 'Transition speed' },
		{ variableId: 'broadcasting', name: 'Streaming (yes/no, assumed from last command)' },
		{ variableId: 'recording', name: 'Recording (yes/no, assumed from last command)' },
		{ variableId: 'ndi_output', name: 'NDI output on (yes/no/unknown)' },
		{ variableId: 'meter_program', name: 'Program audio level in dB, louder channel (-inf silence, muted, - when unavailable)' },
		{ variableId: 'meter_program_l', name: 'Program audio level in dB, left' },
		{ variableId: 'meter_program_r', name: 'Program audio level in dB, right' },
		{ variableId: 'meter_device', name: 'Output device the audio meter listens to' },
	]
	layers.forEach((_l, i) => {
		const n = i + 1
		defs.push(
			{ variableId: `layer${n}_name`, name: `Layer ${n} name` },
			{ variableId: `layer${n}_live`, name: `Layer ${n} live shot` },
			{ variableId: `layer${n}_preview`, name: `Layer ${n} preview shot` },
		)
	})
	return defs
}

const yn = (b: boolean) => (b ? 'yes' : 'no')

export function variableValues(state: BridgeState | null, layers: LayerState[], previousCount: number): CompanionVariableValues {
	const v: CompanionVariableValues = {
		connected: yn(!!state?.running),
		document: state?.document?.name ?? '',
		auto_live: yn(!!state?.document?.autoLive),
		monitor_muted: yn(!!state?.document?.monitorMuted),
		transition: state?.switcher?.transitions.find((t) => t.selected)?.name ?? '',
		transition_speed: state?.switcher?.speed || state?.document?.transitionSpeed || '',
		broadcasting: yn(!!state?.assumed.broadcasting),
		recording: yn(!!state?.assumed.recording),
		ndi_output: state?.ndi?.on == null ? 'unknown' : yn(state.ndi.on),
	}
	const count = Math.max(layers.length, previousCount)
	for (let i = 0; i < count; i++) {
		const l = layers[i]
		v[`layer${i + 1}_name`] = l?.name ?? ''
		v[`layer${i + 1}_live`] = l?.live?.name ?? ''
		v[`layer${i + 1}_preview`] = l?.preview?.name ?? ''
	}
	return v
}

const dbText = (v: number | null | undefined) => (v == null ? '-inf' : String(Math.round(v)))

export function meterVariableValues(meter: MeterLevels | null, monitorMuted: boolean): CompanionVariableValues {
	if (!meter) return { meter_program: '-', meter_program_l: '-', meter_program_r: '-', meter_device: '' }
	if (monitorMuted) return { meter_program: 'muted', meter_program_l: 'muted', meter_program_r: 'muted', meter_device: meter.device }
	const [l, r] = meter.peak
	const louder = l == null ? r : r == null ? l : Math.max(l, r)
	return { meter_program: dbText(louder), meter_program_l: dbText(l), meter_program_r: dbText(r), meter_device: meter.device }
}
