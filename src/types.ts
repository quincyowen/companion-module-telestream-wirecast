export interface ShotRef {
	id: number
	name: string
}
export interface ShotInfo extends ShotRef {
	playlist: boolean
}
export interface LayerState {
	id: number
	name: string
	live: ShotRef | null
	preview: ShotRef | null
	shots?: ShotInfo[]
}
export interface DocState {
	name: string
	id: number
	autoLive: boolean
	monitorMuted: boolean
	transitionSpeed: string
	transitionPopup: number | null
}
export interface BridgeState {
	ok: boolean
	running: boolean
	assumed: { broadcasting: boolean; recording: boolean }
	document?: DocState
	documents?: string[]
	layers?: LayerState[]
	/** Read from Wirecast's Output > NDI™ Output menu. on is null when the menu could not be read. */
	ndi?: { on: boolean | null; label: string; error?: string }
	/** Read from Wirecast's Switch menu: transition slots (checked = selected) and the checked speed. */
	switcher?: { transitions: { name: string; selected: boolean }[]; speed: string; error?: string }
}
export type Toggle = 'start' | 'stop' | 'toggle'
/** GET /meters from the bridge. Levels are dBFS per channel [left, right]; null = silence. */
export interface MeterReply {
	ok: boolean
	available: boolean
	status: string
	error?: string
	device?: string
	peak?: (number | null)[]
	rms?: (number | null)[]
}
/** What the module keeps for drawing: current peak and a short peak hold per channel. */
export interface MeterLevels {
	device: string
	peak: (number | null)[]
	rms: (number | null)[]
	hold: (number | null)[]
}
