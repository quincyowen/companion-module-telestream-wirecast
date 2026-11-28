import { combineRgb } from '@companion-module/base';
const MAX_SHOTS_PER_LAYER = 32;
const WHITE = combineRgb(255, 255, 255);
const BLACK = combineRgb(0, 0, 0);
const RED = combineRgb(200, 0, 0);
const GREEN = combineRgb(0, 140, 0);
const AMBER = combineRgb(230, 150, 0);
const GREY = combineRgb(80, 80, 80);
export function getPresets(self) {
    const presets = {};
    const L = self.label;
    self.layers.forEach((layer, li) => {
        const category = `Shots: ${layer.name}`;
        for (const shot of (layer.shots ?? []).slice(0, MAX_SHOTS_PER_LAYER)) {
            const options = { mode: 'pick', shot: `${layer.id}:${shot.id}`, layer: layer.id, name: '' };
            presets[`shot_${layer.id}_${shot.id}`] = {
                type: 'button',
                category,
                name: `${layer.name}: ${shot.name}`,
                style: { text: shot.name, size: 'auto', color: WHITE, bgcolor: BLACK },
                // Pressing a shot loads preview (like a switcher's preview bus); Go takes it to program.
                steps: [{ down: [{ actionId: 'preview_shot', options }], up: [] }],
                // Later feedbacks win. After Go, Wirecast keeps the live shot in preview too, so red must come last.
                feedbacks: [
                    { feedbackId: 'shot_preview', options, style: { bgcolor: GREEN, color: WHITE } },
                    { feedbackId: 'shot_live', options, style: { bgcolor: RED, color: WHITE } },
                ],
            };
        }
        presets[`layer_status_${layer.id}`] = {
            type: 'button',
            category: 'Layer status',
            name: `${layer.name} live shot`,
            style: { text: `L${li + 1}\n$(${L}:layer${li + 1}_live)`, size: 'auto', color: WHITE, bgcolor: BLACK },
            steps: [{ down: [{ actionId: 'go', options: { target: layer.id } }], up: [] }],
            feedbacks: [],
        };
    });
    self.transitionNames.forEach((name, i) => {
        presets[`transition_${i + 1}`] = {
            type: 'button',
            category: 'Transitions',
            name: `Select ${name}`,
            style: { text: name.toUpperCase(), size: 'auto', color: WHITE, bgcolor: BLACK },
            steps: [{ down: [{ actionId: 'transition', options: { name } }], up: [] }],
            feedbacks: [{ feedbackId: 'transition_selected', options: { name }, style: { bgcolor: GREEN, color: WHITE } }],
        };
    });
    if (self.transitionNames.includes('Cut') && self.transitionNames.includes('Smooth')) {
        presets.transition_toggle = {
            type: 'button',
            category: 'Transitions',
            name: 'Toggle Cut / Smooth',
            style: { text: `$(${L}:transition)`, size: 'auto', color: WHITE, bgcolor: BLACK },
            steps: [{ down: [{ actionId: 'transition_toggle', options: { a: 'Cut', b: 'Smooth' } }], up: [] }],
            feedbacks: [{ feedbackId: 'transition_selected', options: { name: 'Smooth' }, style: { bgcolor: GREEN, color: WHITE } }],
        };
    }
    presets.transition_status = {
        type: 'button',
        category: 'Transitions',
        name: 'Current transition and speed',
        style: { text: `$(${L}:transition)\n$(${L}:transition_speed)`, size: 'auto', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [], up: [] }],
        feedbacks: [],
    };
    presets.go = {
        type: 'button',
        category: 'Transport',
        name: 'Go',
        style: { text: 'GO', size: '24', color: WHITE, bgcolor: combineRgb(160, 0, 0) },
        steps: [{ down: [{ actionId: 'go', options: { target: 'doc' } }], up: [] }],
        feedbacks: [],
    };
    presets.auto_live = {
        type: 'button',
        category: 'Transport',
        name: 'Auto Live toggle',
        style: { text: 'AUTO\nLIVE', size: '18', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [{ actionId: 'auto_live', options: { value: 'toggle' } }], up: [] }],
        feedbacks: [{ feedbackId: 'auto_live', options: {}, style: { bgcolor: RED, color: WHITE } }],
    };
    presets.broadcast = {
        type: 'button',
        category: 'Output',
        name: 'Streaming toggle',
        style: { text: 'STREAM', size: '18', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [{ actionId: 'broadcast', options: { value: 'toggle' } }], up: [] }],
        feedbacks: [{ feedbackId: 'broadcasting', options: {}, style: { bgcolor: RED, color: WHITE } }],
    };
    presets.record = {
        type: 'button',
        category: 'Output',
        name: 'Recording toggle',
        style: { text: 'REC', size: '24', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [{ actionId: 'record', options: { value: 'toggle' } }], up: [] }],
        feedbacks: [{ feedbackId: 'recording', options: {}, style: { bgcolor: RED, color: WHITE } }],
    };
    presets.ndi_output = {
        type: 'button',
        category: 'Output',
        name: 'NDI output toggle',
        style: { text: 'NDI\nOFF', size: '18', color: BLACK, bgcolor: AMBER },
        steps: [{ down: [{ actionId: 'ndi_output', options: { value: 'toggle' } }], up: [] }],
        feedbacks: [
            { feedbackId: 'ndi_output', options: { state: 'on' }, style: { text: 'NDI\nON', bgcolor: GREEN, color: WHITE } },
            { feedbackId: 'ndi_output', options: { state: 'unknown' }, style: { text: 'NDI\n?', bgcolor: GREY, color: WHITE } },
        ],
    };
    presets.program_meter = {
        type: 'button',
        category: 'Audio',
        name: 'Program meter',
        style: { text: `PGM\n$(${L}:meter_program)`, size: '14', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [], up: [] }],
        feedbacks: [{ feedbackId: 'program_meter', options: { placement: 'left', channel: 'stereo', peak: true } }],
    };
    presets.monitor_mute_meter = {
        type: 'button',
        category: 'Audio',
        name: 'Monitor mute toggle with program meter',
        style: { text: 'MON\nMUTE', size: '14', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [{ actionId: 'monitor_mute', options: { value: 'toggle' } }], up: [] }],
        feedbacks: [
            { feedbackId: 'monitor_muted', options: {}, style: { bgcolor: RED, color: WHITE } },
            { feedbackId: 'program_meter', options: { placement: 'left', channel: 'stereo', peak: true } },
        ],
    };
    presets.monitor_mute = {
        type: 'button',
        category: 'Output',
        name: 'Monitor mute toggle',
        style: { text: 'MON\nMUTE', size: '18', color: WHITE, bgcolor: BLACK },
        steps: [{ down: [{ actionId: 'monitor_mute', options: { value: 'toggle' } }], up: [] }],
        feedbacks: [{ feedbackId: 'monitor_muted', options: {}, style: { bgcolor: RED, color: WHITE } }],
    };
    return presets;
}
//# sourceMappingURL=presets.js.map