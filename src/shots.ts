import type {
	CompanionInputFieldDropdown,
	CompanionInputFieldTextInput,
	CompanionOptionValues,
	DropdownChoice,
} from '@companion-module/base'
import type { LayerState, ShotRef } from './types.js'

export const NO_SHOT = '__none__'

export function layerChoices(layers: LayerState[]): DropdownChoice[] {
	if (layers.length === 0) return [{ id: -1, label: '(not connected to Wirecast yet)' }]
	return layers.map((l) => ({ id: l.id, label: l.name }))
}

export function shotChoices(layers: LayerState[]): DropdownChoice[] {
	const out: DropdownChoice[] = []
	for (const l of layers) {
		for (const s of l.shots ?? []) out.push({ id: `${l.id}:${s.id}`, label: `${l.name}: ${s.name}` })
	}
	if (out.length === 0) out.push({ id: NO_SHOT, label: '(no shots found yet; connect to Wirecast)' })
	return out
}

/** The option fields shared by every "pick a shot" action and feedback. */
export function shotOptionFields(layers: LayerState[]): (CompanionInputFieldDropdown | CompanionInputFieldTextInput)[] {
	const shotDropdown: CompanionInputFieldDropdown = {
		type: 'dropdown',
		id: 'shot',
		label: 'Shot',
		choices: shotChoices(layers),
		default: shotChoices(layers)[0].id,
		isVisibleExpression: '$(options:mode) == "pick"',
	}
	return [
		{
			type: 'dropdown',
			id: 'mode',
			label: 'Choose shot',
			choices: [
				{ id: 'pick', label: 'From list' },
				{ id: 'name', label: 'By layer and name (survives renaming the list)' },
			],
			default: 'pick',
		},
		shotDropdown,
		{
			type: 'dropdown',
			id: 'layer',
			label: 'Layer',
			choices: layerChoices(layers),
			default: layerChoices(layers)[0].id,
			isVisibleExpression: '$(options:mode) == "name"',
		},
		{
			type: 'textinput',
			id: 'name',
			label: 'Shot name',
			default: '',
			useVariables: true,
			isVisibleExpression: '$(options:mode) == "name"',
		},
	]
}

export interface ShotTarget {
	layerId: number
	shotId?: number
	shotName?: string
}

export async function resolveShot(
	options: CompanionOptionValues,
	parse: (s: string) => Promise<string>,
): Promise<ShotTarget | null> {
	if (options.mode === 'name') {
		const name = (await parse(String(options.name ?? ''))).trim()
		const layerId = Number(options.layer)
		if (!name || !Number.isInteger(layerId) || layerId < 0) return null
		return { layerId, shotName: name }
	}
	const v = String(options.shot ?? '')
	if (v === NO_SHOT) return null
	const parts = v.split(':')
	if (parts.length !== 2 || parts[0].trim() === '' || parts[1].trim() === '') return null
	const l = Number(parts[0].trim())
	const s = Number(parts[1].trim())
	if (!Number.isInteger(l) || !Number.isInteger(s)) return null
	return { layerId: l, shotId: s }
}

/** Synchronous version for feedbacks (names resolved with an already-parsed string). */
export function targetMatches(layer: LayerState | undefined, ref: ShotRef | null | undefined, t: ShotTarget): boolean {
	if (!layer || !ref) return false
	return t.shotId != null ? ref.id === t.shotId : ref.name === t.shotName
}
