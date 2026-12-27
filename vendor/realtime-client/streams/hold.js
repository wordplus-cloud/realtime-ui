export const VIEWER_HOLDS_MS = Object.freeze([1000, 2000, 3000]);
export const TROUBLE_WINDOW_MS = 30000;
export const TROUBLE_FREEZES = 2;
export const TROUBLE_FROZEN_MS = 1000;
export const SETTLE_MS = 15000;
export const CLEAN_MS = 5 * 60000;
export const CLEAN_MAX_MS = 40 * 60000;
const LOOK_GAP_MS = 5000;
export const VIEWER_TIMING = Object.freeze({
    windowMs: TROUBLE_WINDOW_MS,
    freezes: TROUBLE_FREEZES,
    frozenMs: TROUBLE_FROZEN_MS,
    settleMs: SETTLE_MS,
    cleanMs: CLEAN_MS,
    cleanMaxMs: CLEAN_MAX_MS,
});
export class ViewerHold {
    constructor(holds = VIEWER_HOLDS_MS, timing = VIEWER_TIMING) {
        this.holds = holds;
        this.timing = timing;
        this.level = 0;
        this.window = [];
        this.lastAt = null;
        this.lastWatching = false;
        this.clean = 0;
        this.changedAt = -Infinity;
        this.downAt = -Infinity;
        this.cleanNeeded = timing.cleanMs;
    }
    get ms() {
        return this.holds[Math.min(this.level, this.holds.length - 1)] ?? VIEWER_HOLDS_MS[0];
    }
    look(l) {
        const before = this.lastAt;
        const watchedSince = this.lastWatching && before !== null && l.at - before <= LOOK_GAP_MS;
        this.lastAt = l.at;
        this.lastWatching = l.watching;
        const t = this.timing;
        if (!l.watching || l.at - this.changedAt < t.settleMs)
            return null;
        if (watchedSince)
            this.clean += l.at - before;
        this.window.push({ at: l.at, freezes: l.freezes, frozenMs: l.frozenMs, lost: l.lost, nacks: l.nacks, jitterMs: l.jitterMs ?? 0 });
        this.window = this.window.filter((s) => l.at - s.at < t.windowMs);
        const sum = this.window.reduce((a, s) => ({ freezes: a.freezes + s.freezes, frozenMs: a.frozenMs + s.frozenMs, lost: a.lost + s.lost, nacks: a.nacks + s.nacks }), { freezes: 0, frozenMs: 0, lost: 0, nacks: 0 });
        const jitterMs = Math.max(0, ...this.window.map((s) => s.jitterMs));
        const network = sum.lost + sum.nacks > 0 || (t.jitterMs !== undefined && jitterMs >= t.jitterMs);
        const trouble = (sum.freezes >= t.freezes || sum.frozenMs >= t.frozenMs) && network;
        if (trouble) {
            this.clean = 0;
            if (this.level >= this.holds.length - 1)
                return null;
            if (l.at - this.downAt < t.cleanMs)
                this.cleanNeeded = Math.min(this.cleanNeeded * 2, t.cleanMaxMs);
            return this.move(1, l.at, t.jitterMs !== undefined ? { ...sum, jitterMs } : { ...sum });
        }
        if (this.level > 0 && this.clean >= this.cleanNeeded) {
            const cleanMs = this.clean;
            this.downAt = l.at;
            return this.move(-1, l.at, { cleanMs });
        }
        return null;
    }
    move(by, at, why) {
        const from = this.ms;
        this.level += by;
        this.changedAt = at;
        this.window = [];
        this.clean = 0;
        return { from, to: this.ms, up: by > 0, ...why };
    }
}
