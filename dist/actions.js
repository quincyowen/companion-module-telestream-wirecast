import { layerChoices, resolveShot, shotOptionFields } from './shots.js';
const onOffToggle = [
    { id: 'on', label: 'On' },
    { id: 'off', label: 'Off' },
    { id: 'toggle', label: 'Toggle' },
];
const startStopToggle = [
    { id: 'start', label: 'Start' },
    { id: 'stop', label: 'Stop' },
    { id: 'toggle', label: 'Toggle' },
];
const toBool = (v) => (v === 'toggle' ? 'toggle' : v === 'on');
export function transitionChoices(self) {
    const names = self.transitionNames.length ? self.transitionNames : ['Cut', 'Smooth'];
    return names.map((n) => ({ id: n, label: n }));
}
export function getActions(self) {
    const layers = self.layers;
    const shotFields = shotOptionFields(layers);
    return {
        take_live: {
            name: 'Take shot live',
            description: 'Puts the shot in preview and takes it live (Go) on its layer.',
            options: shotFields,
            callback: async (event, context) => {
                const t = await resolveShot(event.options, (s) => context.parseVariablesInString(s));
                if (!t)
                    return self.log('warn', 'Take shot live: no shot selected');
                await self.send({ cmd: 'take', ...t, live: true });
            },
        },
        preview_shot: {
            name: 'Set shot to preview',
            description: 'Loads the shot into preview. If Auto Live is on in Wirecast, it will go live right away.',
            options: shotFields,
            callback: async (event, context) => {
                const t = await resolveShot(event.options, (s) => context.parseVariablesInString(s));
                if (!t)
                    return self.log('warn', 'Set shot to preview: no shot selected');
                await self.send({ cmd: 'take', ...t, live: false });
            },
        },
        go: {
            name: 'Go (take preview live)',
            options: [
                {
                    type: 'dropdown',
                    id: 'target',
                    label: 'Go for',
                    choices: [{ id: 'doc', label: 'Whole document' }, ...layerChoices(layers)],
                    default: 'doc',
                },
            ],
            callback: async (event) => {
                if (event.options.target === 'doc')
                    await self.send({ cmd: 'go' });
                else
                    await self.send({ cmd: 'go', layerId: Number(event.options.target) });
            },
        },
        auto_live: {
            name: 'Auto Live',
            options: [{ type: 'dropdown', id: 'value', label: 'Set', choices: onOffToggle, default: 'toggle' }],
            callback: async (event) => self.send({ cmd: 'autoLive', value: toBool(event.options.value) }),
        },
        monitor_mute: {
            name: 'Mute monitor audio to speaker',
            description: "Wirecast's 'audio muted to speaker' setting (what you hear locally, not the stream).",
            options: [{ type: 'dropdown', id: 'value', label: 'Set', choices: onOffToggle, default: 'toggle' }],
            callback: async (event) => self.send({ cmd: 'monitorMute', value: toBool(event.options.value) }),
        },
        transition: {
            name: 'Select transition (Cut, Smooth, ...)',
            description: "Picks the transition Go uses, from Wirecast's Switch menu. The list shows your Wirecast's transitions; you can also type a name.",
            options: [
                {
                    type: 'dropdown',
                    id: 'name',
                    label: 'Transition',
                    choices: transitionChoices(self),
                    default: transitionChoices(self)[0].id,
                    allowCustom: true,
                },
            ],
            callback: async (event) => {
                const name = String(event.options.name ?? '').trim();
                if (!name)
                    return self.log('warn', 'Select transition: no transition chosen');
                await self.send({ cmd: 'transition', name });
            },
        },
        transition_toggle: {
            name: 'Toggle between two transitions',
            description: 'Switches to the second transition if the first is selected, otherwise to the first (e.g. Cut and Smooth).',
            options: [
                { type: 'dropdown', id: 'a', label: 'First', choices: transitionChoices(self), default: 'Cut', allowCustom: true },
                { type: 'dropdown', id: 'b', label: 'Second', choices: transitionChoices(self), default: 'Smooth', allowCustom: true },
            ],
            callback: async (event) => {
                const a = String(event.options.a ?? '').trim();
                const b = String(event.options.b ?? '').trim();
                if (!a || !b)
                    return self.log('warn', 'Toggle transitions: choose both transitions');
                const current = self.state?.switcher?.transitions.find((t) => t.selected)?.name;
                await self.send({ cmd: 'transition', name: current === a ? b : a });
            },
        },
        transition_speed: {
            name: 'Set transition speed',
            options: [
                {
                    type: 'dropdown',
                    id: 'value',
                    label: 'Speed',
                    choices: [
                        { id: 'slowest', label: 'Slowest' },
                        { id: 'slow', label: 'Slow' },
                        { id: 'normal', label: 'Normal' },
                        { id: 'fast', label: 'Faster' },
                        { id: 'fastest', label: 'Fastest' },
                    ],
                    default: 'normal',
                },
            ],
            callback: async (event) => self.send({ cmd: 'transitionSpeed', value: event.options.value }),
        },
        transition_popup: {
            name: 'Select transition pop-up 1 or 2 (legacy)',
            description: "Uses Wirecast's 'active transition popup' scripting property, which Wirecast 16.5.3 does not respond to. Use 'Select transition' instead.",
            options: [
                {
                    type: 'dropdown',
                    id: 'value',
                    label: 'Transition',
                    choices: [
                        { id: 1, label: 'Transition 1' },
                        { id: 2, label: 'Transition 2' },
                    ],
                    default: 1,
                },
            ],
            callback: async (event) => self.send({ cmd: 'transitionPopup', value: Number(event.options.value) }),
        },
        broadcast: {
            name: 'Streaming: start / stop',
            description: 'Starts or stops all streaming outputs in the document. Toggle follows the last command sent by the bridge.',
            options: [{ type: 'dropdown', id: 'value', label: 'Action', choices: startStopToggle, default: 'toggle' }],
            callback: async (event) => self.send({ cmd: 'broadcast', value: event.options.value }),
        },
        record: {
            name: 'Recording: start / stop',
            options: [{ type: 'dropdown', id: 'value', label: 'Action', choices: startStopToggle, default: 'toggle' }],
            callback: async (event) => self.send({ cmd: 'record', value: event.options.value }),
        },
        ndi_output: {
            name: 'NDI output: start / stop',
            description: "Clicks Output > NDI™ Output > Start/Stop in Wirecast. Needs Accessibility permission for the bridge on the Wirecast Mac.",
            options: [{ type: 'dropdown', id: 'value', label: 'Action', choices: startStopToggle, default: 'toggle' }],
            callback: async (event) => self.send({ cmd: 'ndi', value: event.options.value }),
        },
        snapshot: {
            name: 'Save snapshot',
            description: 'Saves a still frame of the output on the Wirecast Mac.',
            options: [
                {
                    type: 'textinput',
                    id: 'path',
                    label: 'File path on the Wirecast Mac (e.g. /Users/you/Pictures/snap.png)',
                    default: '',
                    useVariables: true,
                },
            ],
            callback: async (event, context) => {
                const path = (await context.parseVariablesInString(String(event.options.path ?? ''))).trim();
                if (!path)
                    return self.log('warn', 'Save snapshot: no file path given');
                await self.send({ cmd: 'snapshot', path });
            },
        },
        playlist: {
            name: 'Playlist: next / previous shot',
            description: 'Steps the playlist that is live on the chosen layer.',
            options: [
                { type: 'dropdown', id: 'layer', label: 'Layer', choices: layerChoices(layers), default: layerChoices(layers)[0].id },
                {
                    type: 'dropdown',
                    id: 'direction',
                    label: 'Direction',
                    choices: [
                        { id: 'next', label: 'Next' },
                        { id: 'prev', label: 'Previous' },
                    ],
                    default: 'next',
                },
            ],
            callback: async (event) => self.send({ cmd: 'playlist', layerId: Number(event.options.layer), direction: event.options.direction }),
        },
    };
}
//# sourceMappingURL=actions.js.map