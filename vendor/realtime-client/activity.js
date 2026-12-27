export const ACTIVITY_WINDOW_MS = 10000;
export const HOLD_MS = 150000;
const HOLD_AGAIN_MS = 60000;
const MAX_TIMER_MS = 2 ** 31 - 1;
const ms = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
export class ActivityClock {
    constructor(onChange) {
        this.onChange = onChange;
        this.tabs = new Map();
        this.past = 0;
        this.after = 0;
        this.last = false;
        this.timer = null;
    }
    here(tab) {
        if (this.tabs.has(tab))
            return;
        this.tabs.set(tab, null);
        this.look();
    }
    mark(tab, mark) {
        const now = Date.now();
        const said = { at: Math.min(ms(mark?.at), now), after: ms(mark?.after), until: Math.min(ms(mark?.until), now + HOLD_MS) };
        if (this.tabs.get(tab)?.after !== said.after)
            this.after = said.after;
        this.tabs.set(tab, said);
        this.look();
    }
    gone(tab) {
        const mark = this.tabs.get(tab);
        if (!this.tabs.delete(tab))
            return;
        if (mark)
            this.past = Math.max(this.past, mark.at);
        this.look();
    }
    get idle() {
        return this.idleIn() === 0;
    }
    stop() {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        this.tabs.clear();
    }
    idleIn() {
        const marks = [...this.tabs.values()];
        if (this.after === 0 || marks.length === 0 || marks.some((mark) => !mark))
            return null;
        const now = Date.now();
        let used = this.past = Math.min(this.past, now), until = 0;
        for (const mark of marks) {
            mark.at = Math.min(mark.at, now);
            mark.until = Math.min(mark.until ?? 0, now + HOLD_MS);
            used = Math.max(used, mark.at);
            until = Math.max(until, mark.until);
        }
        return Math.max(0, used === 0 ? 0 : used + this.after - now, until - now);
    }
    look() {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        const wait = this.idleIn();
        if (wait)
            this.timer = setTimeout(() => this.look(), Math.min(wait, MAX_TIMER_MS));
        const idle = wait === 0;
        if (idle === this.last)
            return;
        this.last = idle;
        this.onChange(idle);
    }
}
const USES = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove', 'focus'];
const LISTEN = { capture: true, passive: true };
export class Activity {
    constructor(send, page = thisPage()) {
        this.send = send;
        this.page = page;
        this.settings = null;
        this.saidAt = 0;
        this.holds = 0;
        this.holdTimer = null;
        this.pointer = '';
        this.onUse = (event) => {
            if (event?.isTrusted === false)
                return;
            if (event?.type === 'pointermove') {
                const pointer = event.screenX + ':' + event.screenY;
                if (pointer === this.pointer)
                    return;
                this.pointer = pointer;
            }
            this.used();
        };
        this.onVisible = () => {
            if (!this.hidden)
                this.used();
            else if (this.settings?.app)
                this.leave();
        };
    }
    set(settings) {
        if (this.settings && this.settings.after === ms(settings.after) && !!this.settings.app === !!settings.app)
            return this;
        if (!this.settings)
            this.listen(true);
        this.settings = { after: ms(settings.after), app: !!settings.app };
        if (this.settings.app && this.hidden && this.holds === 0)
            this.leave();
        else
            this.say();
        return this;
    }
    used() {
        if (!this.settings?.after)
            return;
        const since = Date.now() - this.saidAt;
        if (since < 0 || since >= Math.min(ACTIVITY_WINDOW_MS, this.settings.after / 4))
            this.say();
    }
    hold() {
        let held = true;
        this.holds++;
        if (!this.holdTimer)
            this.holdTimer = setInterval(() => this.say(), HOLD_AGAIN_MS);
        this.say();
        return () => {
            if (!held)
                return;
            held = false;
            if (--this.holds > 0)
                return;
            this.letGo();
            if (this.settings?.app && this.hidden)
                this.leave();
            else
                this.say();
        };
    }
    leave() {
        if (!this.settings || this.holds > 0)
            return;
        this.saidAt = 0;
        this.send({ at: 0, after: this.settings.after });
    }
    stop() {
        if (this.settings)
            this.listen(false);
        this.settings = null;
        this.holds = 0;
        this.letGo();
    }
    get hidden() {
        return this.page?.document?.visibilityState === 'hidden';
    }
    letGo() {
        if (this.holdTimer)
            clearInterval(this.holdTimer);
        this.holdTimer = null;
    }
    say() {
        if (!this.settings)
            return;
        const now = this.saidAt = Date.now();
        this.send({ at: now, after: this.settings.after, ...(this.holds > 0 ? { until: now + HOLD_MS } : {}) });
    }
    listen(on) {
        if (!this.page)
            return;
        const change = on ? 'addEventListener' : 'removeEventListener';
        for (const event of USES)
            this.page[change](event, this.onUse, LISTEN);
        this.page.document?.[change]('visibilitychange', this.onVisible);
    }
}
function thisPage() {
    const scope = globalThis;
    return scope.document && typeof scope.addEventListener === 'function' ? scope : null;
}
