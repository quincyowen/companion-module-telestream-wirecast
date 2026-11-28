import { combineRgb } from '@companion-module/base';
import { resolveShot, shotOptionFields, targetMatches } from './shots.js';
import { transitionChoices } from './actions.js';
import { meterFeedback } from './meter.js';
const RED = combineRgb(200, 0, 0);
const GREEN = combineRgb(0, 140, 0);
const WHITE = combineRgb(255, 255, 255);
export function getFeedbacks(self) {
    const shotFields = shotOptionFields(self.layers);
    const shotFeedback = (which, bg) => ({
        type: 'boolean',
        name: which === 'live' ? 'Shot is live' : 'Shot is in preview',
        defaultStyle: { bgcolor: bg, color: WHITE },
        options: shotFields,
        callback: async (fb, context) => {
            const t = await resolveShot(fb.options, (s) => context.parseVariablesInString(s));
            if (!t)
                return false;
            const layer = self.layers.find((l) => l.id === t.layerId);
            return targetMatches(layer, layer?.[which], t);
        },
    });
    return {
        shot_live: shotFeedback('live', RED),
        shot_preview: shotFeedback('preview', GREEN),
        auto_live: {
            type: 'boolean',
            name: 'Auto Live is on',
            defaultStyle: { bgcolor: RED, color: WHITE },
            options: [],
            callback: () => !!self.state?.document?.autoLive,
        },
        monitor_muted: {
            type: 'boolean',
            name: 'Monitor audio is muted to speaker',
            defaultStyle: { bgcolor: RED, color: WHITE },
            options: [],
            callback: () => !!self.state?.document?.monitorMuted,
        },
        broadcasting: {
            type: 'boolean',
            name: 'Streaming (assumed from last start/stop sent)',
            description: 'Wirecast does not report streaming state to scripts, so this follows the last command the bridge sent.',
            defaultStyle: { bgcolor: RED, color: WHITE },
            options: [],
            callback: () => !!self.state?.assumed.broadcasting,
        },
        recording: {
            type: 'boolean',
            name: 'Recording (assumed from last start/stop sent)',
            description: 'Wirecast does not report recording state to scripts, so this follows the last command the bridge sent.',
            defaultStyle: { bgcolor: RED, color: WHITE },
            options: [],
            callback: () => !!self.state?.assumed.recording,
        },
        ndi_output: {
            type: 'boolean',
            name: 'NDI output state',
            description: "Read from Wirecast's NDI™ Output menu, so it also follows changes made inside Wirecast. Unknown means the bridge could not read the menu.",
            defaultStyle: { bgcolor: GREEN, color: WHITE },
            options: [
                {
                    type: 'dropdown',
                    id: 'state',
                    label: 'When NDI output is',
                    choices: [
                        { id: 'on', label: 'On' },
                        { id: 'off', label: 'Off' },
                        { id: 'unknown', label: 'Unknown' },
                    ],
                    default: 'on',
                },
            ],
            callback: (fb) => {
                const on = self.state?.ndi?.on ?? null;
                const want = fb.options.state ?? 'on';
                return want === 'unknown' ? on === null : on === (want === 'on');
            },
        },
        transition_selected: {
            type: 'boolean',
            name: 'Transition is selected',
            description: "True when this transition is checked in Wirecast's Switch menu.",
            defaultStyle: { bgcolor: GREEN, color: WHITE },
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
            callback: (fb) => !!self.state?.switcher?.transitions.some((t) => t.selected && t.name === fb.options.name),
        },
        program_meter: meterFeedback(self),
        wirecast_ready: {
            type: 'boolean',
            name: 'Bridge connected and Wirecast running',
            defaultStyle: { bgcolor: GREEN, color: WHITE },
            options: [],
            callback: () => !!self.state?.running,
        },
    };
}
//# sourceMappingURL=feedbacks.js.map