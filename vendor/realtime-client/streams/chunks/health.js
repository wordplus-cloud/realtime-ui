const PRESSURE_RANK = { nominal: 0, fair: 1, serious: 2, critical: 3 };
export const HANG_MS = 200;
const PRESSURE_SAMPLE_MS = 2000;
export class ChunkHealthWatch {
    constructor(now = Date.now) {
        this.now = now;
        this.stops = [];
        this.machineSaid = false;
        this.c = this.fresh();
    }
    start() {
        if (this.stops.length)
            return;
        this.c = this.fresh();
        const g = globalThis;
        if (typeof g.PressureObserver === 'function') {
            try {
                const observer = new g.PressureObserver((records) => {
                    for (const r of records)
                        this.pressureChanged(r.state);
                });
                Promise.resolve(observer.observe('cpu', { sampleInterval: PRESSURE_SAMPLE_MS })).catch(() => { });
                this.stops.push(() => observer.disconnect());
            }
            catch {
            }
        }
        if (typeof g.PerformanceObserver === 'function' && g.PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
            try {
                const observer = new g.PerformanceObserver((list) => {
                    for (const e of list.getEntries())
                        this.longTask(e.duration);
                });
                observer.observe({ type: 'longtask' });
                this.stops.push(() => observer.disconnect());
            }
            catch {
            }
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
            const visibility = () => this.visibilityChanged(document.visibilityState === 'hidden');
            visibility();
            document.addEventListener('visibilitychange', visibility);
            this.stops.push(() => document.removeEventListener('visibilitychange', visibility));
        }
        if (typeof g.navigator?.getBattery === 'function') {
            Promise.resolve(g.navigator.getBattery()).then((b) => {
                const charging = () => { this.battery = !b.charging; };
                charging();
                b.addEventListener?.('chargingchange', charging);
                this.stops.push(() => b.removeEventListener?.('chargingchange', charging));
            }).catch(() => { });
        }
    }
    stop() {
        this.stops.forEach((s) => s());
        this.stops = [];
    }
    longTask(ms) {
        if (ms < HANG_MS)
            return;
        this.c.hangs++;
        this.c.hangMs = Math.max(this.c.hangMs, Math.round(ms));
    }
    pressureChanged(state, now = this.now()) {
        if (!(state in PRESSURE_RANK))
            return;
        this.accountPressure(now);
        this.c.pressure = state;
        if (!this.c.cpu || PRESSURE_RANK[state] > PRESSURE_RANK[this.c.cpu])
            this.c.cpu = state;
    }
    visibilityChanged(hidden, now = this.now()) {
        if (hidden && this.c.hiddenAt === undefined)
            this.c.hiddenAt = now;
        else if (!hidden && this.c.hiddenAt !== undefined) {
            this.c.hiddenMs += now - this.c.hiddenAt;
            this.c.hiddenAt = undefined;
        }
    }
    troubled() {
        return (this.c.cpu !== undefined && PRESSURE_RANK[this.c.cpu] >= PRESSURE_RANK.serious) || this.c.hangMs >= 1000;
    }
    async reading(now = this.now()) {
        this.accountPressure(now);
        const c = this.c;
        const out = {};
        if (c.cpu && c.cpu !== 'nominal')
            out.cpu = c.cpu;
        if (c.cpuMs > 0)
            out.cpuMs = c.cpuMs;
        if (c.hangs > 0) {
            out.hangs = c.hangs;
            out.hangMs = c.hangMs;
        }
        const hiddenMs = c.hiddenMs + (c.hiddenAt !== undefined ? now - c.hiddenAt : 0);
        if (hiddenMs > 0)
            out.hiddenMs = hiddenMs;
        if (this.battery !== undefined)
            out.battery = this.battery;
        if (!this.machineSaid) {
            const machine = await ChunkHealthWatch.machine();
            if (machine)
                out.machine = machine;
            this.machineSaid = true;
        }
        this.c = { ...this.fresh(), cpu: c.pressure, pressure: c.pressure, pressureAt: now, hiddenAt: c.hiddenAt !== undefined ? now : undefined };
        return out;
    }
    fresh() {
        return { cpuMs: 0, pressureAt: this.now(), hangs: 0, hangMs: 0, hiddenMs: 0 };
    }
    accountPressure(now) {
        if (this.c.pressure && PRESSURE_RANK[this.c.pressure] >= PRESSURE_RANK.serious)
            this.c.cpuMs += now - this.c.pressureAt;
        this.c.pressureAt = now;
    }
    static async machine() {
        const nav = globalThis.navigator;
        if (!nav)
            return undefined;
        const out = {};
        if (typeof nav.hardwareConcurrency === 'number')
            out.cores = nav.hardwareConcurrency;
        if (typeof nav.deviceMemory === 'number')
            out.memGb = nav.deviceMemory;
        const gpu = await ChunkHealthWatch.gpuName(nav);
        if (gpu)
            out.gpu = gpu;
        return Object.keys(out).length ? out : undefined;
    }
    static gpuName(nav) {
        if (!ChunkHealthWatch.gpu) {
            const ask = async () => {
                if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function')
                    return undefined;
                const adapter = await nav.gpu.requestAdapter({ powerPreference: 'low-power' });
                const info = adapter?.info;
                const name = [info?.vendor, info?.architecture].filter((s) => typeof s === 'string' && s).join(' ');
                return name ? name.slice(0, 60) : undefined;
            };
            ChunkHealthWatch.gpu = Promise.race([
                ask().catch(() => undefined),
                new Promise((resolve) => setTimeout(() => resolve(undefined), 300)),
            ]);
        }
        return ChunkHealthWatch.gpu;
    }
}
