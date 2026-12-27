import { settingNumber } from "./room-publish.js";
export const LIP_SYNC = {
    tolerance: 10,
    samples: 2,
    gain: 0.7,
    maxStep: 80,
    max: 4000,
};
export function lipSyncNumbers(settings) {
    return {
        tolerance: settingNumber(settings, 'lipsync.toleranceMs', LIP_SYNC.tolerance),
        samples: settingNumber(settings, 'lipsync.samples', LIP_SYNC.samples),
        gain: settingNumber(settings, 'lipsync.gain', LIP_SYNC.gain),
        maxStep: settingNumber(settings, 'lipsync.maxStepMs', LIP_SYNC.maxStep),
        max: settingNumber(settings, 'playout.maxHoldMs', LIP_SYNC.max)
    };
}
async function playingBehind(receiver) {
    let reading = null;
    try {
        (await receiver.getStats()).forEach((stat) => {
            if (stat.type === 'inbound-rtp' && stat.estimatedPlayoutTimestamp && stat.timestamp) {
                reading = {
                    behind: stat.estimatedPlayoutTimestamp - stat.timestamp,
                    frames: Number.isFinite(stat.framesDecoded) ? stat.framesDecoded : undefined,
                    ssrc: stat.ssrc
                };
            }
        });
    }
    catch (e) {
        return null;
    }
    return reading;
}
async function readLag(picture, sound) {
    const [p, s] = await Promise.all([playingBehind(picture), playingBehind(sound)]);
    return p === null || s === null ? null : { lag: Math.round(s.behind - p.behind), frames: p.frames, ssrc: p.ssrc };
}
export async function playoutLag(picture, sound) {
    return (await readLag(picture, sound))?.lag ?? null;
}
let probe = null;
let probeSink = '';
export async function audioOutputDelay(sinkId = '') {
    try {
        if (!probe) {
            if (typeof AudioContext === 'undefined')
                return 0;
            probe = new AudioContext();
            probeSink = '';
        }
        const ctx = probe;
        if (sinkId !== probeSink && typeof ctx.setSinkId === 'function') {
            await ctx.setSinkId(sinkId);
            probeSink = sinkId;
        }
        if (ctx.state !== 'running')
            await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 200))]);
        return ctx.state === 'running' ? Math.round((ctx.outputLatency || 0) * 1000) : 0;
    }
    catch (e) {
        return 0;
    }
}
export function closeAudioOutput() {
    const ctx = probe;
    probe = null;
    probeSink = '';
    ctx?.close().catch(() => { });
}
const holdOf = (receiver, base) => Math.max(base, Number(receiver.jitterBufferTarget) || base);
function setHold(receiver, hold) {
    try {
        receiver.jitterBufferTarget = hold;
    }
    catch (e) { }
}
export async function syncPair(pair, state, base, soundDelay = 0, n = LIP_SYNC) {
    const sounds = pair.sounds.filter((sound) => 'jitterBufferTarget' in sound);
    if (!('jitterBufferTarget' in pair.picture) || sounds.length === 0)
        return null;
    const read = await readLag(pair.picture, sounds[0]);
    if (read === null) {
        state.delete(pair.picture);
        return null;
    }
    const lag = read.lag - Math.round(soundDelay);
    const previous = state.get(pair.picture);
    const seen = { lags: previous?.lags ?? [], frames: read.frames, ssrc: read.ssrc };
    state.set(pair.picture, seen);
    if (read.frames === 0 ||
        (read.frames !== undefined && previous?.frames !== undefined && read.frames <= previous.frames) ||
        (read.ssrc !== undefined && previous?.ssrc !== undefined && read.ssrc !== previous.ssrc)) {
        seen.lags = [];
        return lag;
    }
    if (Math.abs(lag) <= n.tolerance) {
        seen.lags = [];
        return lag;
    }
    if (seen.lags.length > 0 && Math.sign(seen.lags[0]) !== Math.sign(lag))
        seen.lags = [];
    seen.lags.push(lag);
    if (seen.lags.length < n.samples)
        return lag;
    const sorted = [...seen.lags].sort((a, b) => a - b);
    const gap = sorted[sorted.length >> 1];
    seen.lags = [];
    let move = Math.sign(gap) * Math.min(n.maxStep, Math.round(Math.abs(gap) * n.gain));
    let picture = holdOf(pair.picture, base);
    let sound = Math.max(...sounds.map((s) => holdOf(s, base)));
    if (move > 0) {
        const sooner = Math.min(move, picture - base);
        picture -= sooner;
        sound = Math.min(n.max, sound + move - sooner);
    }
    else {
        move = -move;
        const sooner = Math.min(move, sound - base);
        sound -= sooner;
        picture = Math.min(n.max, picture + move - sooner);
    }
    setHold(pair.picture, picture);
    for (const s of sounds)
        setHold(s, sound);
    return lag;
}
