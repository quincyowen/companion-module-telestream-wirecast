export function getConfigFields() {
    return [
        {
            type: 'static-text',
            id: 'info',
            width: 12,
            label: 'Wirecast Bridge',
            value: 'Wirecast has no network API, so this module talks to the small Wirecast Bridge app running on the Mac where Wirecast is installed. ' +
                'If Companion runs on that same Mac, leave the address at 127.0.0.1.',
        },
        { type: 'textinput', id: 'host', label: 'Bridge address', width: 8, default: '127.0.0.1' },
        { type: 'number', id: 'port', label: 'Bridge port', width: 4, min: 1, max: 65535, default: 7390 },
        {
            type: 'textinput',
            id: 'token',
            label: 'Token (only if the bridge was started with TOKEN=...)',
            width: 8,
            default: '',
        },
        { type: 'number', id: 'pollMs', label: 'Wait between refreshes (ms)', width: 4, min: 200, max: 5000, default: 250 },
        {
            type: 'checkbox',
            id: 'meters',
            label: 'Audio meters (reads levels from the bridge about 10 times a second)',
            width: 8,
            default: true,
        },
    ];
}
//# sourceMappingURL=config.js.map