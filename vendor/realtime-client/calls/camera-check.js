import { backupFor, cameraCodecOrder, cameraCodecRecord, cameraCodecRecords, cameraEnvironment, cameraFinding, cameraRuleOrder, cameraRules, cameraTune, choiceHeight, encodesInHardware, hardwareFromCaps, knownAdapter, rememberAdapter, rememberCameraCodec, roomCallChoice, rulesNeedGpu, uncheckedBrowser, CAMERA_STEP_DOWN_HEIGHT, CAMERA_TUNE_DEFAULTS, CAMERA_TUNE_RANGES, VP9_TOP_HEIGHT, cameraMaxHeight, cameraPublish, settingNumber } from "./room-publish.js";
import { isHardwareEncoder } from "./encoder-watch.js";
export const CAMERA_CHECK_CONNECT_MS = 1500;
export const CAMERA_CHECK_WARMUP_MS = 400;
export const CAMERA_CHECK_KEEPUP_MS = 500;
export const CAMERA_CHECK_WINDOW_MS = 1200;
export const CAMERA_CHECK_BUDGET_MS = CAMERA_TUNE_DEFAULTS.checkMs;
const MEASURE_MIN_MS = CAMERA_CHECK_WARMUP_MS + CAMERA_CHECK_WINDOW_MS + 300;
export const CHECK_MIN_SENT_SHARE = CAMERA_TUNE_DEFAULTS.passSent;
export const CHECK_MAX_CPU_SHARE = CAMERA_TUNE_DEFAULTS.passCpu;
export const CHECK_MAX_FRAME_SHARE = CAMERA_TUNE_DEFAULTS.passEncode;
export const CHECK_MIN_FRAMES = 6;
const CHECK_MAX_BANDWIDTH_SHARE = 0.5;
export const SVC_PICTURE_SHARE = 1.5;
export const CHECK_KEPT_ALL_SHARE = 0.95;
export function checkNumbers(settings) {
    return {
        connectMs: settingNumber(settings, 'check.connectMs', CAMERA_CHECK_CONNECT_MS),
        warmupMs: settingNumber(settings, 'check.warmupMs', CAMERA_CHECK_WARMUP_MS),
        keepUpMs: settingNumber(settings, 'check.keepUpMs', CAMERA_CHECK_KEEPUP_MS),
        windowMs: settingNumber(settings, 'check.windowMs', CAMERA_CHECK_WINDOW_MS),
        minFrames: settingNumber(settings, 'check.minFrames', CHECK_MIN_FRAMES),
        bandwidthShare: settingNumber(settings, 'check.bandwidthShare', CHECK_MAX_BANDWIDTH_SHARE),
        pollMs: settingNumber(settings, 'check.pollMs', CAMERA_CHECK_POLL_MS),
        headroom: settingNumber(settings, 'check.headroom', CHECK_INFER_HEADROOM),
        fallbackKbps: settingNumber(settings, 'check.fallbackKbps', 1500)
    };
}
export function pictureLayers(s) {
    if ((s.layers ?? 0) >= 1)
        return s.layers;
    return s.captured > 0 && s.encoded > s.captured * 1.5 ? Math.max(1, Math.round(s.encoded / s.captured)) : 1;
}
export function judgeEncoder(codec, wantHardware, s, tune = CAMERA_TUNE_DEFAULTS, check = checkNumbers()) {
    const base = { codec, implementation: s.implementation, hardware: s.hardware };
    const seconds = Math.max(s.elapsedMs, 1) / 1000;
    const none = (why) => ({ ...base, result: null, msPerFrame: null, sentShare: null, cpuShare: null, why });
    if (s.captured < check.minFrames || s.encoded <= 0)
        return none('few-frames');
    if (s.bandwidthSeconds / seconds > check.bandwidthShare)
        return none('bandwidth');
    const sentShare = sentShareOf(s);
    const layers = pictureLayers(s);
    const msPerFrame = layers > 1
        ? s.encodeSeconds * 1000 / Math.max(1, s.encoded) * SVC_PICTURE_SHARE
        : s.encodeSeconds * 1000 / Math.max(1, Math.min(s.encoded, s.captured));
    const cpuShare = Math.min(1, s.cpuSeconds / seconds);
    const fps = Math.min(30, s.captureFps > 0 ? s.captureFps : s.captured / seconds);
    const numbers = { msPerFrame, sentShare, cpuShare, ...(fps > 0 ? { fps } : {}), ...(s.frameHeight ? { frameHeight: s.frameHeight } : {}) };
    const verdict = (result, why) => ({ ...base, ...numbers, result, why });
    const starting = !!s.late && s.late.captured > 0 && sentShareOf(s.late) >= tune.passSent;
    if (wantHardware) {
        if (s.known === false)
            return none('unknown-encoder');
        if (!s.hardware)
            return verdict('drops', 'software');
        if (sentShare < tune.passSent)
            return starting ? none('slow-start') : verdict('drops', 'drops');
        return verdict('pass', 'ok');
    }
    if (cpuShare > tune.passCpu)
        return verdict('cpu', 'cpu');
    if (fps > 0 && msPerFrame > tune.passEncode * 1000 / fps) {
        const keptUp = sentShare >= CHECK_KEPT_ALL_SHARE && cpuShare === 0 && msPerFrame <= 1000 / fps && (s.frameHeight ?? 0) > CAMERA_STEP_DOWN_HEIGHT;
        return keptUp ? verdict('pass', 'tight') : verdict('cpu', 'slow');
    }
    if (sentShare < tune.passSent)
        return starting ? none('slow-start') : verdict('cpu', 'drops');
    return verdict('pass', 'ok');
}
function sentShareOf(s) {
    const given = s.elapsedMs > 0 ? Math.min(s.captured, s.elapsedMs / 1000 * 30) : s.captured;
    const pictures = s.sent / pictureLayers({ captured: s.captured, encoded: s.encoded ?? 0, layers: s.layers });
    return given > 0 ? Math.min(1, pictures / given) : 0;
}
export function keepsUp(s, passSent) {
    return s.captured >= 2 && sentShareOf(s) >= passSent;
}
export const CHECK_INFER_HEADROOM = 0.8;
export function fitsLower(verdict, to, tune = CAMERA_TUNE_DEFAULTS, headroom = CHECK_INFER_HEADROOM) {
    if (verdict.result !== 'cpu' || verdict.msPerFrame === null || !verdict.fps)
        return false;
    const at = verdict.frameHeight || verdict.height || 0;
    if (at <= to)
        return false;
    return verdict.msPerFrame * (to / at) ** 2 <= tune.passEncode * headroom * 1000 / verdict.fps;
}
export function encoderCounts(report) {
    const out = { at: 0, captured: 0, encoded: 0, sent: 0, encodeSeconds: 0, cpuSeconds: 0, bandwidthSeconds: 0, captureFps: 0, implementation: '', hardware: false, known: false, frameHeight: 0,
        sourceHeight: 0, limit: '', layers: 0 };
    report.forEach((s) => {
        if (s?.type === 'outbound-rtp' && (!s.kind || s.kind === 'video')) {
            out.at = Math.max(out.at, Number(s.timestamp) || 0);
            out.frameHeight = Math.max(out.frameHeight, Number(s.frameHeight) || 0);
            out.encoded += Number(s.framesEncoded) || 0;
            out.sent += Number(s.framesSent) || 0;
            out.encodeSeconds += Number(s.totalEncodeTime) || 0;
            out.cpuSeconds = Math.max(out.cpuSeconds, Number(s.qualityLimitationDurations?.cpu) || 0);
            out.bandwidthSeconds = Math.max(out.bandwidthSeconds, Number(s.qualityLimitationDurations?.bandwidth) || 0);
            const name = String(s.encoderImplementation ?? '');
            if (name)
                out.implementation = name;
            if (name || typeof s.powerEfficientEncoder === 'boolean')
                out.known = true;
            if (s.powerEfficientEncoder === true || (name && isHardwareEncoder(name)))
                out.hardware = true;
            if (s.qualityLimitationReason)
                out.limit = String(s.qualityLimitationReason);
            const spatial = /^L(\d)T\d/.exec(String(s.scalabilityMode ?? ''));
            if (spatial)
                out.layers = Math.max(out.layers, Number(spatial[1]));
        }
        else if (s?.type === 'media-source' && (!s.kind || s.kind === 'video')) {
            out.captured = Math.max(out.captured, Number(s.frames) || 0);
            out.captureFps = Math.max(out.captureFps, Number(s.framesPerSecond) || 0);
            out.sourceHeight = Math.max(out.sourceHeight, Number(s.height) || 0);
        }
    });
    return out;
}
export function sampleBetween(a, b) {
    return {
        captured: Math.max(0, b.captured - a.captured),
        encoded: Math.max(0, b.encoded - a.encoded),
        sent: Math.max(0, b.sent - a.sent),
        elapsedMs: Math.max(0, b.at - a.at),
        encodeSeconds: Math.max(0, b.encodeSeconds - a.encodeSeconds),
        cpuSeconds: Math.max(0, b.cpuSeconds - a.cpuSeconds),
        bandwidthSeconds: Math.max(0, b.bandwidthSeconds - a.bandwidthSeconds),
        captureFps: b.captureFps,
        implementation: b.implementation,
        hardware: b.hardware,
        known: b.known,
        ...(b.frameHeight ? { frameHeight: b.frameHeight } : {}),
        ...(b.layers ? { layers: b.layers } : {})
    };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const CAMERA_CHECK_POLL_MS = 100;
class GaveUp extends Error {
}
function startingAt(sdp, kbps) {
    const lines = sdp.split('\r\n');
    const params = `x-google-start-bitrate=${kbps};x-google-min-bitrate=${Math.round(kbps * 0.8)};x-google-max-bitrate=${Math.round(kbps * 1.5)}`;
    const video = [];
    let inVideo = false;
    const fmtp = new Set();
    for (const line of lines) {
        if (line.startsWith('m='))
            inVideo = line.startsWith('m=video');
        const rtpmap = inVideo && /^a=rtpmap:(\d+) (h264|h265|vp8|vp9|av1)\//i.exec(line);
        if (rtpmap)
            video.push(rtpmap[1]);
        const has = /^a=fmtp:(\d+) /.exec(line);
        if (has)
            fmtp.add(has[1]);
    }
    const out = [];
    for (const line of lines) {
        const has = /^a=fmtp:(\d+) (.*)$/.exec(line);
        if (has && video.includes(has[1])) {
            out.push(`a=fmtp:${has[1]} ${has[2]};${params}`);
            continue;
        }
        out.push(line);
        const rtpmap = /^a=rtpmap:(\d+) /.exec(line);
        if (rtpmap && video.includes(rtpmap[1]) && !fmtp.has(rtpmap[1]))
            out.push(`a=fmtp:${rtpmap[1]} ${params}`);
    }
    return out.join('\r\n');
}
function preferred(codec, mesh) {
    const all = (typeof RTCRtpReceiver !== 'undefined' && RTCRtpReceiver.getCapabilities?.('video')?.codecs) || [];
    const ours = all.filter((c) => c.mimeType.toLowerCase() === 'video/' + codec);
    if (codec === 'h264') {
        const profile = (c) => /profile-level-id=([0-9a-f]{4})/i.exec(c.sdpFmtpLine ?? '')?.[1]?.toLowerCase() ?? '';
        const mode1 = ours.filter((c) => /packetization-mode=1/.test(c.sdpFmtpLine ?? ''));
        const want = mode1.filter((c) => profile(c) === (mesh ? '4200' : '42e0'));
        return want.length ? want : mode1.length ? mode1 : ours;
    }
    if (codec === 'vp9') {
        const zero = ours.filter((c) => !/profile-id=[1-9]/.test(c.sdpFmtpLine ?? ''));
        return zero.length ? zero : ours;
    }
    return ours;
}
export async function measureCameraEncoder(track, codec, wantHardware, options = {}) {
    const failed = (why = 'failed') => ({ codec, result: null, msPerFrame: null, sentShare: null, cpuShare: null, implementation: '', hardware: false, why });
    const gone = () => track.readyState === 'ended' || !!options.stop?.();
    if (typeof RTCPeerConnection === 'undefined')
        return failed();
    if (gone())
        return failed('ended');
    const codecs = preferred(codec, !!options.mesh);
    if (!codecs.length)
        return failed('unsupported');
    const n = options.numbers ?? checkNumbers(options.settings);
    const until = options.until ?? Date.now() + CAMERA_TUNE_RANGES.checkMs[1];
    const step = (work) => new Promise((resolve, reject) => {
        let done = false;
        const finish = (end) => {
            if (done)
                return;
            done = true;
            clearInterval(poll);
            clearTimeout(timer);
            end();
        };
        const poll = setInterval(() => { if (gone())
            finish(() => reject(new GaveUp('ended'))); }, n.pollMs);
        const timer = setTimeout(() => finish(() => reject(new GaveUp(gone() ? 'ended' : 'timeout'))), Math.max(0, until - Date.now()));
        work.then((value) => finish(() => resolve(value)), (e) => finish(() => reject(e)));
    });
    let captured = 0;
    try {
        captured = track.getSettings().height ?? 0;
    }
    catch { }
    const height = Math.min(options.height ?? (captured || 720), options.maxHeight ?? cameraMaxHeight(codec, wantHardware, options.settings));
    const publish = cameraPublish(codec, Math.max(height, 720), null, options.settings);
    const top = publish?.top ?? { maxBitrate: n.fallbackKbps * 1000, maxFramerate: 30 };
    let clone = null;
    let a = null, b = null;
    let began = 0, firstAt = 0, best = null, limit = '';
    const warmup = () => ({ firstFrameMs: firstAt ? firstAt - began : null, bestShare: best === null ? null : Math.round(best * 100) / 100, limit });
    const gaveUp = (why) => ({ ...failed(why), ...(began ? { warmup: warmup() } : {}) });
    try {
        began = Date.now();
        const pa = a = new RTCPeerConnection(), pb = b = new RTCPeerConnection();
        clone = track.clone();
        pa.onicecandidate = (e) => { if (e.candidate)
            pb.addIceCandidate(e.candidate).catch(() => { }); };
        pb.onicecandidate = (e) => { if (e.candidate)
            pa.addIceCandidate(e.candidate).catch(() => { }); };
        const encoding = { maxBitrate: top.maxBitrate, maxFramerate: top.maxFramerate };
        if (captured > height)
            encoding.scaleResolutionDownBy = captured / height;
        if (publish?.scalabilityMode)
            encoding.scalabilityMode = publish.scalabilityMode;
        const transceiver = pa.addTransceiver(clone, { direction: 'sendonly', sendEncodings: [encoding] });
        try {
            transceiver.setCodecPreferences(codecs);
        }
        catch {
            return failed('unsupported');
        }
        const kbps = Math.round(top.maxBitrate / 1000);
        const offer = await step(pa.createOffer());
        await step(pa.setLocalDescription(offer));
        await step(pb.setRemoteDescription({ type: 'offer', sdp: startingAt(offer.sdp ?? '', kbps) }));
        const answer = await step(pb.createAnswer());
        await step(pb.setLocalDescription(answer));
        await step(pa.setRemoteDescription({ type: 'answer', sdp: startingAt(answer.sdp ?? '', kbps) }));
        const sender = transceiver.sender;
        let fitting = true;
        const fit = async (c) => {
            const scale = c.sourceHeight / height;
            if (!fitting || scale <= (encoding.scaleResolutionDownBy ?? 1) + 0.05)
                return;
            fitting = false;
            try {
                const params = sender.getParameters();
                if (!params.encodings?.[0])
                    return;
                params.encodings[0].scaleResolutionDownBy = scale;
                await step(sender.setParameters(params));
                encoding.scaleResolutionDownBy = scale;
            }
            catch (e) {
                if (e instanceof GaveUp)
                    throw e;
            }
        };
        const counts = async () => {
            const c = encoderCounts(await step(sender.getStats()));
            if (c.limit)
                limit = c.limit;
            await fit(c);
            return c;
        };
        const connectBy = Math.min(Date.now() + n.connectMs, until);
        const lastStart = until - n.windowMs - n.pollMs;
        for (;;) {
            if (gone())
                return gaveUp('ended');
            if (pa.connectionState === 'failed' || pa.connectionState === 'closed')
                return gaveUp('failed');
            const connected = pa.connectionState === 'connected';
            if (!connected && Date.now() > connectBy)
                return gaveUp(Date.now() > until ? 'timeout' : 'failed');
            if (connected && (await counts()).encoded > 0) {
                firstAt = Date.now();
                break;
            }
            if (Date.now() + n.warmupMs > lastStart)
                return gaveUp('slow-start');
            await step(sleep(n.pollMs));
        }
        const passSent = options.tune?.passSent ?? CAMERA_TUNE_DEFAULTS.passSent;
        const readings = [];
        const warmed = async () => {
            for (;;) {
                if (gone())
                    throw new GaveUp('ended');
                const now = Date.now(), c = await counts();
                readings.push({ at: now, counts: c });
                let from;
                for (const r of readings)
                    if (now - r.at >= n.keepUpMs)
                        from = r;
                const stretch = from && sampleBetween(from.counts, c);
                if (stretch && stretch.captured > 0)
                    best = Math.max(best ?? 0, sentShareOf(stretch));
                if (stretch && now - firstAt >= n.warmupMs && keepsUp(stretch, passSent))
                    return c;
                if (Date.now() + n.pollMs > lastStart)
                    return null;
                await step(sleep(n.pollMs));
            }
        };
        const first = await warmed();
        if (!first)
            return gaveUp('slow-start');
        fitting = false;
        await step(sleep(n.windowMs / 2));
        const middle = await counts();
        await step(sleep(n.windowMs / 2));
        const last = await counts();
        if (gone())
            return gaveUp('ended');
        return { ...judgeEncoder(codec, wantHardware, { ...sampleBetween(first, last), late: sampleBetween(middle, last) }, options.tune, n), height,
            warmup: warmup() };
    }
    catch (e) {
        return gaveUp(e instanceof GaveUp ? e.message : 'failed');
    }
    finally {
        try {
            clone?.stop();
        }
        catch { }
        try {
            a?.close();
        }
        catch { }
        try {
            b?.close();
        }
        catch { }
    }
}
let gpuName = null;
export function graphicsAdapter() {
    gpuName ?? (gpuName = (async () => {
        try {
            const gpu = globalThis.navigator?.gpu;
            if (!gpu)
                return undefined;
            const adapter = await Promise.race([gpu.requestAdapter(), sleep(300).then(() => null)]);
            const name = [adapter?.info?.vendor, adapter?.info?.architecture].filter(Boolean).join(' ').trim();
            return name || undefined;
        }
        catch {
            return undefined;
        }
    })().then((name) => {
        rememberAdapter(name);
        return name;
    }));
    return gpuName;
}
export const MESH_CAMERA_SWITCHES = 4;
const round = (n, places = 3) => n === null || !Number.isFinite(n) ? null : Math.round(n * 10 ** places) / 10 ** places;
export function meshCameraReport(choice, switches = []) {
    const last = switches.slice(-MESH_CAMERA_SWITCHES);
    return {
        codec: choice.codec,
        source: last.length && last[last.length - 1].to === choice.codec ? 'switch' : choice.source,
        checkMs: Math.round(choice.checkMs),
        tests: choice.tests.slice(0, 5).map((t) => ({ ...t, result: t.result === 'unsure' ? 'error' : t.result,
            msPerFrame: round(t.msPerFrame, 1), sentShare: round(t.sentShare, 2), cpuShare: round(t.cpuShare, 2) })),
        switches: last.map((s) => ({ ...s }))
    };
}
export function reportMeshCamera(room, report) {
    try {
        room?.reportMeshCamera?.(report);
    }
    catch { }
}
let running = 0;
const listeners = new Set();
export function cameraCheckRunning() {
    return running > 0;
}
export function onCameraCheck(listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}
const announce = () => listeners.forEach((listener) => {
    try {
        listener(running > 0);
    }
    catch { }
});
export function todaysCameraChoice(caps, agent, options = {}) {
    return roomCallChoice(caps, agent, { ...options, call: false, avoid: undefined });
}
export async function checkedCameraChoice(track, caps, agent, given = {}) {
    const started = Date.now();
    const today = () => ({ ...todaysCameraChoice(caps, agent, given), checked: [], source: 'default', checkMs: Date.now() - started, tests: [] });
    const gone = () => !track || track.readyState === 'ended' || !!given.stop?.();
    if (gone() || given.encrypted || uncheckedBrowser(agent) || given.policy?.check !== true)
        return today();
    const options = { ...given, call: true };
    const tune = cameraTune(options.policy);
    const hardware = hardwareFromCaps(caps);
    const tests = [];
    const records = cameraCodecRecords();
    for (const codec of Object.keys(records)) {
        const record = cameraCodecRecord(codec, agent, Date.now(), tune);
        if (!record)
            continue;
        tests.push({ codec, hardware: encodesInHardware(codec, agent, hardware, options), result: record.result, msPerFrame: record.msPerFrame,
            sentShare: record.sentShare, cpuShare: record.cpuShare, cached: true, at: record.at, ...(typeof record.height === 'number' ? { height: record.height } : {}) });
    }
    const unchecked = () => ({ ...today(), source: tests.length ? 'memory' : 'default', tests });
    if (options.live)
        return { ...roomCallChoice(caps, agent, options), checked: [], source: tests.length ? 'memory' : 'default', checkMs: Date.now() - started, tests };
    let spinning = false;
    if (options.gpu === undefined && rulesNeedGpu(cameraRules(options.policy), cameraEnvironment(agent))) {
        spinning = true;
        running++;
        announce();
        options.gpu = (await graphicsAdapter()) ?? null;
    }
    const unspin = () => {
        if (!spinning)
            return;
        spinning = false;
        running--;
        announce();
    };
    if (gone()) {
        unspin();
        return today();
    }
    if (!options.move && cameraRuleOrder(agent, options) === null) {
        unspin();
        return today();
    }
    const order = cameraCodecOrder(agent, hardware, options);
    const ruleFirst = cameraRuleOrder(agent, options) !== null && order[0] !== 'vp8' && !encodesInHardware(order[0], agent, hardware, options);
    const checked = [];
    const choice = (codec, source, height) => {
        const encoded = encodesInHardware(codec, agent, hardware, options);
        return {
            codec,
            hardware: encoded,
            backup: options.encrypted ? null : backupFor(codec, options.policy),
            height: height ?? choiceHeight(codec, encoded, agent, options),
            checked,
            source: checked.length ? 'check' : source,
            checkMs: Date.now() - started,
            tests
        };
    };
    const measure = options.measure ?? measureCameraEncoder;
    const deadline = started + (options.budgetMs ?? tune.checkMs);
    const settings = options.policy?.settings ?? null;
    const checkNos = checkNumbers(settings);
    const measureMinMs = checkNos.warmupMs + checkNos.windowMs + 300;
    let lines = options.height ?? 0;
    try {
        lines || (lines = track.getSettings().height ?? 0);
    }
    catch { }
    if (!spinning) {
        running++;
        announce();
    }
    try {
        for (const [i, codec] of order.entries()) {
            const inHardware = encodesInHardware(codec, agent, hardware, options);
            const needs = codec !== 'vp8' && (inHardware ? codec === 'h264' || codec === 'h265' : true);
            if (!needs)
                return choice(codec, tests.length ? 'memory' : 'default');
            const layered = codec === 'vp9' && !inHardware;
            const top = layered ? Math.min(VP9_TOP_HEIGHT, lines || CAMERA_STEP_DOWN_HEIGHT) : 0;
            const finding = cameraFinding(codec, agent, Date.now(), tune);
            const found = finding?.result;
            const passedLower = layered && found === 'pass' && (finding?.height ?? CAMERA_STEP_DOWN_HEIGHT) < top;
            if (found === 'pass' && !passedLower)
                return choice(codec, 'memory');
            if (found === 'cpu' && layered && (finding?.height ?? CAMERA_STEP_DOWN_HEIGHT) > CAMERA_STEP_DOWN_HEIGHT)
                return choice(codec, 'memory', CAMERA_STEP_DOWN_HEIGHT);
            if (found === 'unsure')
                return { ...unchecked(), source: 'memory' };
            const onlyMeasured = i === 0 && ruleFirst;
            if (deadline - Date.now() < measureMinMs) {
                return onlyMeasured && !passedLower ? unchecked() : choice(codec, passedLower ? 'memory' : 'default');
            }
            const verdict = await measure(track, codec, inHardware, { height: options.height, ...(layered ? { maxHeight: VP9_TOP_HEIGHT } : {}),
                mesh: options.h265, until: deadline, tune, stop: given.stop, numbers: checkNos, settings });
            if (gone())
                return unchecked();
            const at = verdict.height ?? CAMERA_STEP_DOWN_HEIGHT;
            checked.push(verdict);
            tests.push({ codec, hardware: inHardware, result: verdict.result ?? 'error', msPerFrame: verdict.msPerFrame, sentShare: verdict.sentShare,
                cpuShare: verdict.cpuShare, cached: false, at: Date.now(), ...(layered && verdict.height ? { height: verdict.height } : {}) });
            const gpu = knownAdapter();
            const numbers = { msPerFrame: verdict.msPerFrame, sentShare: verdict.sentShare, cpuShare: verdict.cpuShare, ...(gpu ? { gpu } : {}) };
            if (verdict.result === null) {
                if (passedLower)
                    return choice(codec, 'check');
                rememberCameraCodec(codec, { result: 'unsure', msPerFrame: null, sentShare: null, cpuShare: null, ...(gpu ? { gpu } : {}) }, agent);
                return onlyMeasured ? { ...unchecked(), checked, source: 'check' } : choice(codec, 'default');
            }
            if (layered && verdict.result === 'cpu' && at > CAMERA_STEP_DOWN_HEIGHT && (passedLower || fitsLower(verdict, CAMERA_STEP_DOWN_HEIGHT, tune, checkNos.headroom))) {
                rememberCameraCodec(codec, { result: 'cpu', ...numbers, height: at }, agent);
                return choice(codec, 'check', CAMERA_STEP_DOWN_HEIGHT);
            }
            rememberCameraCodec(codec, { result: verdict.result, ...numbers,
                ...(layered ? { height: verdict.result === 'cpu' ? CAMERA_STEP_DOWN_HEIGHT : at } : {}) }, agent);
            if (verdict.result === 'pass')
                return choice(codec, 'check', layered ? at : undefined);
        }
        return choice('vp8', 'default');
    }
    catch {
        return unchecked();
    }
    finally {
        running--;
        announce();
    }
}
