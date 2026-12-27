export const ABR = {
    burst: 0.5,
    burstWithinMs: 120000,
    upAfterMs: 15000,
    upCarriedMs: 4000,
    upMargin: 1.4,
    upReserveMargin: 1.15,
    upReserveS: 2.5,
    switchPartS: 0.4,
    holdMs: 30000,
    holdMaxMs: 240000,
    holdCarried: 6,
    holdCarriedMost: 20000,
    holdKeptMs: 120000,
    keeps: 1.1,
    shortMs: 2000,
    shortRecentMs: 600,
    shortS: 1,
    freshMs: 2000,
    triesFrom: 0.3,
    tooSlowWithinMs: 30000,
    tooSlowCarriedStalls: 4,
    tooSlowSoundWithinMs: 60000,
    settleMs: 4000,
    drainSoonS: 3,
};
export const newAbr = () => ({ downAt: 0, hold: ABR.holdMs, smallStalls: [], upTried: null, shortFrom: null });
export const lowestRate = (a, b) => a == null ? b ?? null : b == null ? a : Math.min(a, b);
export function fitOf(variants, height, enough = 0.9) {
    for (let i = variants.length - 1; i >= 0; i--)
        if (variants[i].height >= height * enough)
            return i;
    return 0;
}
export const needOf = (size, takes) => takes == null ? size.bandwidth : Math.min(size.bandwidth, takes);
export const carriesUp = (size, takes, rate, margin = ABR.upMargin) => rate !== null && rate >= Math.max(needOf(size, takes) * margin, takes == null ? 0 : size.bandwidth * ABR.burst);
export function abrStep(state, input) {
    const s = { ...state, smallStalls: [...state.smallStalls] };
    const { now, variants, size, fit } = input;
    const need = variants[size] ? needOf(variants[size], input.takes?.[size]) : 0;
    if (s.upTried !== null && now - s.upTried >= ABR.holdKeptMs) {
        s.hold = ABR.holdMs;
        s.upTried = null;
    }
    const steady = input.measured !== null && input.measured >= need * ABR.keeps;
    const keep = (why = null) => ({ state: s, size, tooSlow: false, why });
    const smallest = variants.length - 1;
    const downTo = (rate) => {
        let to = size + 1;
        if (rate !== null)
            while (to < smallest && needOf(variants[to], input.takes?.[to]) > rate)
                to++;
        return to;
    };
    const upFailed = () => {
        const within = input.takes?.[size] == null ? ABR.upAfterMs : ABR.burstWithinMs;
        if (s.upTried !== null && now - s.upTried < within)
            s.hold = Math.min(ABR.holdMaxMs, s.hold * 2);
        s.upTried = null;
    };
    if (input.ranOut) {
        s.shortFrom = null;
        const rate = input.recent ?? input.measured;
        if (input.room && size < smallest && steady)
            return { ...keep(), kept: true };
        upFailed();
        if (rate !== null && rate < variants[smallest].bandwidth) {
            s.smallStalls = [];
            s.downAt = now;
            return { state: s, size: smallest, tooSlow: true, why: 'too slow' };
        }
        if (size < smallest) {
            s.downAt = now;
            return { state: s, size: downTo(lowestRate(rate, input.coming)), tooSlow: false, why: 'down' };
        }
        if (input.sizedAt !== undefined && now - input.sizedAt < ABR.settleMs)
            return keep();
        const carries = rate !== null && rate >= variants[smallest].bandwidth * ABR.upMargin;
        const within = carries && input.soundOut ? ABR.tooSlowSoundWithinMs : ABR.tooSlowWithinMs;
        s.smallStalls = [...s.smallStalls.filter((t) => now - t < within), now];
        if (s.smallStalls.length >= (carries ? ABR.tooSlowCarriedStalls : 2)) {
            s.smallStalls = [];
            return { state: s, size, tooSlow: true, why: 'too slow' };
        }
        return keep();
    }
    const short = !input.rising && input.coming != null && input.coming < need;
    s.shortFrom = short ? s.shortFrom ?? now : null;
    const patient = steady || !!input.fresh;
    const drains = (rate) => short && rate != null && rate < need && input.ahead != null
        && input.ahead < ABR.switchPartS + ABR.drainSoonS * (1 - Math.max(rate, input.coming) / need);
    const draining = drains(input.recent);
    const confirmed = !input.fresh && (drains(input.following) || (draining && now - s.shortFrom >= ABR.shortRecentMs));
    const lasts = !patient || (short && now - s.shortFrom >= ABR.shortMs && input.ahead != null && input.ahead < ABR.shortS);
    const soon = short && input.ahead != null && input.ahead < ABR.drainSoonS * (1 - input.coming / need);
    if (size < smallest && (confirmed || (lasts && soon))) {
        s.shortFrom = null;
        upFailed();
        s.downAt = now;
        return { state: s, size: downTo(input.coming), tooSlow: false, why: 'drain' };
    }
    if (size < fit)
        return { state: s, size: fit, tooSlow: false, why: 'fit' };
    if (draining)
        return keep();
    const up = size - 1;
    if (up < 0 || up < fit)
        return keep();
    const margin = input.ahead != null && input.ahead >= ABR.upReserveS ? ABR.upReserveMargin : ABR.upMargin;
    const carries = (rate) => carriesUp(variants[up], input.takes?.[up], rate ?? null, margin);
    const waited = (carried) => now - input.lastStallAt >= (carried ? ABR.upCarriedMs : ABR.upAfterMs)
        && now - s.downAt >= (carried ? Math.min(ABR.holdCarriedMost, s.hold / ABR.holdCarried) : s.hold);
    if (!waited(true))
        return keep();
    if (input.trip != null && (input.ahead == null || input.ahead < 3 * input.trip + ABR.switchPartS))
        return keep();
    if (!carries(input.tried) && !(carries(input.measured) && waited(carries(input.sinceStall)))) {
        const enough = input.measured !== null && input.measured >= needOf(variants[up], input.takes?.[up]) * ABR.upMargin * ABR.triesFrom;
        return enough && !input.rising && input.ahead != null ? { ...keep(), wants: up } : keep();
    }
    s.upTried = now;
    return { state: s, size: up, tooSlow: false, why: 'up' };
}
