export const CLOCK = {
    lowWater: 0.1,
    resume: 0.8,
    reserveWait: 4000,
    reserveRate: 0.95,
    reserveShort: 0.3,
    startAhead: 0.6,
    startLate: 0.3,
    startWait: 2000,
    startGrowing: 1000,
    maxGap: 3,
    holeWait: 2000,
    videoJump: 0.5,
    videoNudge: 0.05,
    videoRate: 0.1,
    videoLand: 8000,
    videoAheadMost: 2,
    videoWait: 0.5,
    chaseWithin: 3,
    chaseFar: 20,
    chaseAbove: 0.2,
    chaseFor: 0.25,
    chaseRate: 16,
    chaseMs: 4000,
    audioJump: 0.12,
    audioLand: 1000,
    audioLandWithin: 5000,
    audioAheadMost: 0.5,
    standMs: 1000,
    maxBehind: 50,
    catchUpRate: 1.05,
    catchUpSteady: 60000,
    catchUpAbove: 1.0,
    catchUpTo: 0.5,
    catchUpPerStall: 0.5,
    catchUpStallsMost: 4,
    jumpAbove: 3,
    jumpSteady: 5000,
    recoverAbove: 10,
    recoverSteady: 30000,
    recoverSteadyMost: 240000,
};
export function newClock() {
    return { phase: 'starting', stalledAt: null, stalls: 0, stalledMs: 0 };
}
export function rangeAt(ranges, t) {
    for (const r of ranges)
        if (t >= r[0] - 0.001 && t <= r[1] + 0.001)
            return r;
    return null;
}
export function aheadOf(el, t = el.currentTime) {
    const r = rangeAt(el.ranges, t);
    return r ? Math.max(0, r[1] - t) : 0;
}
export function leaderOf(elements) {
    const has = elements.filter((e) => e.ranges.length > 0);
    const goes = has.filter((e) => !e.stands);
    const from = goes.length > 0 ? goes : has;
    return from.find((e) => e.kind === 'audio') ?? from[0] ?? null;
}
export function startPoint(elements, edge, delay, patient = false, late = CLOCK.startLate) {
    if (elements.length === 0 || elements.some((e) => e.ranges.length === 0))
        return null;
    const from = Math.max(...elements.map((e) => e.ranges[e.ranges.length - 1][0]));
    const until = Math.min(...elements.map((e) => e.ranges[e.ranges.length - 1][1]));
    if (until - from < CLOCK.startAhead)
        return null;
    if (edge !== null && edge - until > CLOCK.maxBehind)
        return null;
    const want = edge === null ? until - delay : edge - delay;
    const at = Math.min(Math.max(from, want), until - CLOCK.startAhead);
    const best = Math.min(Math.max(from, want), (edge ?? until) - CLOCK.startAhead);
    if (patient && best - at > late)
        return null;
    return at;
}
function pastHoles(elements, t) {
    const from = elements.flatMap((e) => e.ranges.map((r) => r[0])).filter((s) => s > t).sort((a, b) => a - b);
    return from.find((s) => elements.every((e) => aheadOf(e, s) >= CLOCK.lowWater)) ?? null;
}
export function step(state, input) {
    const { elements, now } = input;
    const actions = [];
    const ids = elements.map((e) => e.id);
    const next = { ...state };
    const ownSpeed = (pictures) => {
        for (const e of elements)
            if ((pictures && e.kind === 'video') || (e.rate ?? 1) !== 1)
                actions.push({ type: 'rate', id: e.id, rate: 1 });
        next.catching = next.slowing = false;
    };
    const seekAll = (t, runs = false) => {
        for (const e of elements) {
            if (runs && e !== leaderOf(elements) && goesOnTo(e, t))
                continue;
            if (Math.abs(e.currentTime - t) > 0.001)
                actions.push({ type: 'seek', id: e.id, time: t });
        }
        ownSpeed(true);
    };
    if (elements.length === 0) {
        next.phase = 'starting';
        next.stalledAt = null;
        next.startingSince ?? (next.startingSince = now);
        return { state: next, actions };
    }
    const lead = leaderOf(elements);
    const tooFar = input.edge !== null && lead !== null && state.phase !== 'starting' && input.edge - lead.currentTime > CLOCK.maxBehind;
    if (state.phase === 'starting' || input.toLive || tooFar) {
        const starting = state.phase === 'starting';
        const since = starting ? state.startingSince ?? now : now;
        const until = elements.every((e) => e.ranges.length > 0) ? Math.min(...elements.map((e) => e.ranges[e.ranges.length - 1][1])) : null;
        const grew = until !== null && (!starting || state.startingUntil == null || until > state.startingUntil);
        const grewAt = grew ? now : starting ? state.startingGrewAt ?? null : null;
        const patient = starting && !input.toLive && now - since < CLOCK.startWait && grewAt !== null && now - grewAt < CLOCK.startGrowing;
        const delay = input.delay + (input.reserve ?? 0);
        const t = startPoint(elements, input.edge, delay, patient, input.startLate);
        if (t === null) {
            if (state.phase !== 'starting') {
                actions.push({ type: 'pause', ids });
                ownSpeed(false);
                next.phase = 'starting';
                next.stalledAt = null;
                next.steadySince = null;
            }
            next.startingSince = since;
            next.startingUntil = until ?? (starting ? state.startingUntil ?? null : null);
            next.startingGrewAt = grewAt;
            if (patient && startPoint(elements, input.edge, delay) !== null)
                next.held = (starting ? state.held ?? 0 : 0) + 1;
            return { state: next, actions };
        }
        seekAll(t, !starting);
        actions.push({ type: 'play', ids });
        next.phase = 'playing';
        next.stalledAt = null;
        next.steadySince = now;
        next.startStalls = state.stalls;
        next.startingSince = next.startingUntil = next.startingGrewAt = null;
        next.held = starting ? state.held ?? 0 : 0;
        return { state: next, actions };
    }
    const t = (lead ?? elements[0]).currentTime;
    const holeIn = (e) => {
        const ahead = aheadOf(e, t);
        const past = state.phase === 'buffering' && ahead < CLOCK.resume ? e.ranges.find((r) => r[0] > t + ahead) : undefined;
        return past ? past[0] - t : null;
    };
    const out = elements.filter((e) => aheadOf(e, t) < CLOCK.lowWater || (holeIn(e) ?? 0) > CLOCK.maxGap);
    if (out.length > 0) {
        const over = pastHoles(elements, Math.max(...out.map((e) => t + aheadOf(e, t))));
        const waited = state.phase === 'buffering' && state.stalledAt !== null && now - state.stalledAt >= CLOCK.holeWait;
        if (over !== null && (over - t <= CLOCK.maxGap || waited)) {
            seekAll(over);
            return { state: next, actions, over: over - t };
        }
    }
    if (state.phase === 'playing') {
        if (out.length > 0) {
            actions.push({ type: 'pause', ids });
            ownSpeed(false);
            next.phase = 'buffering';
            next.stalledAt = now;
            next.steadySince = null;
            next.stalls = state.stalls + 1;
            if (state.recoveredAt != null && now - state.recoveredAt < (state.recoverWait ?? CLOCK.recoverSteady)) {
                next.recoverWait = Math.min(CLOCK.recoverSteadyMost, (state.recoverWait ?? CLOCK.recoverSteady) * 2);
            }
            next.recoveredAt = null;
            return { state: next, actions };
        }
    }
    else if (state.phase === 'buffering') {
        const waits = state.stalledAt !== null && now - state.stalledAt < CLOCK.reserveWait;
        const enough = CLOCK.resume + (waits ? input.reserve ?? 0 : 0);
        if (out.length === 0 && elements.every((e) => aheadOf(e, t) >= enough || holeIn(e) !== null)) {
            for (const e of elements) {
                const near = Math.abs(e.currentTime - t) <= (e.kind === 'audio' ? CLOCK.audioJump : CLOCK.videoJump) && aheadOf(e, e.currentTime) >= CLOCK.lowWater;
                if (e !== lead && !near && !goesOnTo(e, t))
                    actions.push({ type: 'seek', id: e.id, time: t });
            }
            actions.push({ type: 'play', ids });
            next.phase = 'playing';
            if (state.stalledAt !== null)
                next.stalledMs = state.stalledMs + (now - state.stalledAt);
            next.stalledAt = null;
            next.steadySince = now;
        }
        return { state: next, actions };
    }
    const jump = jumpTo(state, input, t, elements);
    if (jump !== null) {
        seekAll(jump.at);
        next.steadySince = now;
        if (!jump.recovered)
            return { state: next, actions, jumped: jump.at - t };
        next.startStalls = state.stalls;
        next.recoveredAt = now;
        return { state: next, actions, jumped: jump.at - t, recovered: true };
    }
    next.catching = catchingUp(state, input, t, elements);
    next.slowing = !next.catching && slowingDown(state, input, t);
    const rate = next.catching ? CLOCK.catchUpRate : next.slowing ? CLOCK.reserveRate : 1;
    const paused = elements.filter((e) => e.paused).map((e) => e.id);
    if (paused.length > 0)
        actions.push({ type: 'play', ids: paused });
    for (const e of elements) {
        if (e === lead) {
            if ((e.rate ?? 1) !== rate)
                actions.push({ type: 'rate', id: e.id, rate });
            continue;
        }
        const drift = e.currentTime - t;
        if (e.kind === 'audio') {
            const jump = state.jumps?.[e.id];
            if (Math.abs(drift) > CLOCK.audioJump && (!jump || now - jump.at >= CLOCK.audioLand)) {
                let ahead = jump?.ahead ?? 0;
                if (jump && now - jump.at <= CLOCK.audioLandWithin && Math.abs(drift) <= CLOCK.audioAheadMost) {
                    ahead = Math.min(CLOCK.audioAheadMost, Math.max(0, ahead - drift));
                }
                const time = aheadOf(e, t + ahead) >= CLOCK.resume ? t + ahead : t;
                actions.push({ type: 'seek', id: e.id, time });
                next.jumps = { ...next.jumps, [e.id]: { at: now, ahead } };
            }
            if ((e.rate ?? 1) !== rate)
                actions.push({ type: 'rate', id: e.id, rate });
            continue;
        }
        const coming = e.seekingMs !== undefined && e.seekingMs < CLOCK.videoLand;
        const jump = state.jumps?.[e.id];
        const chase = state.chases?.[e.id];
        if (!coming && goesOnTo(e, t) && -drift > (chase ? CLOCK.videoNudge : CLOCK.chaseAbove) && (chase === undefined || now - chase < CLOCK.chaseMs)) {
            if (chase === undefined)
                next.chases = { ...next.chases, [e.id]: now };
            actions.push({ type: 'rate', id: e.id, rate: Math.min(CLOCK.chaseRate, rate - drift / CLOCK.chaseFor) });
            continue;
        }
        if (chase !== undefined && (-drift <= CLOCK.videoNudge || now - chase >= CLOCK.videoLand)) {
            const { [e.id]: _, ...others } = next.chases ?? {};
            next.chases = others;
        }
        if (Math.abs(drift) > CLOCK.videoJump) {
            const lately = jump !== undefined && now - jump.at <= CLOCK.videoLand;
            if (!coming && (lately || e.farKeys) && drift > 0 && drift <= CLOCK.videoAheadMost) {
                actions.push({ type: 'rate', id: e.id, rate: rate * CLOCK.videoWait });
                continue;
            }
            if (!coming) {
                let ahead = 0;
                if (lately) {
                    ahead = Math.min(CLOCK.videoAheadMost, Math.max(0, jump.near ? jump.ahead : jump.ahead - drift), Math.max(0, aheadOf(e, t) - CLOCK.lowWater));
                }
                actions.push({ type: 'seek', id: e.id, time: t + ahead });
                next.jumps = { ...next.jumps, [e.id]: { at: now, ahead } };
            }
            actions.push({ type: 'rate', id: e.id, rate });
            continue;
        }
        if (jump && !jump.near && !coming)
            next.jumps = { ...next.jumps, [e.id]: { ...jump, near: true } };
        if (Math.abs(drift) > CLOCK.videoNudge) {
            actions.push({ type: 'rate', id: e.id, rate: rate - Math.max(-CLOCK.videoRate, Math.min(CLOCK.videoRate, drift)) });
        }
        else {
            actions.push({ type: 'rate', id: e.id, rate });
        }
    }
    return { state: next, actions };
}
export function goesOnTo(e, t) {
    const none = e.nextKey !== undefined && (e.nextKey === null || e.nextKey > t);
    return !!e.farKeys && e.currentTime <= t && t - e.currentTime <= (none ? CLOCK.chaseFar : CLOCK.chaseWithin)
        && e.ranges.some((r) => r[0] <= e.currentTime + 0.001 && r[1] >= t + CLOCK.lowWater);
}
function jumpTo(state, input, t, elements) {
    if (input.edge === null || state.steadySince == null)
        return null;
    const recovered = state.stalls !== (state.startStalls ?? 0);
    const steady = recovered ? state.recoverWait ?? CLOCK.recoverSteady : CLOCK.jumpSteady;
    const above = recovered ? CLOCK.recoverAbove : CLOCK.jumpAbove;
    if (input.now - state.steadySince < steady)
        return null;
    const target = catchUpTarget(state, input.delay, input.reserve);
    if (input.edge - t - target <= above)
        return null;
    const at = startPoint(elements, input.edge, target);
    if (at === null || input.edge - target - at > CLOCK.catchUpAbove)
        return null;
    return at - t > above ? { at, recovered } : null;
}
export function catchUpTarget(state, delay, reserve = 0) {
    return delay + Math.max(reserve, CLOCK.catchUpPerStall * Math.min(state.stalls, CLOCK.catchUpStallsMost));
}
function slowingDown(state, input, t) {
    if (!input.catchUp || !input.reserve && !input.chosen || input.edge === null)
        return false;
    return input.edge - t < input.delay + (input.reserve ?? 0) - (state.slowing ? 0 : CLOCK.reserveShort);
}
function catchingUp(state, input, t, elements) {
    if (!input.catchUp || input.edge === null || state.steadySince == null)
        return false;
    if (input.now - state.steadySince < CLOCK.catchUpSteady)
        return false;
    if (elements.some((e) => aheadOf(e, t) < CLOCK.resume))
        return false;
    const over = input.edge - t - catchUpTarget(state, input.delay, input.reserve);
    return over > (state.catching ? CLOCK.catchUpTo : CLOCK.catchUpAbove);
}
