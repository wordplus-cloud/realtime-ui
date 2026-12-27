export const WEAK = {
    everyMs: 2000,
    looks: 3,
    looksMs: 20000,
    dropped: 0.25,
    shownFps: 20,
    fewFps: 8,
    played: 0.8,
    settleMs: 4000,
    sentMs: 1500,
    hurries: 1.5,
    stoodMs: 3500,
    blankMs: 5000,
    stoodOfMs: 10000,
    loaded: 0.8,
    apartMs: 1500,
    landMs: 5000,
    holdMs: 60000,
    holdMaxMs: 10 * 60000,
    keptMs: 2 * 60000,
};
export class DeviceWatch {
    constructor(of = '') {
        this.of = of;
        this.floor = 0;
        this.blank = false;
        this.sign = '';
        this.was = null;
        this.bad = [];
        this.badAt = -Infinity;
        this.seen = '';
        this.last = null;
        this.late = [];
        this.sent = null;
        this.again = false;
        this.landed = -Infinity;
        this.until = 0;
        this.hold = WEAK.holdMs;
        this.lifted = null;
    }
    look(l) {
        if (this.floor > 0 && l.now >= this.until) {
            this.floor--;
            this.until = l.now + this.hold;
            this.lifted = l.now;
        }
        if (!l.playing || l.now - l.sizedAt < WEAK.settleMs) {
            this.forget();
            return null;
        }
        const never = l.total === 0;
        const stood = this.stood(l) >= (never ? WEAK.blankMs : WEAK.stoodMs), drops = this.drops(l);
        this.blank = stood && never;
        if (!stood && !drops || l.size >= l.smallest)
            return null;
        this.sign = stood ? 'stood ' + (this.late.reduce((sum, s) => sum + s.ms, 0) / 1000).toFixed(1) + ' s with ' + l.ahead.toFixed(1) + ' s loaded' : this.seen;
        this.forget();
        this.hold = this.lifted !== null && l.now - this.lifted < WEAK.keptMs ? Math.min(this.hold * 2, WEAK.holdMaxMs) : WEAK.holdMs;
        this.lifted = null;
        this.until = l.now + this.hold;
        this.floor = l.size + 1;
        return this.floor;
    }
    struggles(now) {
        return now - this.badAt < WEAK.looksMs;
    }
    forget() {
        this.was = this.last = null;
        this.bad = [];
        this.late = [];
    }
    stood(l) {
        const last = this.last;
        this.last = { at: l.now, time: l.time, ahead: l.ahead };
        if (l.seeking && this.sent === null) {
            this.sent = l.now;
            this.again = l.now - this.landed < WEAK.stoodOfMs;
        }
        else if (!l.seeking && this.sent !== null) {
            this.sent = null;
            this.landed = l.now;
        }
        const lands = this.sent !== null && !this.again && l.now - this.sent < WEAK.landMs && l.total > 0;
        const ms = last ? l.now - last.at : 0;
        if (last && !lands && ms <= WEAK.apartMs && Math.min(last.ahead, l.ahead) >= WEAK.loaded) {
            const late = ms * Math.min(1, l.rate) - Math.max(0, l.time - last.time) * 1000;
            if (late > -ms)
                this.late.push({ at: l.now, ms: late });
        }
        this.late = this.late.filter((s) => l.now - s.at < WEAK.stoodOfMs);
        return this.late.reduce((sum, s) => sum + s.ms, 0);
    }
    drops(l) {
        if (l.now - l.sentAt < WEAK.sentMs || l.rate > WEAK.hurries) {
            this.was = null;
            return false;
        }
        const was = this.was;
        if (was && l.now - was.at < WEAK.everyMs && l.total >= was.total)
            return false;
        this.was = { at: l.now, time: l.time, total: l.total, dropped: l.dropped };
        if (!was)
            return false;
        if (l.total < was.total || l.dropped < was.dropped) {
            this.bad = [];
            return false;
        }
        const seconds = (l.now - was.at) / 1000;
        const total = l.total - was.total, dropped = l.dropped - was.dropped;
        if (total / seconds >= WEAK.fewFps && dropped / total >= WEAK.dropped && (total - dropped) / seconds < WEAK.shownFps) {
            this.bad.push(l.now);
            this.badAt = l.now;
            this.seen = Math.round(dropped / seconds) + ' of ' + Math.round(total / seconds) + ' a second dropped';
        }
        else if (l.time - was.time >= WEAK.played * seconds * Math.min(1, l.rate)) {
            this.bad = [];
            this.badAt = -Infinity;
        }
        this.bad = this.bad.filter((at) => l.now - at < WEAK.looksMs);
        return this.bad.length >= WEAK.looks;
    }
}
