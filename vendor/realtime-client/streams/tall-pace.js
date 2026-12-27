export const TALL_LOOK_MS = 2000;
export const TALL_SETTLE_MS = 8000;
const SHORT_LOOKS = 3;
const SHORT = 0.6;
const ENOUGH_FPS = 30;
const LEAST_FPS = 10;
export function lowerLines(lines) {
    return lines > 1440 * 1.02 ? 1440 : lines > 1080 * 1.02 ? 1080 : null;
}
export class TallPace {
    constructor() {
        this.since = null;
        this.was = null;
        this.short = 0;
    }
    look(now, look) {
        const rid = look?.largest?.rid;
        const sent = rid === undefined ? undefined : look.encoded[rid];
        if (!look || rid === undefined || sent === undefined) {
            this.restart();
            return false;
        }
        this.since ?? (this.since = now);
        const was = this.was;
        this.was = { at: now, rid, captured: look.captured, sent };
        if (!was || was.rid !== rid || sent < was.sent || look.captured < was.captured || now <= was.at)
            return false;
        if (now - this.since < TALL_SETTLE_MS)
            return false;
        const seconds = (now - was.at) / 1000;
        const captured = Math.min(ENOUGH_FPS, (look.captured - was.captured) / seconds);
        this.short = captured >= LEAST_FPS && (sent - was.sent) / seconds < captured * SHORT ? this.short + 1 : 0;
        if (this.short < SHORT_LOOKS)
            return false;
        this.restart();
        return true;
    }
    restart() {
        this.since = this.was = null;
        this.short = 0;
    }
}
