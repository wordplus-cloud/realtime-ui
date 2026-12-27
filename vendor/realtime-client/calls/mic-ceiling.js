import { selectedPair } from "./pair.js";
import { PICTURE_FIT, SCREEN_STEPS, PictureSteps, lowerCaps, sameCaps, stepCaps, stepFitting } from "./picture-steps.js";
import { UploadJam, jamReading } from "./upload-jam.js";
export const MIC_CEILING = 64000;
export const MIC_CEILING_SLOW = 32000;
export const MIC_SLOW_BELOW = 600000;
export const MIC_BACK_AT = 750000;
export const MIC_SQUEEZED_BELOW = 400000;
export const MIC_HOLD_MS = 10000;
export const ROOM_MIC_SLOW_BELOW = 900000;
export const ROOM_MIC_BACK_AT = 1000000;
export const ROOM_MIC_READ_MS = 2000;
export const ROOM_MIC_LOSS = 0.04;
export const ROOM_MIC_LOSS_WINDOW_MS = 5000;
export const ROOM_MIC_LOSS_MIN_PACKETS = 50;
export const ROOM_MIC_QUEUED_S = 0.1;
const SCREEN_STALLED_BELOW = 300000;
const SINGLE_SCREEN_KBPS = 105;
const CAMERA_LIGHT_RETRIES = 0.02;
const MIC_RETRY_BURST = 0.06;
export const ROOM_MIC_LOSS_HEAVY = 0.12;
export const ROOM_MIC_HEAVY_HOLD_MS = 4000;
export const MIC_PACKET_OVERHEAD = 38;
const VOICE_SLOW_BPS = 120000;
const VOICE_CLEAR_BPS = 160000;
const VOICE_RECOVERY_BPS = 80000;
const VOICE_LIGHT_LOSS = 0.02;
const VOICE_RTT_MARGIN = 0.005;
export class MicCeiling {
    constructor(slowBelow = MIC_SLOW_BELOW, backAt = MIC_BACK_AT) {
        this.slow = false;
        this.leavingSince = null;
        this.slowBelow = slowBelow;
        this.backAt = backAt;
    }
    get bitrate() {
        return this.slow ? MIC_CEILING_SLOW : MIC_CEILING;
    }
    get lowered() {
        return this.slow;
    }
    interrupt() {
        this.leavingSince = null;
        this.speech = undefined;
    }
    voiceStruggling(now, sample, estimate) {
        if (!sample) {
            this.speech = undefined;
            return false;
        }
        const { track, id, sent, lost, rtt } = sample;
        const prior = this.speech;
        const last = prior && prior.track === track && prior.id === id && sent >= prior.sent ? prior : undefined;
        let baseline = last?.baseline;
        let congested = this.slow ? last?.congested : undefined;
        const loss = last && last.remoteId === sample.remoteId && lost !== null && last.lost !== null
            && sent - last.sent >= ROOM_MIC_LOSS_MIN_PACKETS ? (lost - last.lost) / (sent - last.sent) : null;
        const measured = loss !== null && estimate !== null && estimate > 0
            && rtt !== null && Number.isFinite(rtt) && rtt >= 0;
        const clear = measured && loss >= 0 && loss <= VOICE_LIGHT_LOSS;
        if (measured && estimate <= VOICE_SLOW_BPS && loss >= ROOM_MIC_LOSS_HEAVY) {
            const before = last?.rtt && Number.isFinite(last.rtt) ? last.rtt : 0;
            congested = Math.min(0.45, Math.max(congested ?? 0, before, rtt));
        }
        if (clear && congested === undefined && estimate >= VOICE_CLEAR_BPS && rtt <= 0.25) {
            baseline = Math.min(baseline ?? rtt, rtt);
        }
        const raisedAt = last?.raisedAt !== undefined && (this.slow || now - last.raisedAt < 2 * MIC_HOLD_MS)
            ? last.raisedAt : undefined;
        let best = this.slow ? last?.best : undefined;
        if (clear && congested !== undefined)
            best = Math.min(best ?? rtt, rtt);
        this.speech = { ...sample, baseline, congested, best, raisedAt };
        if (congested === undefined)
            return false;
        if (!clear || rtt > 0.25)
            return true;
        if (estimate >= VOICE_CLEAR_BPS)
            return false;
        if (raisedAt !== undefined || estimate < VOICE_RECOVERY_BPS)
            return true;
        if (baseline !== undefined)
            return rtt > baseline + VOICE_RTT_MARGIN;
        return estimate < 90000 || rtt + 0.075 > congested || best === undefined || rtt > best + VOICE_RTT_MARGIN
            || last?.rtt == null || Math.abs(rtt - last.rtt) > VOICE_RTT_MARGIN;
    }
    review(now, estimate, videoSending, downHold = MIC_HOLD_MS, voice) {
        const struggling = this.voiceStruggling(now, videoSending ? undefined : voice, estimate);
        if (videoSending && estimate === null)
            return false;
        const wanted = struggling || (videoSending && estimate < (this.slow ? this.backAt : this.slowBelow));
        if (wanted === this.slow) {
            this.leavingSince = null;
            return false;
        }
        if (this.leavingSince === null)
            this.leavingSince = now;
        if (!struggling && now - this.leavingSince < (wanted ? Math.min(downHold, MIC_HOLD_MS) : MIC_HOLD_MS))
            return false;
        if (!wanted && this.speech?.congested !== undefined)
            this.speech.raisedAt = now;
        this.slow = wanted;
        this.leavingSince = null;
        return true;
    }
}
const sameRoomCaps = (a, b) => sameCaps(a, b) && !!a.singleScreenLayer === !!b.singleScreenLayer;
export function watchRoomMic(local, options = {}) {
    const ceiling = new MicCeiling(ROOM_MIC_SLOW_BELOW, ROOM_MIC_BACK_AT);
    const picture = new PictureSteps();
    const jam = new UploadJam();
    const tops = new WeakMap();
    const heard = [];
    let heardFrom;
    let lastPair;
    let lastLossy = false;
    const waited = new WeakMap();
    const bases = new WeakMap();
    const capped = new WeakMap();
    const retries = new WeakMap();
    let busy = false, stopped = false, downForLoss = false, downAlone = false;
    let narrowAudio = false;
    let screenPath;
    let cameraPath;
    let restored;
    const hearing = async (mic, now) => {
        let sent = null, lost = null, resent = 0, bytes = 0;
        let delay;
        let energy = NaN, duration = NaN;
        const report = await mic.getStats();
        report.forEach((s) => {
            if (s.type === 'media-source' && s.kind === 'audio') {
                energy = s.totalAudioEnergy ?? NaN;
                duration = s.totalSamplesDuration ?? NaN;
            }
            if (s.type === 'outbound-rtp') {
                sent = s.packetsSent ?? null;
                delay = s.totalPacketSendDelay;
                resent = s.retransmittedPacketsSent ?? 0;
                bytes = (s.bytesSent ?? 0) + (s.headerBytesSent ?? 0) + (s.packetsSent ?? 0) * MIC_PACKET_OVERHEAD;
            }
            if (s.type === 'remote-inbound-rtp')
                lost = s.packetsLost ?? null;
        });
        const pair = selectedPair(report);
        if (sent === null || lost === null)
            return { clear: false, delivered: false, repaired: false, still: false, quiet: false, talking: false, lossy: false, heavy: false, wire: null, pair };
        const missed = lost + resent;
        const last = heard[heard.length - 1];
        if (last && (sent < last.sent || now < last.at))
            heard.length = 0;
        heard.push({ at: now, sent, lost, missed, bytes, delay, energy, duration });
        while (heard[0].at < now - ROOM_MIC_LOSS_WINDOW_MS)
            heard.shift();
        const went = sent - heard[0].sent;
        const talking = went >= ROOM_MIC_LOSS_MIN_PACKETS;
        const share = talking ? (missed - heard[0].missed) / went : 0;
        const over = now - heard[0].at;
        const before = heard[0].delay;
        const wait = went > 0 && delay !== undefined && before !== undefined ? (delay - before) / went : NaN;
        const timed = over >= ROOM_MIC_LOSS_WINDOW_MS / 2 && wait >= 0;
        const onTime = timed && share >= 0 && lost === heard[0].lost && wait < 0.01;
        const still = !talking && went >= 10 && onTime && missed === heard[0].missed
            && mic.track?.readyState === 'live' && mic.track.enabled && !mic.track.muted
            && Number.isFinite(duration - heard[0].duration) && duration - heard[0].duration >= 2.5;
        const quiet = still && Number.isFinite(energy) && energy === heard[0].energy;
        return {
            clear: talking && timed && share === 0 && wait < 0.03,
            still,
            quiet,
            delivered: talking && onTime && share < ROOM_MIC_LOSS,
            repaired: talking && onTime && share < MIC_RETRY_BURST,
            talking,
            lossy: share >= ROOM_MIC_LOSS,
            heavy: share >= ROOM_MIC_LOSS_HEAVY,
            wire: over >= ROOM_MIC_LOSS_WINDOW_MS / 2 ? (bytes - heard[0].bytes) * 8000 / over : null,
            pair,
        };
    };
    const fit = async (publications) => {
        for (const { source, track } of publications) {
            if (!track?.setMeshCaps || !track.getMeshCaps || (source !== 'camera' && source !== 'screen_share'))
                continue;
            const now = track.getMeshCaps() ?? {};
            const mine = capped.get(track);
            if (!mine || !sameRoomCaps(now, mine))
                bases.set(track, { height: now.height ?? 0, fps: now.fps ?? 0, kbps: now.kbps ?? 0 });
            const base = bases.get(track) ?? {};
            const step = stepCaps(source, picture.step);
            const limits = lowerCaps(base, step);
            const wanted = source === 'screen_share' && picture.step === SCREEN_STEPS.length && track.canLimitScreenLayers
                ? { ...limits, kbps: Math.min(limits.kbps, SINGLE_SCREEN_KBPS), singleScreenLayer: true }
                : limits;
            if (step)
                capped.set(track, wanted);
            else
                capped.delete(track);
            if (!sameRoomCaps(now, wanted)) {
                retries.delete(track);
                await track.setMeshCaps(wanted);
            }
            else if (track.hasPendingMeshCaps?.()) {
                const retry = retries.get(track), at = Date.now();
                if (retry && at >= retry.at && at - retry.at < retry.wait)
                    continue;
                retries.set(track, { at, wait: Math.min(30000, 2 * (retry?.wait ?? ROOM_MIC_READ_MS)) });
                await track.setMeshCaps(wanted);
            }
            else {
                retries.delete(track);
            }
        }
    };
    const read = async () => {
        const publications = Array.from(local()?.trackPublications?.values() ?? []);
        let estimate = null, videoSending = false, heldBack = false, queued = false, pair;
        const sending = [];
        let sharing = false, screenFresh = false, screenBacklog = false;
        let cameraBlocked = false, hasScreen = false;
        let screen, slides = false;
        let camera;
        let singleRetry = false, isolatedRetry = false;
        let cameraKeys = 0, cameraWait = Infinity, cameraRetries = Infinity;
        for (const { source, track } of publications) {
            const sender = track?.sender;
            if (!sender || (source !== 'camera' && source !== 'screen_share'))
                continue;
            const report = await sender.getStats();
            if (stopped)
                return;
            let frames = 0, packets = 0, delay = 0, measured = true, active = false, encoderLimited = false;
            let resent = 0;
            report.forEach((s) => {
                if (s.type !== 'outbound-rtp')
                    return;
                frames += s.framesEncoded ?? 0;
                if (source === 'camera' && cameraKeys !== null) {
                    if (s.framesEncoded && !Number.isFinite(s.keyFramesEncoded))
                        cameraKeys = null;
                    else
                        cameraKeys += s.keyFramesEncoded ?? 0;
                }
                packets += s.packetsSent ?? 0;
                delay += s.totalPacketSendDelay ?? 0;
                if (s.packetsSent && !Number.isFinite(s.totalPacketSendDelay))
                    measured = false;
                if (s.active !== false && s.framesEncoded)
                    active = true;
                if (s.packetsSent && !Number.isFinite(s.retransmittedPacketsSent))
                    resent = null;
                if (resent !== null)
                    resent += s.retransmittedPacketsSent ?? 0;
                if (s.active !== false && s.qualityLimitationReason === 'bandwidth')
                    heldBack = true;
                if (s.active !== false && (s.qualityLimitationReason === 'cpu' || s.qualityLimitationReason === 'other'))
                    encoderLimited = true;
            });
            const at = Date.now();
            const last = waited.get(sender);
            const previousFrames = last?.frames ?? 0;
            const moving = frames > previousFrames;
            if (moving) {
                videoSending = true;
                sending.push(source);
            }
            const fresh = last && at >= last.at && at - last.at <= 2 * ROOM_MIC_READ_MS;
            const wait = last && packets > last.packets ? (delay - last.delay) / (packets - last.packets) : NaN;
            const sent = fresh && active && moving && measured && last.measured && wait >= 0 && !encoderLimited;
            const clean = !!sent && resent !== null && resent === last?.resent;
            if (wait >= ROOM_MIC_QUEUED_S)
                queued = true;
            if (source === 'camera') {
                camera = sender;
                cameraBlocked = !sent || wait >= ROOM_MIC_QUEUED_S;
                if (sent && resent !== null && last.resent !== null && resent >= last.resent) {
                    cameraWait = wait;
                    cameraRetries = (resent - last.resent) / (packets - last.packets);
                    singleRetry = picture.step >= 2 && packets - last.packets >= 20 && resent - last.resent === 1;
                    isolatedRetry = picture.step >= 2 && last.clean && packets - last.packets >= 16 && resent - last.resent === 1;
                }
            }
            else {
                hasScreen = true;
                screenFresh = clean;
                screen = sender;
                slides = clean && !!last && at > last.at && (frames - previousFrames) * 1000 <= 2 * (at - last.at);
                screenBacklog = !!fresh && active && measured && last.measured && !encoderLimited
                    && wait >= 2 * ROOM_MIC_QUEUED_S && resent !== null && last.resent !== null && resent > last.resent;
                if (!moving && screenBacklog)
                    sending.push(source);
            }
            let lastFrame;
            if (source === 'screen_share' && active && fresh
                && packets >= last.packets && frames >= previousFrames) {
                lastFrame = moving && packets > last.packets ? at : last.lastFrame;
                sharing = lastFrame !== undefined && at - lastFrame < MIC_HOLD_MS;
            }
            waited.set(sender, { frames, packets, delay, measured, resent, at, clean, lastFrame });
            pair = selectedPair(report) ?? pair;
            const available = pair?.availableOutgoingBitrate;
            if (Number.isFinite(available) && available >= 0)
                estimate = available;
        }
        const mic = publications.find((publication) => publication.source === 'microphone')?.track?.sender;
        const now = Date.now();
        if (heardFrom !== mic) {
            heard.length = 0;
            narrowAudio = false;
            heardFrom = mic;
        }
        const said = mic ? await hearing(mic, now) : { clear: false, delivered: false, repaired: false, still: false, quiet: false, talking: false, lossy: false, heavy: false, wire: null, pair: undefined };
        const lossy = said.lossy;
        pair = pair ?? said.pair;
        if (stopped)
            return;
        const changedPath = lastPair !== undefined && pair?.id !== lastPair;
        lastPair = pair?.id;
        if (changedPath) {
            const current = heard[heard.length - 1];
            heard.length = 0;
            if (current?.at === now)
                heard.push(current);
            cameraPath = undefined;
            screenPath = undefined;
            restored = undefined;
            ceiling.interrupt();
            picture.interrupt();
        }
        const audioRate = said.pair?.availableOutgoingBitrate;
        const audioRTT = said.pair?.currentRoundTripTime;
        if (changedPath || !downAlone || camera || hasScreen || !said.pair?.id
            || mic?.track?.readyState !== 'live' || !mic.track.enabled || mic.track.muted) {
            narrowAudio = false;
        }
        else if (said.talking && audioRate > 0 && audioRate < MIC_SQUEEZED_BELOW) {
            narrowAudio = true;
        }
        const audioBack = narrowAudio && said.clear && said.delivered && !jam.jammed
            && Number.isFinite(audioRate) && audioRate >= ROOM_MIC_BACK_AT
            && audioRTT > 0 && audioRTT <= 0.15;
        if (audioBack)
            estimate = audioRate;
        const betweenFrames = downAlone && sharing && said.talking && !lossy && !jam.jammed
            && estimate !== null && Number.isFinite(estimate) && estimate >= ROOM_MIC_BACK_AT;
        const stalled = screenBacklog && said.talking && estimate !== null && estimate > 0 && estimate < SCREEN_STALLED_BELOW;
        const hold = stalled ? 0 : said.heavy ? ROOM_MIC_HEAVY_HOLD_MS : MIC_HOLD_MS;
        const moved = !changedPath && (videoSending || betweenFrames || stalled
            ? ceiling.review(now, estimate, heldBack || queued || lossy || downForLoss || downAlone, hold)
            : ceiling.review(now, 0, lossy || (downAlone && !audioBack)));
        if (moved) {
            downAlone = ceiling.lowered && (downAlone || !(videoSending || stalled));
            downForLoss = ceiling.lowered && (queued || lossy);
        }
        const params = mic?.getParameters();
        const encoding = params?.encodings?.[0];
        let bitrate = ceiling.bitrate;
        if (mic && params && encoding) {
            if (!tops.has(mic))
                tops.set(mic, encoding.maxBitrate);
            const top = tops.get(mic);
            bitrate = ceiling.lowered ? Math.min(MIC_CEILING_SLOW, top ?? MIC_CEILING_SLOW) : top;
            if (encoding.maxBitrate !== bitrate) {
                if (bitrate === undefined)
                    delete encoding.maxBitrate;
                else
                    encoding.maxBitrate = bitrate;
                try {
                    await mic.setParameters(params);
                }
                catch (e) { }
                if (stopped)
                    return;
            }
        }
        if (changedPath)
            return fit(publications);
        if (moved && !stopped)
            options.onChange?.(bitrate ?? MIC_CEILING, estimate);
        const rtt = pair?.currentRoundTripTime;
        const healthy = picture.step > 0 && !jam.jammed && typeof rtt === 'number' && rtt > 0 && rtt <= 0.25;
        if (screenPath && (camera || screenPath.sender !== screen || screenPath.pair !== pair?.id))
            screenPath = undefined;
        if (screen && !camera && screenFresh && !queued && !picture.step && !ceiling.lowered && !jam.jammed
            && estimate !== null && estimate >= ROOM_MIC_BACK_AT && typeof pair?.id === 'string' && pair.id && typeof rtt === 'number' && rtt > 0 && rtt <= 0.15) {
            screenPath = { sender: screen, pair: pair.id, rtt: Math.min(rtt, screenPath?.rtt ?? rtt), delayed: false };
        }
        if (screenPath && picture.step === 2 && Number.isFinite(rtt) && rtt >= screenPath.rtt + 0.04)
            screenPath.delayed = true;
        const slideProbe = !!screenPath?.delayed && healthy && picture.step === 2 && slides && !heldBack && !queued && said.clear && said.delivered
            && rtt <= 0.15 && rtt <= screenPath.rtt + 0.01 && estimate !== null && estimate >= 200000;
        const clear = healthy && screenFresh && !cameraBlocked && said.clear && !lossy
            && estimate !== null && estimate >= (picture.step === 1 ? MIC_SLOW_BELOW : 300000);
        const needed = picture.step === 1 ? ROOM_MIC_BACK_AT : picture.step === 2 ? MIC_SLOW_BELOW : 300000;
        const ready = slideProbe || (clear && (picture.step !== 1 || !ceiling.lowered) && estimate !== null && estimate >= needed);
        if (cameraPath && (cameraPath.sender !== camera || cameraPath.pair !== pair?.id))
            cameraPath = undefined;
        const backAtBaseline = cameraPath && rtt <= 0.15 && rtt <= cameraPath.rtt + 0.01;
        const cameraFresh = cameraWait < 0.01 && cameraRetries === 0;
        if (restored && (restored.sender !== camera || restored.pair !== pair?.id || hasScreen
            || now < restored.at || now - restored.at > 3 * ROOM_MIC_READ_MS))
            restored = undefined;
        const settling = cameraRetries === 0 && cameraWait < 3 * ROOM_MIC_QUEUED_S && said.clear;
        const growing = backAtBaseline && said.delivered && cameraRetries <= CAMERA_LIGHT_RETRIES && cameraWait < 2 * ROOM_MIC_QUEUED_S
            && restored?.estimate != null && estimate !== null && estimate >= ROOM_MIC_BACK_AT && estimate >= 1.25 * restored.estimate;
        const keyBurst = restored && cameraKeys !== null && cameraKeys > restored.keys && (settling || growing)
            && !jam.jammed && rtt > 0 && rtt <= 0.15 && estimate !== null && estimate >= ROOM_MIC_SLOW_BELOW;
        if (queued)
            restored = undefined;
        const troubled = lossy || (queued && !clear && !keyBurst);
        const quietCamera = said.quiet && !hasScreen && cameraFresh && backAtBaseline;
        const quietScreen = said.still && hasScreen && healthy && rtt <= 0.15 && screenFresh && !cameraBlocked;
        const videoAlone = (!mic || quietCamera || quietScreen) && picture.step > 0 && !queued && !jam.jammed
            && estimate !== null && Number.isFinite(estimate) && estimate > 0
            && (picture.step > 1 || estimate >= (quietScreen ? ROOM_MIC_BACK_AT : MIC_SQUEEZED_BELOW));
        const spare = isolatedRetry && estimate !== null && said.wire !== null && said.wire > 0
            && estimate * PICTURE_FIT - said.wire >= 2000 * stepCaps('camera', picture.step).kbps;
        const lightRetries = cameraWait < 0.01 && (spare || (estimate !== null && estimate >= 300000
            && (cameraRetries <= CAMERA_LIGHT_RETRIES || singleRetry)));
        const onTime = (cameraFresh && (!mic || said.clear)) || (lightRetries && said.delivered);
        if (camera && !hasScreen && onTime && !picture.step && !ceiling.lowered && !jam.jammed
            && estimate !== null && estimate >= ROOM_MIC_BACK_AT
            && typeof pair?.id === 'string' && pair.id && typeof rtt === 'number' && rtt > 0 && rtt <= 0.15) {
            cameraPath = { sender: camera, pair: pair.id, rtt: Math.min(rtt, cameraPath?.rtt ?? rtt) };
        }
        const timely = backAtBaseline && said.delivered && (cameraFresh || lightRetries);
        const cameraReady = healthy && !hasScreen && !queued && estimate !== null
            && estimate >= (picture.step === 1 ? MIC_SLOW_BELOW : 150000)
            && (timely || (cameraFresh && (rtt <= 0.06 || backAtBaseline) && (said.clear || videoAlone)));
        const recovery = cameraReady ? 'camera' : ready ? 'screen' : clear && queued ? 'wait' : 'normal';
        const reading = !ready && !stalled && !(videoSending && (said.talking || videoAlone)) ? 'idle'
            : !troubled ? 'clean' : ceiling.lowered ? 'suffering' : 'idle';
        const down = moved && ceiling.lowered;
        const wire = said.wire === null ? null : down ? said.wire * (bitrate ?? MIC_CEILING_SLOW) / ((mic && tops.get(mic)) ?? MIC_CEILING) : said.wire;
        const fitting = stepFitting(sending, estimate !== null && wire !== null ? (estimate * PICTURE_FIT - wire) / 1000 : null);
        const confirm = lossy && !lastLossy && said.repaired && healthy && !hasScreen
            && backAtBaseline && lightRetries && fitting === 1;
        lastLossy = lossy;
        const urgent = (down && said.heavy && videoSending && said.talking) || (stalled && ceiling.lowered && !picture.step);
        const stepped = (urgent && picture.giveWay(now, fitting))
            || picture.review(now, reading, fitting, confirm ? 'wait' : recovery);
        if (stepped) {
            if (slideProbe)
                screenPath = undefined;
            restored = !picture.step && camera && !hasScreen && cameraKeys !== null && pair?.id
                ? { sender: camera, pair: pair.id, at: now, keys: cameraKeys, estimate } : undefined;
        }
        await fit(publications);
        if (stopped)
            return;
        if (stepped)
            options.onPicture?.(picture.step, estimate);
        if (pair && jam.review(jamReading(pair, now)))
            options.onUploadJam?.(jam.jammed);
    };
    const timer = setInterval(() => {
        if (stopped || busy)
            return;
        busy = true;
        read().catch(() => { }).finally(() => {
            busy = false;
        });
    }, options.readMs ?? ROOM_MIC_READ_MS);
    return () => {
        stopped = true;
        clearInterval(timer);
    };
}
