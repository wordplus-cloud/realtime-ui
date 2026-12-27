const FREEZE_FACTOR = 3;
const FREEZE_MIN_EXTRA_MS = 150;
export const SCREEN_GAP_MS = 600;
const AVERAGE_OF = 30;
const AVERAGE_FROM = 5;
export class FreezeWatch {
    constructor(now = () => performance.now(), least = 0) {
        this.now = now;
        this.least = least;
        this.el = null;
        this.handle = null;
        this.playing = () => true;
        this.last = null;
        this.lastPresented = null;
        this.gaps = [];
        this.interrupted = false;
        this.hiddenAt = null;
        this.r = { frames: 0, freezes: 0, freezeMs: 0, hiddenMs: 0 };
        this.all = { freezes: 0, freezeMs: 0 };
        this.interrupt = () => {
            this.interrupted = true;
        };
        this.visibility = () => {
            if (typeof document !== 'undefined')
                this.visibilityChanged(document.visibilityState === 'hidden');
        };
        this.tick = (now, meta) => {
            const v = this.el;
            if (!v)
                return;
            this.frame(now, typeof meta?.presentedFrames === 'number' ? meta.presentedFrames : undefined);
            this.handle = v.requestVideoFrameCallback(this.tick);
        };
    }
    totals() {
        return { freezes: this.all.freezes, freezeMs: Math.round(this.all.freezeMs) };
    }
    static supported(el) {
        return typeof el.requestVideoFrameCallback === 'function';
    }
    start(el, playing) {
        this.stop();
        const v = el;
        if (typeof v.requestVideoFrameCallback !== 'function')
            return;
        this.el = v;
        this.playing = playing;
        this.last = null;
        this.lastPresented = null;
        for (const e of ['pause', 'waiting', 'seeking', 'emptied'])
            v.addEventListener(e, this.interrupt);
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', this.visibility);
            this.visibility();
        }
        this.handle = v.requestVideoFrameCallback(this.tick);
    }
    stop() {
        const v = this.el;
        if (!v)
            return;
        if (this.handle !== null)
            v.cancelVideoFrameCallback?.(this.handle);
        for (const e of ['pause', 'waiting', 'seeking', 'emptied'])
            v.removeEventListener(e, this.interrupt);
        if (typeof document !== 'undefined')
            document.removeEventListener('visibilitychange', this.visibility);
        if (this.hiddenAt !== null)
            this.r.hiddenMs += this.now() - this.hiddenAt;
        this.hiddenAt = null;
        this.handle = null;
        this.el = null;
    }
    take() {
        const now = this.now();
        const out = { ...this.r, hiddenMs: Math.round(this.r.hiddenMs + (this.hiddenAt !== null ? now - this.hiddenAt : 0)), freezeMs: Math.round(this.r.freezeMs) };
        if (this.hiddenAt !== null)
            this.hiddenAt = now;
        this.r = { frames: 0, freezes: 0, freezeMs: 0, hiddenMs: 0 };
        return out;
    }
    frame(at, presented) {
        const shown = presented !== undefined && this.lastPresented !== null ? Math.max(1, presented - this.lastPresented) : 1;
        if (presented !== undefined)
            this.lastPresented = presented;
        if (this.last !== null && !this.interrupted && this.hiddenAt === null && this.playing()) {
            const gap = at - this.last;
            const avg = this.gaps.length >= AVERAGE_FROM ? this.gaps.reduce((a, b) => a + b, 0) / this.gaps.length : null;
            if (avg !== null && gap >= Math.max(this.least, FREEZE_FACTOR * avg, avg + FREEZE_MIN_EXTRA_MS)) {
                this.r.freezes++;
                this.r.freezeMs += gap;
                this.all.freezes++;
                this.all.freezeMs += gap;
            }
            else {
                for (let i = 0; i < shown; i++)
                    this.gaps.push(gap / shown);
                while (this.gaps.length > AVERAGE_OF)
                    this.gaps.shift();
            }
        }
        this.r.frames += shown;
        this.interrupted = false;
        this.last = at;
    }
    visibilityChanged(hidden, at = this.now()) {
        if (hidden && this.hiddenAt === null) {
            this.hiddenAt = at;
            this.interrupted = true;
        }
        else if (!hidden && this.hiddenAt !== null) {
            this.r.hiddenMs += at - this.hiddenAt;
            this.hiddenAt = null;
            this.interrupted = true;
        }
    }
}
