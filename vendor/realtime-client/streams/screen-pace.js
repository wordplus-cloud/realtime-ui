export const SCREEN_ROOM_FPS = 120;
export const SCREEN_MOST_FPS = 66;
export const SCREEN_LEAST_FPS = 30;
export const SCREEN_STILL_FPS = 15;
const CATCH_UP_MS = 30000;
const CAUGHT_LOOKS = 2;
export const MOVED_FPS = SCREEN_STILL_FPS + 3;
const SHORT = 0.85;
const SHORT_LOOKS = 2;
const SPARE_FPS = 33;
const SETTLE_MS = 5000;
const FAST_FPS = 50;
const SPENT = 0.85;
const CALM_LOOKS = 3;
const CROWDED_FPS = 70;
const ROOMY_FPS = 50;
const HOLD_MS = 10000;
const HOLD_MOST_MS = 5 * 60000;
const KEPT_MS = 60000;
export function paceLook(report) {
    let captured = null;
    let cpu = false;
    const encoded = {};
    let largest;
    let width = 0;
    report.forEach((stat) => {
        if (stat.type === 'media-source' && typeof stat.frames === 'number')
            captured = stat.frames;
        if (stat.type !== 'outbound-rtp' || stat.active === false || typeof stat.framesEncoded !== 'number')
            return;
        encoded[stat.rid ?? ''] = stat.framesEncoded;
        if (stat.qualityLimitationReason === 'cpu')
            cpu = true;
        if (!(stat.frameWidth > width))
            return;
        width = stat.frameWidth;
        largest = stat.targetBitrate > 0 && typeof stat.bytesSent === 'number' ? { rid: stat.rid ?? '', bytes: stat.bytesSent, target: stat.targetBitrate } : undefined;
    });
    return captured === null ? null : { captured, encoded, cpu, ...(largest ? { largest } : {}) };
}
export class ScreenPace {
    constructor() {
        this.limit = SCREEN_ROOM_FPS;
        this.least = SCREEN_LEAST_FPS;
        this.until = 0;
        this.caught = 0;
        this.fresh = false;
        this.since = null;
        this.was = null;
        this.short = 0;
        this.soft = 0;
        this.crowded = 0;
        this.calm = 0;
        this.hold = HOLD_MS;
        this.fell = null;
        this.rose = null;
    }
    look(now, look) {
        if (Object.keys(look.encoded).length === 0) {
            this.since = this.was = null;
            this.least = SCREEN_STILL_FPS;
            return this.limit;
        }
        if (this.since === null) {
            this.since = now;
            this.catchUp(now);
        }
        const was = this.was;
        this.was = { at: now, look };
        if (!was || now <= was.at)
            return this.limit;
        const seconds = (now - was.at) / 1000;
        const captured = (look.captured - was.look.captured) / seconds;
        const sent = Object.keys(look.encoded).filter((rid) => rid in was.look.encoded).map((rid) => (look.encoded[rid] - was.look.encoded[rid]) / seconds);
        if (captured < 0 || sent.length === 0)
            return this.limit;
        this.owing(now, captured, Math.min(...sent) < captured * SHORT, look.cpu);
        if (now - this.since < SETTLE_MS)
            return this.limit;
        if (this.limit === SCREEN_LEAST_FPS) {
            this.calm = look.cpu ? 0 : this.calm + 1;
            if (this.calm >= CALM_LOOKS && now - this.fell >= this.hold) {
                this.rose = now;
                this.to(SCREEN_ROOM_FPS);
            }
            return this.limit;
        }
        this.short = look.cpu || (captured > SPARE_FPS && Math.min(...sent) < captured * SHORT) ? this.short + 1 : 0;
        const a = was.look.largest, b = look.largest;
        const spent = a && b && a.rid === b.rid ? (b.bytes - a.bytes) * 8 / seconds / b.target : 0;
        this.soft = captured > FAST_FPS && spent >= SPENT ? this.soft + 1 : 0;
        this.crowded = captured > CROWDED_FPS ? this.crowded + 1 : 0;
        this.calm = captured < ROOMY_FPS ? this.calm + 1 : 0;
        if (this.short >= SHORT_LOOKS || this.soft >= SHORT_LOOKS) {
            this.hold = this.rose !== null && now - this.rose < KEPT_MS ? Math.min(this.hold * 2, HOLD_MOST_MS) : HOLD_MS;
            this.fell = now;
            this.to(SCREEN_LEAST_FPS);
        }
        else if (this.limit === SCREEN_ROOM_FPS && this.crowded >= SHORT_LOOKS)
            this.to(SCREEN_MOST_FPS);
        else if (this.limit === SCREEN_MOST_FPS && this.calm >= CALM_LOOKS)
            this.to(SCREEN_ROOM_FPS);
        return this.limit;
    }
    catchUp(now) {
        this.least = SCREEN_LEAST_FPS;
        this.until = now + CATCH_UP_MS;
        this.caught = 0;
    }
    owing(now, captured, owes, cpu) {
        if (this.least === SCREEN_LEAST_FPS) {
            this.caught = owes ? 0 : this.caught + 1;
            if (!cpu && now < this.until && this.caught < CAUGHT_LOOKS)
                return;
            this.least = SCREEN_STILL_FPS;
            this.fresh = true;
        }
        else if (this.fresh)
            this.fresh = false;
        else if (owes && !cpu && captured > MOVED_FPS)
            this.catchUp(now);
    }
    to(limit) {
        this.limit = limit;
        this.short = this.soft = this.crowded = this.calm = 0;
    }
}
