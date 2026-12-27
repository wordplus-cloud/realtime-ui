import { rememberCameraCodec, rememberDroppedHardware, settingNumber, CAMERA_TUNE_DEFAULTS } from "./room-publish.js";
export const HARDWARE_DROP_READ_MS = 5000;
export const HARDWARE_DROP_READINGS = 6;
export const HARDWARE_DROP_WARMUP = 2;
export const HARDWARE_DROP_SHARE = 0.7;
export const HARDWARE_DROP_MIN_CAPTURED = 5;
export const HARDWARE_DROP_MAX_ENCODE_MS = 25;
export const HARDWARE_KEEP_UP_SHARE = 0.8;
export const HARDWARE_DROP_MIN_TARGET = 100000;
export const HARDWARE_DROP_MIN_SENT = 0.25;
export const HARDWARE_WATCH_GONE_MS = 10 * 60000;
export function watchNumbers(settings) {
    return {
        everyMs: settingNumber(settings, 'watch.everyMs', HARDWARE_DROP_READ_MS),
        warmups: settingNumber(settings, 'watch.warmups', HARDWARE_DROP_WARMUP),
        dropShare: settingNumber(settings, 'watch.dropShare', HARDWARE_DROP_SHARE),
        minCaptured: settingNumber(settings, 'watch.minCapturedFps', HARDWARE_DROP_MIN_CAPTURED),
        maxEncodeMs: settingNumber(settings, 'watch.maxEncodeMs', HARDWARE_DROP_MAX_ENCODE_MS),
        minTarget: settingNumber(settings, 'watch.minTargetKbps', HARDWARE_DROP_MIN_TARGET / 1000) * 1000,
        minSent: settingNumber(settings, 'watch.minSent', HARDWARE_DROP_MIN_SENT),
        goneMs: settingNumber(settings, 'watch.idleEndMin', HARDWARE_WATCH_GONE_MS / 60000) * 60000
    };
}
export const CPU_HELD_READINGS = 4;
export const CPU_HELD_SHARE = 0.5;
export function cpuHeld(readings, count = CPU_HELD_READINGS, share = CPU_HELD_SHARE) {
    if (readings.length < count)
        return false;
    const last = readings.slice(-count);
    if (last.some((r) => (r.codec !== 'vp9' && r.codec !== 'av1') || r.layers.some((l) => l.active && l.hardware)))
        return false;
    const held = last.reduce((n, r) => n + (r.cpuMs ?? 0), 0), spanned = last.reduce((n, r) => n + (r.elapsedMs ?? 0), 0);
    return spanned > 0 && held >= spanned * share;
}
export const readingsFor = (seconds, readMs = HARDWARE_DROP_READ_MS) => Math.max(1, Math.round(seconds * 1000 / readMs));
export function hardwareSlowMs(captured, n = watchNumbers()) {
    return captured > 0 ? Math.max(n.maxEncodeMs, HARDWARE_KEEP_UP_SHARE * 1000 / captured) : n.maxEncodeMs;
}
export function hardwareReading(r, n = watchNumbers()) {
    if (r.codec !== 'h264' && r.codec !== 'h265')
        return null;
    if (!(r.captured >= n.minCaptured))
        return null;
    const sent = r.layers.filter((l) => l.active);
    if (!sent.some((l) => l.hardware))
        return null;
    if (!sent.some((l) => l.hardware && l.target !== null && l.target >= n.minTarget
        && l.sentBps >= l.target * n.minSent))
        return null;
    const slowMs = hardwareSlowMs(r.captured, n);
    if (sent.some((l) => (l.limit !== 'none' && l.limit !== '')
        || (l.hardware && l.encodeMs !== null && l.encodeMs > slowMs)))
        return null;
    return { best: Math.max(0, ...sent.map((l) => l.fps)), captured: r.captured };
}
export function dropsFrames(readings, count = HARDWARE_DROP_READINGS, n = watchNumbers()) {
    if (readings.length < count)
        return false;
    const read = readings.slice(-count).map((r) => hardwareReading(r, n));
    if (read.some((r) => r === null))
        return false;
    const kept = read.reduce((k, r) => k + r.best, 0), given = read.reduce((g, r) => g + r.captured, 0);
    return kept <= given * n.dropShare;
}
const HARDWARE_NAME = /videotoolbox|accelerator|mediafoundation|mediacodec|externalencoder|vaapi|v4l2|nvenc|amf\b|quick ?sync/i;
export function layerEncoders(implementation, rids) {
    const out = new Map();
    const adapter = /^SimulcastEncoderAdapter\s*\((.*)\)$/.exec(implementation.trim());
    if (!adapter) {
        for (const rid of rids.length ? rids : [''])
            out.set(rid, implementation);
        return out;
    }
    const names = [];
    let depth = 0, from = 0;
    const inner = adapter[1];
    for (let i = 0; i < inner.length; i++) {
        if (inner[i] === '(')
            depth++;
        else if (inner[i] === ')')
            depth--;
        else if (inner[i] === ',' && depth === 0) {
            names.push(inner.slice(from, i).trim());
            from = i + 1;
        }
    }
    names.push(inner.slice(from).trim());
    rids.forEach((rid, i) => out.set(rid, names[i] ?? ''));
    return out;
}
export const isHardwareEncoder = (name) => HARDWARE_NAME.test(name.split(/\s*\(fallback from:/i)[0]);
export function readEncoder(before, report, rids, maxFps = 0) {
    const counts = new Map();
    const layers = [];
    let codec = null, captured = 0, cpuMs = 0, elapsedMs = 0;
    report.forEach((s) => {
        if (s?.type !== 'outbound-rtp' || (s.kind && s.kind !== 'video'))
            return;
        const rid = String(s.rid ?? '');
        const frames = Number(s.framesEncoded) || 0, encodeTime = Number(s.totalEncodeTime) || 0, at = Number(s.timestamp) || 0;
        const bytes = Number(s.bytesSent) || 0, target = Number(s.targetBitrate);
        const cpu = Number(s.qualityLimitationDurations?.cpu) || 0;
        counts.set(rid, { frames, encodeTime, bytes, at, cpu });
        const mime = String(report.get(s.codecId)?.mimeType ?? '').toLowerCase();
        if (mime.startsWith('video/'))
            codec = mime.slice(6);
        captured = Math.max(captured, Number(report.get(s.mediaSourceId)?.framesPerSecond) || 0);
        const was = before?.get(rid);
        if (!was || at <= was.at)
            return;
        cpuMs = Math.max(cpuMs, Math.max(0, cpu - (was.cpu ?? cpu)) * 1000);
        elapsedMs = Math.max(elapsedMs, at - was.at);
        const encoded = frames - was.frames;
        const name = layerEncoders(String(s.encoderImplementation ?? ''), rids).get(rid) ?? '';
        layers.push({
            rid,
            active: s.active !== false,
            fps: Math.max(0, encoded) * 1000 / (at - was.at),
            hardware: s.powerEfficientEncoder === true && !/^SimulcastEncoderAdapter/.test(String(s.encoderImplementation ?? '')) || isHardwareEncoder(name),
            limit: String(s.qualityLimitationReason ?? ''),
            encodeMs: encoded > 0 ? (encodeTime - was.encodeTime) * 1000 / encoded : null,
            target: Number.isFinite(target) && target > 0 ? target : null,
            sentBps: Math.max(0, bytes - was.bytes) * 8 * 1000 / (at - was.at)
        });
    });
    if (maxFps > 0)
        captured = Math.min(captured, maxFps);
    return { reading: before && layers.length ? { codec, captured, layers, cpuMs, elapsedMs } : null, counts };
}
function pathUp(sender) {
    const dtls = sender.transport;
    if (!dtls)
        return true;
    const ice = dtls.iceTransport?.state;
    return dtls.state === 'connected' && (ice === undefined || ice === 'connected' || ice === 'completed');
}
export function watchCameraEncoder(sender, options = {}) {
    const tune = options.tune ?? CAMERA_TUNE_DEFAULTS;
    const numbers = () => watchNumbers(typeof options.settings === 'function' ? options.settings() : options.settings);
    const readMs = options.readMs ?? numbers().everyMs;
    const dropReadings = readingsFor(tune.dropWatchS, readMs), cpuReadings = readingsFor(tune.cpuWatchS, readMs);
    const follows = typeof sender === 'function';
    const current = follows ? sender : () => sender;
    let counts = null, busy = false, stopped = false, warmup = numbers().warmups;
    let watched = null, goneSince = 0;
    const last = [];
    const over = () => {
        counts = null;
        warmup = numbers().warmups;
        last.length = 0;
    };
    const stop = () => {
        stopped = true;
        clearInterval(timer);
    };
    const timer = setInterval(() => {
        if (stopped || busy)
            return;
        const now = current() ?? null;
        if (now !== watched) {
            watched = now;
            over();
        }
        const track = now?.track;
        if (!now || !track || track.readyState === 'ended') {
            if (!follows)
                return stop();
            goneSince || (goneSince = Date.now());
            if (Date.now() - goneSince >= numbers().goneMs)
                return stop();
            return over();
        }
        goneSince = 0;
        if (!pathUp(now))
            return over();
        busy = true;
        now.getStats().then((report) => {
            if (stopped || now !== watched)
                return;
            const encodings = now.getParameters?.().encodings ?? [];
            const rids = encodings.map((e) => e.rid ?? '');
            const maxFps = Math.max(0, ...encodings.filter((e) => e.active !== false).map((e) => Number(e.maxFramerate) || 0));
            const read = readEncoder(counts, report, rids, maxFps);
            counts = read.counts;
            if (!read.reading)
                return;
            if (warmup > 0) {
                warmup--;
                return;
            }
            last.push(read.reading);
            if (last.length > Math.max(dropReadings, cpuReadings))
                last.shift();
            const codec = read.reading.codec;
            if (!codec)
                return;
            const n = numbers();
            if (options.drops !== false && dropsFrames(last, dropReadings, n)) {
                const kept = last.slice(-dropReadings).map((r) => hardwareReading(r, n));
                const given = kept.reduce((n, r) => n + (r?.captured ?? 0), 0);
                rememberDroppedHardware(codec, Date.now(), options.records ? { sentShare: given > 0 ? kept.reduce((n, r) => n + (r?.best ?? 0), 0) / given : null } : null);
                stop();
                options.onDrops?.(codec);
                return;
            }
            if ((!options.onCpuHeld && !options.records) || !cpuHeld(last, cpuReadings, tune.cpuShare))
                return;
            const spannedMs = last.slice(-cpuReadings).reduce((n, r) => n + (r.elapsedMs ?? 0), 0);
            const heldMs = last.slice(-cpuReadings).reduce((n, r) => n + (r.cpuMs ?? 0), 0);
            let lines = 0;
            try {
                lines = track.getSettings().height ?? 0;
            }
            catch { }
            if (options.records)
                rememberCameraCodec(codec, { result: 'cpu', msPerFrame: null, sentShare: null, cpuShare: spannedMs > 0 ? heldMs / spannedMs : null,
                    ...(lines ? { height: lines } : {}) });
            stop();
            options.onCpuHeld?.(codec, 'cpu', lines);
        }).catch(() => { }).finally(() => {
            busy = false;
        });
    }, readMs);
    return stop;
}
