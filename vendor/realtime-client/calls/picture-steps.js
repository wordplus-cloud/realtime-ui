export const CAMERA_STEPS = [
    { height: 360, fps: 15, kbps: 150 },
    { height: 180, fps: 10, kbps: 50 },
    { height: 180, fps: 8, kbps: 30 },
];
export const SCREEN_STEPS = [
    { height: 540, fps: 12, kbps: 600 },
    { height: 270, fps: 10, kbps: 320 },
    { height: 180, fps: 8, kbps: 180 },
];
const SCREEN_FIT_KBPS = [150, 80, 50];
export const PICTURE_DOWN_MS = 6000;
export const PICTURE_UP_MS = 30000;
export const PICTURE_RELAPSE_MS = 30000;
export const PICTURE_UP_MAX_MS = 300000;
export const PICTURE_FIT = 0.85;
export class PictureSteps {
    constructor() {
        this.at = 0;
        this.said = null;
        this.since = 0;
        this.upWait = PICTURE_UP_MS;
        this.liftedAt = null;
        this.probeSince = null;
        this.probeLast = 0;
        this.probeSource = 'normal';
    }
    get step() {
        return this.at;
    }
    get wait() {
        return this.upWait;
    }
    interrupt() {
        this.said = null;
        this.probeSince = null;
    }
    backOff(now) {
        if (this.liftedAt !== null && now - this.liftedAt <= PICTURE_RELAPSE_MS + PICTURE_DOWN_MS)
            this.upWait = Math.min(this.upWait * 2, PICTURE_UP_MAX_MS);
    }
    giveWay(now, fitting) {
        const to = Math.min(fitting, CAMERA_STEPS.length);
        if (fitting < 2 || this.at >= to)
            return false;
        this.backOff(now);
        this.at = to;
        this.liftedAt = null;
        this.probeSince = null;
        this.said = 'suffering';
        this.since = now;
        return true;
    }
    review(now, reading, fitting = 0, recovery = 'normal') {
        if ((recovery !== 'screen' && recovery !== 'camera') || reading !== 'clean' || !this.at) {
            this.probeSince = null;
        }
        else {
            if (this.probeSince === null || this.probeSource !== recovery || now < this.probeLast || now - this.probeLast > 4000)
                this.probeSince = now;
            this.probeLast = now;
            this.probeSource = recovery;
        }
        if (recovery === 'wait') {
            this.said = null;
            return false;
        }
        if (reading === 'idle')
            return false;
        if (reading !== this.said) {
            this.said = reading;
            this.since = now;
        }
        if (reading === 'suffering') {
            if (this.at >= CAMERA_STEPS.length)
                return false;
            const onTrial = this.liftedAt !== null && now - this.liftedAt <= PICTURE_RELAPSE_MS;
            if (!onTrial && fitting > 0 && (this.at >= fitting || fitting < 2))
                return false;
            if (!onTrial && now - this.since < PICTURE_DOWN_MS)
                return false;
            this.backOff(now);
            this.liftedAt = null;
            this.at = onTrial ? this.at + 1 : Math.min(Math.max(this.at + 1, fitting), CAMERA_STEPS.length);
            this.since = now;
            return true;
        }
        if (this.at === 0) {
            if (this.liftedAt !== null && now - this.liftedAt > PICTURE_RELAPSE_MS + PICTURE_DOWN_MS) {
                this.liftedAt = null;
                this.upWait = PICTURE_UP_MS;
            }
            return false;
        }
        const probeWait = this.liftedAt === null ? PICTURE_DOWN_MS * (this.upWait / PICTURE_UP_MS) : PICTURE_DOWN_MS;
        const evidence = recovery === 'camera' ? PICTURE_DOWN_MS : probeWait;
        const ready = this.probeSince !== null && now - this.probeSince >= evidence;
        if (now - this.since < (ready ? probeWait : this.upWait))
            return false;
        this.probeSince = null;
        this.at--;
        this.liftedAt = now;
        this.since = now;
        return true;
    }
}
export function stepCaps(source, step) {
    const steps = source === 'camera' ? CAMERA_STEPS : source === 'screen_share' ? SCREEN_STEPS : null;
    if (!steps || step <= 0)
        return null;
    return steps[Math.min(step, steps.length) - 1];
}
export function stepFitting(sources, kbps) {
    if (kbps === null || !Number.isFinite(kbps))
        return 0;
    for (let step = 1; step <= CAMERA_STEPS.length; step++) {
        let all = 0, pictures = 0;
        for (const source of sources) {
            const caps = stepCaps(source, step);
            if (!caps)
                continue;
            pictures++;
            all += source === 'screen_share' ? SCREEN_FIT_KBPS[step - 1] : caps.kbps;
        }
        if (!pictures)
            return 0;
        if (all <= kbps)
            return step;
    }
    return CAMERA_STEPS.length;
}
export function lowerCaps(a, b) {
    const lower = (x, y) => {
        const p = Math.max(0, Math.round(x ?? 0)), q = Math.max(0, Math.round(y ?? 0));
        return p && q ? Math.min(p, q) : p || q;
    };
    return { height: lower(a?.height, b?.height), fps: lower(a?.fps, b?.fps), kbps: lower(a?.kbps, b?.kbps) };
}
export const sameCaps = (a, b) => (a?.height ?? 0) === (b?.height ?? 0) && (a?.fps ?? 0) === (b?.fps ?? 0) && (a?.kbps ?? 0) === (b?.kbps ?? 0);
