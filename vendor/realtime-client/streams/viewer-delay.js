const LEAST_S = 2, MOST_S = 30;
const WEBRTC_MOST_S = 4;
export const ROOM_VIDEO_MS = 2000;
export const ROOM_MIN_MS = 300;
const OPEN_MS = 20;
const STEP_MS = 200;
const LEAD_MS = 70;
export function cleanDelay(s) {
    const n = typeof s === 'number' && Number.isFinite(s) ? s : 0;
    return n <= 0 ? null : Math.min(MOST_S, Math.max(LEAST_S, n));
}
export const webrtcHoldMs = (delay) => Math.min(WEBRTC_MOST_S, delay ?? 0) * 1000;
export function fillSound(receiver, hold, play, picture) {
    let done = false, busy = false, playing = false;
    let delay = 0, emitted = 0;
    const open = () => {
        if (playing)
            return;
        playing = true;
        play();
    };
    const cancel = () => {
        done = true;
        clearInterval(check);
        clearTimeout(start);
        clearTimeout(limit);
        picture(null);
    };
    const finish = () => {
        cancel();
        open();
    };
    const start = setTimeout(() => emitted ? open() : finish(), hold - OPEN_MS);
    const limit = setTimeout(finish, 30000);
    const check = setInterval(async () => {
        if (busy)
            return;
        busy = true;
        let stats;
        try {
            stats = await receiver.getStats?.();
        }
        catch {
            return;
        }
        finally {
            busy = false;
        }
        if (done)
            return;
        let total = 0, samples = 0;
        stats?.forEach(s => {
            if (s.type !== 'inbound-rtp' || !(s.jitterBufferDelay > 0))
                return;
            total += s.jitterBufferDelay;
            samples += s.jitterBufferEmittedCount;
        });
        if (!(samples > emitted))
            return;
        const ms = (total - delay) * 1000 / (samples - emitted);
        delay = total;
        emitted = samples;
        if (ms + LEAD_MS >= ROOM_VIDEO_MS)
            finish();
        else if (picture(Math.max(ROOM_MIN_MS, Math.round(ms + LEAD_MS))))
            open();
    }, STEP_MS);
    return cancel;
}
