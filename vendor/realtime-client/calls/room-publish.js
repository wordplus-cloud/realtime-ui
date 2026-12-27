const CAMERA_CODECS = ['h265', 'h264', 'vp8', 'vp9', 'av1'];
export const CHROMIUM_H264_ENCODE = 'video/H264;profile-level-id=42002a;packetization-mode=1';
export function settingNumber(settings, key, fallback) {
    const v = settings?.get(key);
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
export function settingFlag(settings, key, fallback) {
    const v = settings?.get(key);
    return typeof v === 'boolean' ? v : fallback;
}
export function settingWord(settings, key, fallback) {
    const v = settings?.get(key);
    return typeof v === 'string' && v ? v : fallback;
}
export function callPolicy(codecPolicy, settings) {
    if (!settings || !(settings.rev >= 0))
        return codecPolicy ?? null;
    const policy = { settings };
    const list = (key) => {
        const v = settings.has(key) ? settings.get(key) : null;
        return Array.isArray(v) && v.length ? v.filter((x) => typeof x === 'string') : undefined;
    };
    const camera = list('camera.codecs'), screen = list('screen.codecs');
    if (camera)
        policy.camera = camera;
    if (screen)
        policy.screen = screen;
    if (settings.has('camera.backup'))
        policy.backup = settingWord(settings, 'camera.backup', 'vp8');
    policy.check = settingFlag(settings, 'check.enabled', true);
    policy.adapt = settingFlag(settings, 'adapt.enabled', true);
    if (settings.has('camera.codecRules')) {
        const rules = settings.get('camera.codecRules');
        if (Array.isArray(rules))
            policy.rules = rules;
    }
    const tune = {};
    for (const name of Object.keys(CAMERA_TUNE_DEFAULTS)) {
        if (settings.has('tune.' + name))
            tune[name] = settingNumber(settings, 'tune.' + name, CAMERA_TUNE_DEFAULTS[name]);
    }
    if (Object.keys(tune).length)
        policy.tune = tune;
    return policy;
}
export const CAMERA_TUNE_DEFAULTS = Object.freeze({
    checkMs: 4000,
    passSent: 0.8,
    passCpu: 0.5,
    passEncode: 0.6,
    dropWatchS: 30,
    cpuWatchS: 20,
    cpuShare: 0.5,
    switchesMax: 2,
    switchGapS: 120,
    warmupS: 30,
    failsafeS: 10,
    republishTimeoutS: 8,
    rememberPassDays: 30,
    rememberDropsDays: 30,
    rememberCpuDays: 7,
    forgetBefore: 0
});
export const CAMERA_TUNE_RANGES = Object.freeze({
    checkMs: [2000, 5000],
    passSent: [0.3, 1],
    passCpu: [0, 1],
    passEncode: [0.1, 1],
    dropWatchS: [10, 120],
    cpuWatchS: [10, 120],
    cpuShare: [0.1, 1],
    switchesMax: [0, 3],
    switchGapS: [30, 1800],
    warmupS: [10, 300],
    failsafeS: [3, 30],
    republishTimeoutS: [3, 30],
    rememberPassDays: [0, 90],
    rememberDropsDays: [0, 90],
    rememberCpuDays: [0, 90],
    forgetBefore: [0, 2 ** 52]
});
export function cameraTune(policy, now = Date.now()) {
    const given = (policy?.tune && typeof policy.tune === 'object' ? policy.tune : {});
    const out = { ...CAMERA_TUNE_DEFAULTS };
    for (const key of Object.keys(CAMERA_TUNE_DEFAULTS)) {
        const value = given[key];
        if (typeof value !== 'number' || !Number.isFinite(value))
            continue;
        const [min, max] = CAMERA_TUNE_RANGES[key];
        const held = Math.min(max, Math.max(min, value));
        out[key] = key === 'switchesMax' ? Math.round(held) : held;
    }
    if (out.forgetBefore > now)
        out.forgetBefore = 0;
    return out;
}
const DAY_MS = 24 * 3600 * 1000;
export const DEFAULT_CAMERA_RULES = Object.freeze([
    { os: 'windows', camera: ['h264:hw', 'vp9', 'vp8'] },
    { os: 'linux', camera: ['vp9', 'h264:hw', 'vp8'] }
]);
export function cameraRules(policy) {
    if (!policy || !Object.prototype.hasOwnProperty.call(policy, 'rules'))
        return DEFAULT_CAMERA_RULES;
    return Array.isArray(policy.rules) ? policy.rules : [];
}
export function gpuMaker(adapter) {
    const name = String(adapter ?? '').toLowerCase().trim();
    if (!name)
        return 'unknown';
    if (/\bamd\b|radeon|\bati\b/.test(name))
        return 'amd';
    if (/nvidia|geforce|quadro/.test(name))
        return 'nvidia';
    if (/intel/.test(name))
        return 'intel';
    if (/apple/.test(name))
        return 'apple';
    if (/qualcomm|adreno/.test(name))
        return 'qualcomm';
    if (/\bmali\b|\barm\b/.test(name))
        return 'arm';
    return 'other';
}
export function cameraEnvironment(agent, adapter) {
    const a = String(agent ?? '');
    const android = /android/i.test(a);
    const os = /iphone|ipad|ipod/i.test(a) ? 'ios'
        : android ? 'android'
            : /windows nt/i.test(a) ? 'windows'
                : /macintosh|mac os x/i.test(a) ? 'mac'
                    : /linux|cros|x11/i.test(a) ? 'linux'
                        : null;
    const browser = /edg(e|a|ios)?\//i.test(a) ? 'edge'
        : /opr\/|opera/i.test(a) ? 'opera'
            : /firefox\/|fxios\//i.test(a) ? 'firefox'
                : /chrome\/|crios\/|chromium\//i.test(a) ? 'chrome'
                    : /safari\//i.test(a) ? 'safari'
                        : null;
    const device = /ipad|tablet/i.test(a) || (android && !/mobile/i.test(a)) ? 'tablet'
        : /iphone|ipod|mobile/i.test(a) ? 'phone'
            : 'desktop';
    return { os, browser, device, gpu: gpuMaker(adapter) };
}
export function cameraRuleFor(rules, env) {
    for (const rule of rules) {
        if (!rule || typeof rule !== 'object' || !Array.isArray(rule.camera) || !rule.camera.length)
            continue;
        if (rule.os !== undefined && rule.os !== env.os)
            continue;
        if (rule.browser !== undefined && rule.browser !== env.browser)
            continue;
        if (rule.device !== undefined && rule.device !== env.device)
            continue;
        if (rule.gpu !== undefined && rule.gpu !== env.gpu)
            continue;
        return rule;
    }
    return null;
}
let adapterName;
export function rememberAdapter(name) {
    adapterName = name ?? null;
}
export function knownAdapter() {
    return adapterName;
}
export function rulesNeedGpu(rules, env) {
    return rules.some((r) => !!r && typeof r === 'object' && r.gpu !== undefined
        && (!env || ((r.os === undefined || r.os === env.os) && (r.browser === undefined || r.browser === env.browser)
            && (r.device === undefined || r.device === env.device))));
}
export const HARDWARE_DROPS_KEY = 'wordplus-rtc:hardware-drops';
export const HARDWARE_DROPS_FOR_MS = 30 * 24 * 3600 * 1000;
export const CAMERA_CODECS_KEY = 'wordplus-rtc:camera-codecs';
export const CAMERA_CODEC_KEEP_MS = {
    pass: HARDWARE_DROPS_FOR_MS,
    drops: HARDWARE_DROPS_FOR_MS,
    cpu: 7 * 24 * 3600 * 1000,
    unsure: 24 * 3600 * 1000
};
const userAgent = () => typeof navigator !== 'undefined' ? navigator.userAgent : '';
export function cameraCodecRecords() {
    try {
        const read = JSON.parse(globalThis.localStorage?.getItem(CAMERA_CODECS_KEY) ?? '{}');
        return read && typeof read === 'object' ? read : {};
    }
    catch {
        return {};
    }
}
const keepOf = (tune) => ({
    pass: tune.rememberPassDays * DAY_MS,
    drops: tune.rememberDropsDays * DAY_MS,
    cpu: tune.rememberCpuDays * DAY_MS,
    unsure: CAMERA_CODEC_KEEP_MS.unsure
});
export function cameraCodecRecord(codec, agent = userAgent(), now = Date.now(), tune) {
    const record = cameraCodecRecords()[codec];
    if (!record || typeof record !== 'object' || typeof record.at !== 'number')
        return null;
    const keep = (tune ? keepOf(tune) : CAMERA_CODEC_KEEP_MS)[record.result];
    if (keep === undefined || now - record.at < 0 || now - record.at >= keep)
        return null;
    if (tune && record.at < tune.forgetBefore)
        return null;
    if (record.browserMajor !== browserVersion(agent))
        return null;
    return record;
}
export function rememberCameraCodec(codec, record, agent = userAgent()) {
    try {
        const storage = globalThis.localStorage;
        if (!storage)
            return;
        const records = cameraCodecRecords();
        records[codec] = { ...record, at: record.at ?? Date.now(), browserMajor: record.browserMajor ?? browserVersion(agent) };
        storage.setItem(CAMERA_CODECS_KEY, JSON.stringify(records));
    }
    catch { }
}
function droppedTimes(now, keep, forgetBefore) {
    const times = {};
    try {
        const seen = JSON.parse(globalThis.localStorage?.getItem(HARDWARE_DROPS_KEY) ?? '{}');
        for (const c of CAMERA_CODECS) {
            const at = seen?.[c];
            if (c !== 'vp8' && typeof at === 'number' && now - at >= 0 && now - at < keep && at >= forgetBefore)
                times[c] = at;
        }
    }
    catch { }
    return times;
}
function droppedList(now, keep, forgetBefore) {
    return Object.keys(droppedTimes(now, keep, forgetBefore));
}
export function cameraFinding(codec, agent = userAgent(), now = Date.now(), tune = CAMERA_TUNE_DEFAULTS) {
    const record = cameraCodecRecord(codec, agent, now, tune);
    const dropped = droppedTimes(now, tune.rememberDropsDays * DAY_MS, tune.forgetBefore)[codec];
    if (dropped !== undefined && (!record || dropped > record.at))
        return { result: 'drops', at: dropped };
    return record ? { result: record.result, at: record.at, ...(typeof record.height === 'number' ? { height: record.height } : {}) } : null;
}
export const VP9_TOP_HEIGHT = 1080;
export const CAMERA_STEP_DOWN_HEIGHT = 720;
const heightOf = (finding) => finding?.height ?? CAMERA_STEP_DOWN_HEIGHT;
const tooHeavy = (finding) => finding?.result === 'cpu' && heightOf(finding) <= CAMERA_STEP_DOWN_HEIGHT;
export function vp9Height(agent = userAgent(), now = Date.now(), tune = CAMERA_TUNE_DEFAULTS) {
    const found = cameraFinding('vp9', agent, now, tune);
    if (found?.result === 'pass')
        return Math.min(VP9_TOP_HEIGHT, Math.max(CAMERA_STEP_DOWN_HEIGHT, heightOf(found)));
    return CAMERA_STEP_DOWN_HEIGHT;
}
export function droppedHardwareCodecs(now = Date.now()) {
    return droppedList(now, HARDWARE_DROPS_FOR_MS, 0);
}
export function droppedCameraCodecs(now = Date.now(), agent = userAgent(), tune = CAMERA_TUNE_DEFAULTS) {
    return CAMERA_CODECS.filter((c) => c !== 'vp8' && cameraFinding(c, agent, now, tune)?.result === 'drops');
}
export function rememberDroppedHardware(codec, now = Date.now(), numbers) {
    if (codec === 'vp8')
        return;
    if (numbers) {
        rememberCameraCodec(codec, { result: 'drops', msPerFrame: numbers.msPerFrame ?? null, sentShare: numbers.sentShare ?? null,
            cpuShare: numbers.cpuShare ?? null, ...(numbers.gpu ? { gpu: numbers.gpu } : {}), at: now });
    }
    try {
        const storage = globalThis.localStorage;
        if (!storage)
            return;
        let seen = {};
        try {
            const read = JSON.parse(storage.getItem(HARDWARE_DROPS_KEY) ?? '{}');
            if (read && typeof read === 'object')
                seen = read;
        }
        catch { }
        seen[codec] = now;
        storage.setItem(HARDWARE_DROPS_KEY, JSON.stringify(seen));
    }
    catch { }
}
export function heavySoftwareCodecs(agent = userAgent(), now = Date.now(), tune) {
    return CAMERA_CODECS.filter((c) => c !== 'vp8' && tooHeavy(cameraFinding(c, agent, now, tune)));
}
export function cameraCheckPassed(codec, agent = userAgent(), now = Date.now(), tune) {
    const found = cameraFinding(codec, agent, now, tune);
    return found?.result === 'pass' || (found?.result === 'cpu' && !tooHeavy(found));
}
export function browserVersion(agent) {
    for (const [name, pattern] of [['edg', /edg\/(\d+)/i], ['opr', /opr\/(\d+)/i], ['chrome', /chrome\/(\d+)/i], ['firefox', /firefox\/(\d+)/i], ['safari', /version\/(\d+).*safari/i]]) {
        const m = pattern.exec(agent);
        if (m)
            return name + m[1];
    }
    return 'other';
}
export function windowsDesktopChromium(agent) {
    return /windows nt/i.test(agent) && /chrome\/|edg\//i.test(agent) && !FIREFOX.test(agent) && !/mobile|android|tablet/i.test(agent);
}
const FIREFOX = /firefox\/|fxios\//i;
const IOS = /iphone|ipad|ipod/i;
const SAFARI = /^((?!chrome|chromium|crios|edg|opr|android|firefox|fxios).)*safari/i;
const isWebKit = (agent) => IOS.test(agent) || SAFARI.test(agent);
export function uncheckedBrowser(agent) {
    return isWebKit(agent) || FIREFOX.test(agent);
}
export const H265_FIRST = false;
export const DEFAULT_CAMERA_POLICY = H265_FIRST ? ['h265:hw', 'h264:hw', 'vp8'] : ['h264:hw', 'vp8'];
export const DEFAULT_SCREEN_POLICY = ['h264:hw', 'vp8'];
function inHardware(codec, agent, hardware, options) {
    if (codec === 'h264' && isWebKit(agent) && hardware.encodes?.h264 !== false)
        return true;
    if (codec === 'h264' && options.h265 && hardware.h264Baseline === true)
        return true;
    return codec !== 'vp8' && hardware[codec] === true;
}
function sends(codec, agent, hardware, options) {
    const probed = hardware.encodes?.[codec];
    const webkit = isWebKit(agent);
    if (codec !== 'vp8' && hardware.sendable && !hardware.sendable.includes(codec))
        return false;
    switch (codec) {
        case 'vp8':
            return true;
        case 'h264':
            return inHardware('h264', agent, hardware, options) || probed !== false;
        case 'h265':
            return !!options.h265 && (inHardware('h265', agent, hardware, options) || probed === true);
        case 'vp9':
            return !webkit && (inHardware('vp9', agent, hardware, options) || probed === true);
        case 'av1':
            return !webkit && (inHardware('av1', agent, hardware, options) || probed === true);
    }
}
function codecsOf(list, agent, hardware, options) {
    if (options.encrypted || FIREFOX.test(agent))
        return ['vp8'];
    const avoid = options.avoid ?? [];
    const out = [];
    for (const entry of list) {
        const [name, condition] = String(entry).toLowerCase().trim().split(':');
        const codec = CAMERA_CODECS.find((c) => c === name);
        if (!codec || out.includes(codec))
            continue;
        if (codec !== 'vp8' && avoid.includes(codec))
            continue;
        if (!sends(codec, agent, hardware, options))
            continue;
        if (condition === 'hw' && codec !== 'vp8' && !inHardware(codec, agent, hardware, options))
            continue;
        out.push(codec);
    }
    if (!out.includes('vp8'))
        out.push('vp8');
    return out;
}
function pickCodec(list, agent, hardware, options) {
    return codecsOf(list, agent, hardware, options)[0];
}
const nameOf = (entry) => String(entry).toLowerCase().trim().split(':')[0];
const cameraList = (options) => {
    if (options.policy?.camera?.length)
        return options.policy.camera;
    const list = [...DEFAULT_CAMERA_POLICY];
    if (legacyCamera(options) || !options.h265 || list.some((e) => nameOf(e) === 'vp9'))
        return list;
    const at = list.findIndex((e) => nameOf(e) === 'vp8');
    list.splice(at < 0 ? list.length : at, 0, 'vp9');
    return list;
};
export function cameraRuleOrder(agent, options = {}, builtIn = DEFAULT_CAMERA_RULES) {
    if (legacyCamera(options) || options.encrypted)
        return null;
    const policy = options.policy ?? null;
    const own = !!policy && Object.prototype.hasOwnProperty.call(policy, 'rules');
    if (!own && !cameraList(options).some((e) => nameOf(e) === 'vp9'))
        return null;
    const rule = cameraRuleFor(own ? cameraRules(policy) : builtIn, cameraEnvironment(agent, options.gpu !== undefined ? options.gpu : adapterName));
    return rule ? rule.camera : null;
}
export const DEFAULT_SCREEN_RULES = Object.freeze([
    { os: 'windows', camera: ['vp9', 'h264:hw', 'vp8'] },
    { os: 'linux', camera: ['vp9', 'h264:hw', 'vp8'] }
]);
export function legacyCamera(options = {}) {
    return !options.call || options.policy?.check !== true;
}
const avoidOf = (agent, options) => {
    if (options.avoid)
        return options.avoid;
    if (legacyCamera(options))
        return droppedHardwareCodecs();
    const tune = cameraTune(options.policy), now = Date.now();
    return [...droppedCameraCodecs(now, agent, tune), ...heavySoftwareCodecs(agent, now, tune)];
};
export function cameraCodecOrder(agent, hardware, options = {}) {
    const opts = { ...options, avoid: avoidOf(agent, options) };
    return codecsOf(cameraRuleOrder(agent, options) ?? cameraList(options), agent, hardware, opts);
}
export function cameraCodecFor(agent, hardware, options = {}) {
    const opts = { ...options, avoid: avoidOf(agent, options) };
    if (legacyCamera(options))
        return pickCodec(cameraList(options), agent, hardware, opts);
    const ruled = cameraRuleOrder(agent, options);
    if (ruled) {
        const first = codecsOf(ruled, agent, hardware, opts)[0];
        if (first === 'vp8' || inHardware(first, agent, hardware, options) || cameraCheckPassed(first, agent, Date.now(), cameraTune(options.policy)))
            return first;
    }
    return pickCodec(cameraList(options), agent, hardware, opts);
}
export function encodesInHardware(codec, agent, hardware, options = {}) {
    return inHardware(codec, agent, hardware, options);
}
export function screenCodecOrder(agent, hardware, options = {}) {
    if (options.policy?.screen?.length)
        return codecsOf(options.policy.screen, agent, hardware, options);
    const ruled = cameraRuleOrder(agent, { ...options, gpu: null }, DEFAULT_SCREEN_RULES);
    if (ruled)
        return codecsOf(ruled, agent, hardware, { ...options, avoid: avoidOf(agent, options) });
    return codecsOf(DEFAULT_SCREEN_POLICY, agent, hardware, options);
}
export function screenCodecFor(agent, hardware, options = {}) {
    return screenCodecOrder(agent, hardware, options)[0];
}
export function hardwareFromCaps(caps, sendable = webrtcSendable()) {
    const enc = (family) => caps?.families[family]?.enc;
    const hw = (family) => !!(enc(family)?.ok && enc(family)?.hw);
    const ok = (family) => {
        const e = enc(family);
        return e && typeof e.ok === 'boolean' ? e.ok : null;
    };
    return {
        h264: hw('video/H264'), h265: hw('video/H265'), vp9: hw('video/VP9'), av1: hw('video/AV1'),
        h264Baseline: caps?.h264Baseline ?? null,
        encodes: { h264: ok('video/H264'), h265: ok('video/H265'), vp9: ok('video/VP9'), av1: ok('video/AV1') },
        sendable
    };
}
function webrtcSendable() {
    try {
        const sender = globalThis.RTCRtpSender;
        const codecs = sender?.getCapabilities?.('video')?.codecs;
        if (!codecs)
            return null;
        const names = codecs.map((c) => c.mimeType.toLowerCase().replace('video/', ''));
        return CAMERA_CODECS.filter((c) => names.includes(c));
    }
    catch {
        return null;
    }
}
export function roomCallCodec(caps, agent, options = {}) {
    return cameraCodecFor(agent, hardwareFromCaps(caps), options);
}
export function choiceHeight(codec, hardware, agent, options = {}) {
    const settings = options.policy?.settings;
    if (codec !== 'vp9' || hardware || legacyCamera(options) || options.encrypted)
        return cameraMaxHeight(codec, hardware, settings);
    if (!settingFlag(settings, 'camera.vp9FullHdAfterCheck', true))
        return cameraMaxHeight(codec, false, settings);
    return Math.min(vp9Height(agent, Date.now(), cameraTune(options.policy)), Math.max(cameraMaxHeight(codec, true, settings), CAMERA_STEP_DOWN_HEIGHT));
}
export function roomCallChoice(caps, agent, options = {}) {
    const hardware = hardwareFromCaps(caps);
    const codec = cameraCodecFor(agent, hardware, options);
    const encoded = inHardware(codec, agent, hardware, options);
    return { codec, hardware: encoded, backup: options.encrypted ? null : backupFor(codec, options.policy), height: choiceHeight(codec, encoded, agent, options) };
}
export function backupFor(codec, policy) {
    if (codec === 'vp8')
        return null;
    return String(policy?.backup ?? '').toLowerCase() === 'h264' && codec !== 'h264' ? 'h264' : 'vp8';
}
export function cameraPublish(codec, height, backupCodec, settings) {
    if (height < 720)
        return null;
    const full = height >= 1080;
    const size = full ? '1080' : '720';
    const fps = Math.round(settingNumber(settings, 'camera.fps', 30));
    const top = (name, fallback) => ({
        maxBitrate: Math.round(settingNumber(settings, `camera.topKbps.${name}.${size}`, fallback / 1000) * 1000),
        maxFramerate: fps
    });
    const tops = {
        h265: top('h265', full ? H265_TOP_1080 : H265_TOP_720),
        h264: top('h264', full ? 3500000 : 1800000),
        vp8: top('vp8', full ? 4000000 : 2000000),
        vp9: top('vp9', full ? 2800000 : 1400000),
        av1: top('av1', full ? 2400000 : 1200000)
    };
    const behind = codec === 'vp8' ? null : backupCodec === undefined ? 'vp8' : backupCodec === 'h264' && codec === 'h264' ? 'vp8' : backupCodec;
    return {
        codec,
        top: tops[codec],
        layers: ladderOf(settings, size),
        ...(codec === 'vp9' || codec === 'av1' ? { scalabilityMode: settingWord(settings, 'camera.svcMode', 'L3T3_KEY') } : {}),
        backup: behind ? tops[behind] : null,
        backupCodec: behind
    };
}
function ladderOf(settings, size) {
    const fallback = size === '1080' ? [
        { width: 480, height: 270, bitrate: 400000, fps: 30 },
        { width: 960, height: 540, bitrate: 1200000, fps: 30 }
    ] : [
        { width: 320, height: 180, bitrate: 200000, fps: 30 },
        { width: 640, height: 360, bitrate: 600000, fps: 30 }
    ];
    const given = settings?.has('camera.ladder.' + size) ? settings.get('camera.ladder.' + size) : null;
    if (!Array.isArray(given) || !given.length)
        return fallback;
    const top = size === '1080' ? 1080 : 720;
    const layers = given
        .filter((l) => !!l && [l.h, l.kbps, l.fps].every((n) => typeof n === 'number' && Number.isFinite(n)))
        .filter((l) => l.h < top)
        .map((l) => ({ width: evenOf(l.h * 16 / 9), height: Math.round(l.h), bitrate: Math.round(l.kbps * 1000), fps: Math.round(l.fps) }));
    return layers.length ? layers : fallback;
}
export function cameraMaxHeight(codec, hardware, settings) {
    return (hardware ?? (codec === 'h264' || codec === 'h265'))
        ? Math.round(settingNumber(settings, 'camera.maxHeight.hw', 1080))
        : Math.round(settingNumber(settings, 'camera.maxHeight.sw', 720));
}
export async function fitCameraTrack(track, codec, hardware, maxHeight, settings) {
    const { width, height } = cameraSize(track);
    const max = maxHeight && maxHeight > 0 ? maxHeight : cameraMaxHeight(codec, hardware, settings);
    if (height > max) {
        let constraints;
        try {
            constraints = { ...track.getConstraints(), height: { ideal: max } };
            if (width)
                constraints.width = { ideal: evenOf(width * max / height) };
            else
                delete constraints.width;
        }
        catch {
        }
        if (constraints)
            await applyWithin(track, constraints);
    }
    await fasterCameraMode(track, settings);
    return cameraSize(track).height;
}
const FIT_TIMEOUT_MS = 2000;
const evenOf = (n) => 2 * Math.round(n / 2);
const cameraSize = (track) => {
    try {
        const { width = 0, height = 0 } = track.getSettings();
        return { width, height };
    }
    catch {
        return { width: 0, height: 0 };
    }
};
async function applyWithin(track, constraints) {
    let timer;
    try {
        await Promise.race([
            track.applyConstraints(constraints),
            new Promise((resolve) => { timer = setTimeout(resolve, FIT_TIMEOUT_MS); })
        ]);
    }
    catch {
    }
    finally {
        clearTimeout(timer);
    }
}
export const CAMERA_MIN_FPS = 24;
const CAMERA_FASTER_HEIGHTS = [720, 540, 480];
const CAMERA_FASTER_TRIES = 2;
export async function fasterCameraMode(track, settings) {
    const rate = () => {
        try {
            return track.getSettings().frameRate ?? 0;
        }
        catch {
            return 0;
        }
    };
    const minFps = settingNumber(settings, 'camera.minFps', CAMERA_MIN_FPS);
    const fps = rate();
    if (!minFps || !fps || fps >= minFps)
        return;
    const { width, height } = cameraSize(track);
    if (!height)
        return;
    let before;
    try {
        before = track.getConstraints();
    }
    catch {
        return;
    }
    const tries = CAMERA_FASTER_HEIGHTS.filter((h) => h < height).slice(0, CAMERA_FASTER_TRIES);
    if (!tries.length)
        return;
    const ideal = (c) => typeof c === 'number' ? c : c?.ideal ?? c?.exact;
    const askedW = ideal(before.width), askedH = ideal(before.height);
    const asked = askedW && askedH ? askedW / askedH : 0;
    const aspect = asked && (asked >= 1) === (width >= height) ? asked : width && height ? width / height : 0;
    for (const h of tries) {
        const constraints = { ...before, height: { ideal: h }, frameRate: { ideal: 30 } };
        if (aspect)
            constraints.width = { ideal: evenOf(h * aspect) };
        else
            delete constraints.width;
        await applyWithin(track, constraints);
        if (rate() >= minFps)
            return;
    }
    await applyWithin(track, before);
}
const H265_TOP_1080 = 2500000;
const H265_TOP_720 = 1300000;
export const UPLOAD_MOST_KBPS = 20000;
export const UPLOAD_WIDE_BPS = 5000000;
export const SCREEN_ENCODING = { maxBitrate: 10000000, maxFramerate: 30, priority: 'medium' };
export function screenEncoding(settings) {
    return {
        maxBitrate: Math.round(settingNumber(settings, 'screen.maxKbps', SCREEN_ENCODING.maxBitrate / 1000) * 1000),
        maxFramerate: Math.round(settingNumber(settings, 'screen.fps', SCREEN_ENCODING.maxFramerate)),
        priority: SCREEN_ENCODING.priority
    };
}
export const SCREEN_CONTENT_HINT = 'motion';
export const SCREEN_DEGRADATION = 'maintain-resolution';
export const SCREEN_SCALABILITY_MODE_SVC = 'L1T1';
export function screenPublish(width, height, codec = 'vp8', settings, agent = '', displaySurface) {
    const contentHint = settingWord(settings, 'screen.contentHint', SCREEN_CONTENT_HINT);
    const fromW = settingNumber(settings, 'screen.simulcastFromWidth', 1280), fromH = settingNumber(settings, 'screen.simulcastFromHeight', 640);
    if (codec === 'vp9' || codec === 'av1')
        return { codec, layer: null, simulcast: false, contentHint, scalabilityMode: SCREEN_SCALABILITY_MODE_SVC };
    const whole = { codec, layer: null, simulcast: false, contentHint };
    if (width < fromW || height < fromH)
        return whole;
    const vp8Tab = codec === 'vp8' && displaySurface === 'browser' && height === 1080 && width <= 1920
        && !settings?.has('screen.vp8Simulcast') && !settings?.has('screen.maxKbps');
    const layered = codec === 'h264' || codec === 'h265' || (codec === 'vp8' && settingFlag(settings, 'screen.vp8Simulcast', false));
    if (!layered && !vp8Tab)
        return whole;
    const layer = {
        width: Math.round(width / 2), height: Math.round(height / 2),
        bitrate: Math.round(settingNumber(settings, 'screen.lowLayerKbps', 1500) * 1000),
        fps: Math.round(settingNumber(settings, 'screen.lowLayerFps', 15))
    };
    if ((codec === 'h264' || vp8Tab) && width >= 1728 && height >= 1080 && contentHint === 'motion'
        && layer.bitrate === 1500000 && layer.fps === 15 && agent) {
        const { browser, device } = cameraEnvironment(agent);
        if (device === 'desktop' && (browser === 'chrome' || browser === 'edge' || browser === 'opera')) {
            const smallLayer = { width: Math.round(width / 4), height: Math.round(height / 4), bitrate: 350000, fps: 12 };
            if (vp8Tab)
                return { codec, layer: smallLayer, simulcast: true, contentHint, scalabilityMode: 'L1T1' };
            return { codec, layer: { ...layer, bitrate: layer.bitrate - smallLayer.bitrate }, smallLayer, simulcast: true, contentHint };
        }
    }
    return layered ? { codec, layer, simulcast: true, contentHint } : whole;
}
const TAB_MIN_FPS = 8;
export async function prepareRoomScreen(track, screen) {
    try {
        track.contentHint = screen.contentHint;
    }
    catch {
    }
    if (!screen.smallLayer && !(screen.codec === 'vp8' && screen.simulcast && screen.scalabilityMode === 'L1T1'))
        return;
    try {
        const { displaySurface, frameRate } = track.getSettings();
        if (displaySurface !== 'browser' || (frameRate !== undefined && frameRate < TAB_MIN_FPS))
            return;
        const constraints = track.getConstraints();
        const rate = constraints.frameRate;
        const fps = typeof rate === 'number' ? { ideal: rate } : rate ?? {};
        if (fps.exact !== undefined || fps.min !== undefined || (fps.max ?? TAB_MIN_FPS) < TAB_MIN_FPS
            || (fps.ideal ?? TAB_MIN_FPS) < TAB_MIN_FPS || constraints.advanced?.some(c => c.frameRate !== undefined))
            return;
        await applyWithin(track, { ...constraints, frameRate: { ...fps, min: TAB_MIN_FPS } });
    }
    catch {
    }
}
export const SCREEN_DEGRADATION_VIDEO = 'maintain-framerate';
export const DIRECT_SCREEN_CONTENT_HINT = 'detail';
export function screenVideoMode(codec, forVideo, settings) {
    const contentHint = settingWord(settings, 'screen.contentHint', SCREEN_CONTENT_HINT);
    if (forVideo)
        return { contentHint: 'motion', degradationPreference: SCREEN_DEGRADATION_VIDEO };
    const degradation = settingWord(settings, 'screen.degradation', SCREEN_DEGRADATION);
    return { contentHint, degradationPreference: (degradation === 'default' ? 'balanced' : degradation) };
}
export function directScreenMode(forVideo) {
    return forVideo
        ? { contentHint: SCREEN_CONTENT_HINT, degradationPreference: SCREEN_DEGRADATION_VIDEO }
        : { contentHint: DIRECT_SCREEN_CONTENT_HINT, degradationPreference: SCREEN_DEGRADATION };
}
export async function applyScreenVideoMode(track, options, mode) {
    try {
        track.mediaStreamTrack.contentHint = mode.contentHint;
    }
    catch (e) { }
    if (options)
        options.degradationPreference = mode.degradationPreference;
    await track.setDegradationPreference(mode.degradationPreference);
}
export function roomPixelDensity(devicePixelRatio, settings) {
    return Math.min(settingNumber(settings, 'view.pixelDensityMax', 1.5), Math.max(1, Number(devicePixelRatio) || 1));
}
export async function applyScreenSettings(track, settings, codec, forVideo = false) {
    const encoding = screenEncoding(settings);
    try {
        if (track.setMeshScreenEncoding) {
            await track.setMeshScreenEncoding(encoding);
        }
        else {
            const params = track.sender?.getParameters();
            const top = params?.encodings?.[params.encodings.length - 1];
            if (track.sender && params && top && (top.maxBitrate !== encoding.maxBitrate || top.maxFramerate !== encoding.maxFramerate)) {
                top.maxBitrate = encoding.maxBitrate;
                top.maxFramerate = encoding.maxFramerate;
                await track.sender.setParameters(params);
                await track.applyMeshCaps?.();
            }
        }
    }
    catch {
    }
    await applyScreenVideoMode(track, undefined, screenVideoMode(codec, forVideo, settings));
}
export function micPublish(settings) {
    return {
        maxBitrate: Math.round(settingNumber(settings, 'mic.kbps', 64) * 1000),
        red: settingFlag(settings, 'mic.red', true),
        dtx: settingFlag(settings, 'mic.dtx', true),
        resend: true
    };
}
export function screenAudioPublish(settings) {
    return { maxBitrate: Math.round(settingNumber(settings, 'screenAudio.kbps', 128) * 1000), forceStereo: true, dtx: false, red: false };
}
export function micCapture(settings) {
    return {
        echoCancellation: settingFlag(settings, 'mic.echoCancellation', true),
        noiseSuppression: settingFlag(settings, 'mic.noiseSuppression', true),
        autoGainControl: settingFlag(settings, 'mic.autoGainControl', true),
        voiceIsolation: settingFlag(settings, 'mic.voiceIsolation', true)
    };
}
export function cameraCapture(settings) {
    const height = Math.round(settingNumber(settings, 'camera.captureHeight', 1080));
    return { width: evenOf(height * 16 / 9), height, frameRate: Math.round(settingNumber(settings, 'camera.captureFps', 30)) };
}
export function screenCapture(settings) {
    const height = Math.round(settingNumber(settings, 'screen.captureHeight', 1080));
    return { width: evenOf(height * 16 / 9), height, frameRate: Math.round(settingNumber(settings, 'screen.captureFps', 30)) };
}
export function connectGiveUpMs(settings) {
    return Math.round(settingNumber(settings, 'connect.giveUpMs', 20000));
}
const CAMERA_PUBLISH_KEYS = /^(camera\.(codecs|codecRules|backup|ladder\.|topKbps\.|fps$|svcMode|maxHeight\.|vp9FullHdAfterCheck)|check\.|tune\.(checkMs|pass))/;
const SCREEN_PUBLISH_KEYS = /^screen\.(codecs|simulcastFrom|lowLayer|vp8Simulcast)/;
export function cameraPublishChanged(changed) {
    return changed.some((k) => CAMERA_PUBLISH_KEYS.test(k));
}
export function screenPublishChanged(changed) {
    return changed.some((k) => SCREEN_PUBLISH_KEYS.test(k));
}
export function applyNowDelayMs(identity, spreadMs = 60000) {
    let h = 0x811c9dc5;
    for (let i = 0; i < identity.length; i++) {
        h ^= identity.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h % Math.max(1, Math.round(spreadMs));
}
