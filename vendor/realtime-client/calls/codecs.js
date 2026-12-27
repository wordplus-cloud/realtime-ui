import { isFirefox, isSafari } from "./platform.js";
import { CHROMIUM_H264_ENCODE, droppedHardwareCodecs } from "./room-publish.js";
export const FAMILIES = ['video/H265', 'video/H264', 'video/VP9', 'video/VP8', 'video/AV1'];
const PROBE = {
    'video/H265': 'video/h265',
    'video/H264': 'video/h264;profile-level-id=42e02a',
    'video/VP9': 'video/vp9;profile-id=0',
    'video/VP8': 'video/vp8',
    'video/AV1': 'video/av1'
};
const TIE = {
    'video/H265': 0.5,
    'video/H264': 0.4,
    'video/VP9': 0.3,
    'video/AV1': 0.2,
    'video/VP8': 0.1
};
const SCREEN_CONTENT = {
    'video/AV1': 6,
    'video/VP9': 5,
    'video/H265': 3,
    'video/H264': 2,
    'video/VP8': 0
};
const UNKNOWN = { ok: true, hw: false, smooth: true, fast: false };
const NONE = { ok: false, hw: false, smooth: false, fast: false };
let probed = null;
export function forcedFamilies() {
    try {
        const value = window.localStorage.getItem('bm_p2p_codecs');
        if (!value)
            return null;
        const families = value.split(',').map((item) => 'video/' + item.trim().toUpperCase()).filter((item) => FAMILIES.includes(item));
        return families.length > 0 ? families : null;
    }
    catch (e) {
        return null;
    }
}
const STALE_KEY = 'bm_p2p_broken_codecs';
const BASELINE = 'video/VP8';
let broken = {};
function shortName(family) {
    return family.slice('video/'.length);
}
export function brokenCodecs() {
    return broken;
}
export function forgetBroken() {
    broken = {};
    try {
        window.localStorage.removeItem(STALE_KEY);
    }
    catch (e) { }
}
export function markBroken(family, direction) {
    if (!FAMILIES.includes(family) || family === BASELINE)
        return false;
    if ((broken[family] ?? []).includes(direction))
        return false;
    broken[family] = [...(broken[family] ?? []), direction];
    return true;
}
function withoutBroken(caps) {
    const current = brokenCodecs();
    const dropped = droppedHardwareCodecs().map((codec) => 'video/' + codec.toUpperCase());
    if (Object.keys(current).length === 0 && dropped.length === 0)
        return caps;
    const families = {};
    for (const family of Object.keys(caps.families)) {
        const pair = caps.families[family];
        const directions = current[family] ?? [];
        families[family] = {
            enc: directions.includes('enc') || dropped.includes(family) ? NONE : pair.enc,
            dec: directions.includes('dec') ? NONE : pair.dec
        };
    }
    return { families, switch: caps.switch, engine: caps.engine, ...(caps.h264Baseline === undefined ? {} : { h264Baseline: caps.h264Baseline }) };
}
function ownEngine() {
    if (isSafari())
        return 'webkit';
    if (isFirefox())
        return 'gecko';
    return 'chromium';
}
function heldBack(family, sender, receiver) {
    if (family !== 'video/H265')
        return false;
    const engines = [sender.engine, receiver ? receiver.engine : undefined];
    return engines.some((engine) => engine === 'chromium' || engine === 'gecko');
}
async function ask(kind, contentType, framerate, bitrate) {
    const capabilities = typeof navigator !== 'undefined' ? navigator.mediaCapabilities : undefined;
    if (!capabilities || typeof capabilities[kind] !== 'function')
        return null;
    try {
        return await capabilities[kind]({
            type: 'webrtc',
            video: { contentType, width: 1920, height: 1080, framerate, bitrate }
        });
    }
    catch (e) {
        return null;
    }
}
async function score(kind, family) {
    const [base, sixty] = await Promise.all([ask(kind, PROBE[family], 30, 2500000), ask(kind, PROBE[family], 60, 5000000)]);
    if (!base)
        return UNKNOWN;
    return { ok: !!base.supported, hw: !!base.powerEfficient, smooth: !!base.smooth, fast: !!sixty && !!sixty.supported && !!sixty.smooth };
}
async function canSwitch() {
    if (typeof RTCPeerConnection === 'undefined')
        return false;
    let a = null;
    let b = null;
    try {
        a = new RTCPeerConnection();
        b = new RTCPeerConnection();
        const transceiver = a.addTransceiver('video', { direction: 'sendrecv' });
        b.addTransceiver('video', { direction: 'sendrecv' });
        const offer = await a.createOffer();
        await a.setLocalDescription(offer);
        await b.setRemoteDescription(offer);
        const answer = await b.createAnswer();
        await b.setLocalDescription(answer);
        await a.setRemoteDescription(answer);
        const params = transceiver.sender.getParameters();
        const codec = (params.codecs || []).find((item) => item.mimeType.toLowerCase() !== 'video/rtx' && !/red|fec/i.test(item.mimeType));
        if (!codec || !params.encodings || params.encodings.length === 0)
            return false;
        params.encodings[0].codec = { mimeType: codec.mimeType, clockRate: codec.clockRate, sdpFmtpLine: codec.sdpFmtpLine };
        await transceiver.sender.setParameters(params);
        const after = transceiver.sender.getParameters().encodings[0].codec;
        return !!after && after.mimeType === codec.mimeType;
    }
    catch (e) {
        return false;
    }
    finally {
        try {
            a?.close();
        }
        catch (e) { }
        try {
            b?.close();
        }
        catch (e) { }
    }
}
export function probeCodecCaps() {
    if (!probed) {
        probed = (async () => {
            const families = {};
            const engine = ownEngine();
            const [baseline] = await Promise.all([
                engine === 'chromium' ? ask('encodingInfo', CHROMIUM_H264_ENCODE, 30, 2500000) : Promise.resolve(null),
                ...FAMILIES.map(async (family) => {
                    const [enc, dec] = await Promise.all([score('encodingInfo', family), score('decodingInfo', family)]);
                    families[family] = { enc, dec };
                })
            ]);
            const caps = { families, switch: await canSwitch(), engine };
            if (baseline)
                caps.h264Baseline = !!baseline.supported && !!baseline.powerEfficient;
            return caps;
        })();
    }
    return probed.then(withoutBroken);
}
export function hardwareFamilies(caps, direction) {
    return FAMILIES.filter((family) => {
        const score = caps.families[family]?.[direction];
        return !!score && score.ok && score.hw;
    }).map((family) => shortName(family).toLowerCase()).join(',');
}
function encodeScore(caps, family) {
    return caps.families[family] ? caps.families[family].enc : NONE;
}
function decodeScore(caps, family) {
    return caps.families[family] ? caps.families[family].dec : NONE;
}
export function directionScore(sender, receiver, family) {
    const enc = encodeScore(sender, family);
    const dec = receiver ? decodeScore(receiver, family) : UNKNOWN;
    if (!enc.ok || !dec.ok)
        return null;
    if (heldBack(family, sender, receiver)) {
        return (enc.smooth ? 2 : 0) + (dec.smooth ? 1 : 0) + 0.15;
    }
    return (enc.hw ? 4 : 0) + (dec.hw ? 4 : 0) + (enc.smooth ? 2 : 0) + (dec.smooth ? 1 : 0) + (TIE[family] ?? 0);
}
export function fastDirection(sender, receiver, family) {
    const enc = encodeScore(sender, family);
    const dec = receiver ? decodeScore(receiver, family) : NONE;
    return !!enc.fast && !!dec.fast;
}
export function screenDirectionScore(sender, receiver, family) {
    const enc = encodeScore(sender, family);
    const dec = receiver ? decodeScore(receiver, family) : UNKNOWN;
    if (!enc.ok || !dec.ok)
        return null;
    return (SCREEN_CONTENT[family] ?? 0) + (enc.smooth ? 2 : 0) + (dec.smooth ? 1 : 0) + (dec.hw ? 1 : 0) + (TIE[family] ?? 0);
}
function scorerFor(source) {
    return source === 'screen_share' ? screenDirectionScore : directionScore;
}
function ranked(sender, receiver, score = directionScore) {
    return FAMILIES
        .map((family) => ({ family, value: score(sender, receiver, family) }))
        .filter((item) => item.value !== null)
        .sort((a, b) => b.value - a.value)
        .map((item) => item.family);
}
export function offerOrder(own, source) {
    return forcedFamilies() ?? ranked(own, null, scorerFor(source));
}
export function answerOrder(own, peer, source) {
    const forced = forcedFamilies();
    if (forced)
        return forced;
    const score = scorerFor(source);
    if (peer && !peer.switch)
        return ranked(peer, own, score);
    return ranked(own, peer, score);
}
const ROOM_ORDER = [
    { family: 'video/AV1', codec: 'av1' },
    { family: 'video/VP9', codec: 'vp9' },
    { family: 'video/H264', codec: 'h264' },
    { family: 'video/VP8', codec: 'vp8' }
];
export function roomPublishCodec(own, encrypted) {
    if (isFirefox())
        return 'vp8';
    const usable = ROOM_ORDER.filter((item) => !(encrypted && item.codec === 'av1'));
    const hardware = usable.find((item) => {
        const score = own.families[item.family];
        return !!score && score.enc.ok && score.enc.hw;
    });
    return hardware ? hardware.codec : 'vp9';
}
export function chooseSendFamily(own, peer, negotiated, source) {
    const forced = forcedFamilies();
    const order = forced ?? ranked(own, peer, scorerFor(source));
    const available = negotiated.map((item) => item.toLowerCase());
    for (const family of order) {
        if (available.includes(family.toLowerCase()))
            return family;
    }
    return null;
}
export function familyOf(codec) {
    const match = FAMILIES.find((family) => family.toLowerCase() === codec.mimeType.toLowerCase());
    return match ?? null;
}
const PROFILE_PARAMETERS = {
    'video/h265': { key: 'profile-id', absent: '1' },
    'video/vp9': { key: 'profile-id', absent: '0' },
    'video/av1': { key: 'profile', absent: '0' }
};
function profileOf(codec, key, absent) {
    for (const part of (codec.sdpFmtpLine ?? '').split(';')) {
        const [name, value] = part.trim().split('=');
        if (name === key && value !== undefined)
            return value;
    }
    return absent;
}
export function negotiatedCodec(codecs, family, sendable) {
    const candidates = codecs.filter((codec) => codec.mimeType.toLowerCase() === family.toLowerCase());
    if (candidates.length === 0)
        return null;
    const profile = PROFILE_PARAMETERS[family.toLowerCase()];
    if (profile && sendable && sendable.length > 0) {
        const profiles = new Set(sendable
            .filter((codec) => codec.mimeType.toLowerCase() === family.toLowerCase())
            .map((codec) => profileOf(codec, profile.key, profile.absent)));
        const fits = candidates.find((codec) => profiles.has(profileOf(codec, profile.key, profile.absent)));
        if (fits)
            return fits;
    }
    return candidates.find((codec) => /packetization-mode=1/.test(codec.sdpFmtpLine ?? '')) ?? candidates[0];
}
export function sendCapabilities() {
    try {
        if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function')
            return null;
        return RTCRtpSender.getCapabilities('video')?.codecs ?? null;
    }
    catch (e) {
        return null;
    }
}
export function applyCodecPreferences(transceiver, families) {
    if (typeof transceiver.setCodecPreferences !== 'function' || typeof RTCRtpReceiver === 'undefined' || typeof RTCRtpReceiver.getCapabilities !== 'function')
        return;
    const capabilities = RTCRtpReceiver.getCapabilities('video');
    if (!capabilities || capabilities.codecs.length === 0)
        return;
    const broken = brokenCodecs();
    const sameFamily = (codec, family) => codec.mimeType.toLowerCase() === family.toLowerCase();
    const codecs = capabilities.codecs.filter((codec) => {
        const family = FAMILIES.find((item) => sameFamily(codec, item));
        return !family || !(broken[family] ?? []).includes('dec');
    });
    const preferred = families.flatMap((family) => codecs.filter((codec) => sameFamily(codec, family)));
    const others = codecs.filter((codec) => FAMILIES.some((family) => sameFamily(codec, family)) && !preferred.includes(codec));
    const rest = codecs.filter((codec) => !FAMILIES.some((family) => sameFamily(codec, family)));
    if (preferred.length === 0)
        return;
    try {
        transceiver.setCodecPreferences([...preferred, ...others, ...rest]);
    }
    catch (e) {
        console.warn('p2p codec preferences were not accepted', e);
    }
}
export function redWanted() {
    try {
        return window.localStorage.getItem('bm_p2p_red') !== '0';
    }
    catch (e) {
        return true;
    }
}
export function redOrder(codecs) {
    const red = codecs.filter((codec) => codec.mimeType.toLowerCase() === 'audio/red');
    if (red.length === 0)
        return null;
    const opus = codecs.filter((codec) => codec.mimeType.toLowerCase() === 'audio/opus');
    return [...red, ...opus, ...codecs.filter((codec) => !red.includes(codec) && !opus.includes(codec))];
}
export function applyRedPreferences(transceiver) {
    if (!redWanted() || typeof transceiver.setCodecPreferences !== 'function' || typeof RTCRtpReceiver === 'undefined' || typeof RTCRtpReceiver.getCapabilities !== 'function')
        return false;
    const ordered = redOrder(RTCRtpReceiver.getCapabilities('audio')?.codecs ?? []);
    if (!ordered)
        return false;
    try {
        transceiver.setCodecPreferences(ordered);
        return true;
    }
    catch (e) {
        console.warn('p2p audio codec preferences were not accepted', e);
        return false;
    }
}
