import { cameraPublish, cameraTune, droppedCameraCodecs, fitCameraTrack, heavySoftwareCodecs, CAMERA_STEP_DOWN_HEIGHT, CAMERA_TUNE_DEFAULTS } from "./room-publish.js";
import { checkedCameraChoice } from "./camera-check.js";
export const CAMERA_SWITCHES_MAX = CAMERA_TUNE_DEFAULTS.switchesMax;
export const CAMERA_SWITCH_GAP_MS = CAMERA_TUNE_DEFAULTS.switchGapS * 1000;
export const CAMERA_SWITCH_WARMUP_MS = CAMERA_TUNE_DEFAULTS.warmupS * 1000;
export const CAMERA_REPUBLISH_TIMEOUT_MS = CAMERA_TUNE_DEFAULTS.republishTimeoutS * 1000;
export const CAMERA_OPTIMIZING_MAX_MS = CAMERA_TUNE_DEFAULTS.failsafeS * 1000;
export const CAMERA_STATE_TOPIC = 'wp-camera';
export function encodeCameraState(state) {
    return new TextEncoder().encode(JSON.stringify({ state }));
}
export function decodeCameraState(payload) {
    if (!payload)
        return null;
    try {
        const parsed = JSON.parse(new TextDecoder().decode(payload instanceof Uint8Array ? payload : new Uint8Array(payload)));
        return parsed?.state === 'optimizing' || parsed?.state === 'ready' ? parsed.state : null;
    }
    catch {
        return null;
    }
}
export class CameraSwitchGuard {
    constructor(now = Date.now) {
        this.now = now;
        this.switches = [];
        this.failed = new Set();
        this.cameraSince = 0;
    }
    cameraStarted() {
        this.cameraSince = this.now();
    }
    fail(codec) {
        this.failed.add(codec);
    }
    refuses(policy) {
        const at = this.now();
        const tune = cameraTune(policy, at);
        if (policy?.adapt !== true || policy?.check !== true || tune.switchesMax === 0)
            return 'off';
        if (this.switches.length >= tune.switchesMax)
            return 'cap';
        if (!this.cameraSince || at - this.cameraSince < tune.warmupS * 1000)
            return 'warming';
        const last = this.switches[this.switches.length - 1];
        if (last && at - last.at < tune.switchGapS * 1000)
            return 'gap';
        return null;
    }
    allowsTo(codec) {
        return !this.failed.has(codec);
    }
    moved(from, to, why) {
        const move = { from, to, why, at: this.now() };
        this.switches.push(move);
        return move;
    }
}
export function stepsDown(codec, lines) {
    return codec === 'vp9' && lines > CAMERA_STEP_DOWN_HEIGHT;
}
export async function stepDownCamera(track, sender, codec, to = CAMERA_STEP_DOWN_HEIGHT, settings) {
    const lines = await fitCameraTrack(track, codec, false, to, settings);
    if (!lines || lines > to)
        return null;
    const top = cameraPublish(codec, Math.max(lines, CAMERA_STEP_DOWN_HEIGHT), undefined, settings)?.top;
    try {
        const params = sender?.getParameters();
        if (sender && top && params?.encodings?.length === 1) {
            params.encodings[0].maxBitrate = top.maxBitrate;
            await sender.setParameters(params);
        }
    }
    catch {
    }
    return lines;
}
export async function nextCameraChoice(from, track, caps, agent, options, guard) {
    guard.fail(from);
    if (options.policy?.check !== true)
        return null;
    const tune = cameraTune(options.policy), now = Date.now();
    const avoid = [...new Set([...droppedCameraCodecs(now, agent, tune), ...heavySoftwareCodecs(agent, now, tune), ...guard.failed])];
    const choice = await checkedCameraChoice(track, caps, agent, { ...options, avoid, move: true });
    if (choice.codec === from || !guard.allowsTo(choice.codec))
        return null;
    return choice;
}
export const CAMERA_ANNOUNCE_TIMEOUT_MS = 1000;
const within = (work, ms) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
});
export async function switchCameraCodec(from, to, steps) {
    const timeout = steps.timeoutMs ?? CAMERA_REPUBLISH_TIMEOUT_MS;
    const announce = (state) => within(Promise.resolve().then(() => steps.announce(state)), CAMERA_ANNOUNCE_TIMEOUT_MS).catch(() => null);
    await announce('optimizing');
    try {
        await within(Promise.resolve().then(() => steps.republish(to)), timeout);
        return { codec: to, moved: true };
    }
    catch {
        try {
            await within(Promise.resolve().then(() => steps.republish(from)), timeout);
        }
        catch { }
        return { codec: from, moved: false };
    }
    finally {
        await announce('ready');
    }
}
export class CameraOptimizing {
    constructor(onChange, maxMs = CAMERA_OPTIMIZING_MAX_MS) {
        this.onChange = onChange;
        this.maxMs = maxMs;
        this.timers = new Map();
    }
    message(identity, payload) {
        const state = decodeCameraState(payload);
        if (state === 'optimizing') {
            this.end(identity, false);
            const maxMs = typeof this.maxMs === 'function' ? this.maxMs() : this.maxMs;
            this.timers.set(identity, setTimeout(() => this.end(identity, true), maxMs));
            this.onChange(identity, true);
        }
        else if (state === 'ready') {
            this.end(identity, true);
        }
    }
    left(identity) {
        this.end(identity, true);
    }
    has(identity) {
        return this.timers.has(identity);
    }
    clear() {
        this.timers.forEach((timer) => clearTimeout(timer));
        this.timers.clear();
    }
    end(identity, tell) {
        const timer = this.timers.get(identity);
        if (!timer)
            return;
        clearTimeout(timer);
        this.timers.delete(identity);
        if (tell)
            this.onChange(identity, false);
    }
}
