// Same look as the Mackie DL32R module: a bar on one button edge, -60..0 dB,
// green up to -18 dB, yellow up to -6 dB, red above, with an optional white peak mark.
export const METER_FLOOR = -60;
const TRACK = [45, 45, 50];
const MUTED_TRACK = [110, 75, 0];
const PEAK = [255, 255, 255];
const colorAt = (db) => (db > -6 ? [230, 40, 40] : db > -18 ? [240, 200, 30] : [30, 200, 80]);
const fraction = (db) => Math.min(1, Math.max(0, (db - METER_FLOOR) / -METER_FLOOR));
/** RGBA buffer the size of the button, transparent except for the meter bar(s). */
export function drawMeter({ width, height, placement, bars, muted }) {
    const px = new Uint8Array(width * height * 4);
    const vertical = placement === 'left' || placement === 'right';
    const margin = Math.max(2, Math.round(0.06 * Math.min(width, height)));
    const thick = Math.max(3, Math.round((bars.length > 1 ? 0.06 : 0.09) * Math.min(width, height)));
    const length = (vertical ? height : width) - 2 * margin;
    const set = (x, y, c) => {
        if (x < 0 || y < 0 || x >= width || y >= height)
            return;
        const i = 4 * (y * width + x);
        px[i] = c[0];
        px[i + 1] = c[1];
        px[i + 2] = c[2];
        px[i + 3] = 255;
    };
    // pos runs along the bar from the -60 dB end; across runs over the bar's thickness.
    const plot = (bar, pos, across, c) => {
        const off = bar * (thick + 1) + across;
        const edge = placement === 'left' || placement === 'top' ? margin + off : (vertical ? width : height) - margin - 1 - off;
        if (vertical)
            set(edge, height - margin - 1 - pos, c);
        else
            set(margin + pos, edge, c);
    };
    bars.forEach((b, bi) => {
        const lit = muted || b.db === undefined ? 0 : Math.round(fraction(b.db) * length);
        for (let pos = 0; pos < length; pos++) {
            const c = pos < lit ? colorAt(METER_FLOOR + (-METER_FLOOR * pos) / Math.max(1, length - 1)) : muted ? MUTED_TRACK : TRACK;
            for (let a = 0; a < thick; a++)
                plot(bi, pos, a, c);
        }
        if (!muted && b.peakDb !== undefined && b.peakDb > METER_FLOOR) {
            const pos = Math.min(length - 1, Math.round(fraction(b.peakDb) * (length - 1)));
            for (let a = 0; a < thick; a++)
                plot(bi, pos, a, PEAK);
        }
    });
    return px;
}
export function meterFeedback(self) {
    return {
        type: 'advanced',
        name: 'Program audio meter',
        description: "Level of the audio Wirecast plays to the Mac's default output, drawn on a button edge (green up to -18 dB, yellow up to -6 dB, red above). Shows an amber track while monitor audio is muted to the speaker.",
        options: [
            {
                type: 'dropdown',
                id: 'placement',
                label: 'Meter position on the button',
                choices: [
                    { id: 'left', label: 'Left edge (vertical)' },
                    { id: 'right', label: 'Right edge (vertical)' },
                    { id: 'top', label: 'Top edge (horizontal)' },
                    { id: 'bottom', label: 'Bottom edge (horizontal)' },
                ],
                default: 'left',
            },
            {
                type: 'dropdown',
                id: 'channel',
                label: 'Channel',
                choices: [
                    { id: 'stereo', label: 'Stereo (two bars)' },
                    { id: 'max', label: 'Louder of left and right' },
                    { id: 'left', label: 'Left' },
                    { id: 'right', label: 'Right' },
                ],
                default: 'stereo',
            },
            { type: 'checkbox', id: 'peak', label: 'Show peak hold mark', default: true },
        ],
        callback: (fb) => {
            const width = fb.image?.width ?? 72;
            const height = fb.image?.height ?? 72;
            const placement = (['left', 'right', 'top', 'bottom'].includes(String(fb.options.placement)) ? fb.options.placement : 'left');
            const m = self.meter;
            const muted = !!self.state?.document?.monitorMuted;
            const ch = (i) => ({ db: m?.peak[i] ?? undefined, peakDb: fb.options.peak === false ? undefined : m?.hold[i] ?? undefined });
            const louder = (a, b) => a == null ? b ?? undefined : b == null ? a : Math.max(a, b);
            let bars;
            switch (fb.options.channel) {
                case 'left':
                    bars = [ch(0)];
                    break;
                case 'right':
                    bars = [ch(1)];
                    break;
                case 'max':
                    bars = [{ db: louder(m?.peak[0], m?.peak[1]), peakDb: fb.options.peak === false ? undefined : louder(m?.hold[0], m?.hold[1]) }];
                    break;
                default:
                    bars = [ch(0), ch(1)];
            }
            if (!m)
                bars = bars.map(() => ({}));
            return {
                imageBuffer: drawMeter({ width, height, placement, bars, muted }),
                imageBufferEncoding: { pixelFormat: 'RGBA' },
                imageBufferPosition: { x: 0, y: 0, width, height },
            };
        },
    };
}
//# sourceMappingURL=meter.js.map