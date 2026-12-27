import { realtime } from "../index.js";
import { CHECK_PATH, CHOICE_KBPS, ENCODER_MOST, INGEST_IDENTITY, JOIN_PATH, LIVE_PATH, REACTION_EMOJI } from "./protocol.js";
import { avatarIn, capsIn, issuerOf } from "./grant.js";
import { pageMedia } from "./media.js";
import { chosenLayer, chunkChoice, chunkLayers, layersOf, PlaybackMonitor } from "./playback.js";
import { TROUBLE_WINDOW_MS, ViewerHold, VIEWER_HOLDS_MS } from "./hold.js";
import { cleanDelay, fillSound, ROOM_MIN_MS, ROOM_VIDEO_MS, webrtcHoldMs } from "./viewer-delay.js";
import { StreamTrace } from "./trace.js";
import { SendingReader } from "./sending.js";
import { watchSizes } from "./hung-size.js";
import { lowerLines, TALL_LOOK_MS, TallPace } from "./tall-pace.js";
import { paceLook, ScreenPace, SCREEN_LEAST_FPS, SCREEN_ROOM_FPS, SCREEN_STILL_FPS } from "./screen-pace.js";
import { openerTest, publishTest, TEST_IDENTITY, testChannel, TestFeed, TestTrack, withdrawTest } from "./test.js";
import { canRenewLink, CHUNKS, ChunkSession, notCut, stageReady } from "./chunks/session.js";
import { ChunkTrack, FIRST_CUT_MS, hasMedia, mediaOpens, SOUND_WEBM, soundType } from "./chunks/track.js";
import { ChunkHealthWatch } from "./chunks/health.js";
import { describeClient } from "./chunks/client-info.js";
import { fitOf } from "./chunks/abr.js";
import { shareLimit, shareOut, usualKbps } from "./share.js";
import { PLAYED_EVERY_MS, PLAYED_MAX_BYTES, PLAYED_MIN_MS, PLAYED_SILENT_MS } from "./protocol.js";
import { VERSION } from "../version.js";
import { backupFor, CHROMIUM_H264_ENCODE, cameraCodecFor, cameraRules, encodesInHardware, fitCameraTrack, hardwareFromCaps, roomCallChoice, screenCodecFor, screenPublish, SCREEN_CONTENT_HINT, SCREEN_DEGRADATION } from "../calls/room-publish.js";
import { checkedCameraChoice, meshCameraReport, reportMeshCamera } from "../calls/camera-check.js";
import { probeCodecCaps } from "../calls/codecs.js";
import { watchCameraEncoder } from "../calls/encoder-watch.js";
import { roomPolicy, roomSettings } from "../calls/room-settings.js";
const REFUSED_SHOWN_MS = 60000;
const COMING_SHOWN_MS = 30000;
const STREAM_SCREEN_POLICY = { screen: ['h264', 'vp8'] };
const STREAM_CAMERA_ORDER = ['h264', 'vp9', 'vp8'];
const HARDWARE_CALL_LINES = 1080;
export function streamCameraPolicy(policy, lines = 0) {
    if (!policy)
        return null;
    const settings = policy.settings;
    const taller = lines > HARDWARE_CALL_LINES && !settings?.has('camera.maxHeight.hw');
    return {
        ...policy,
        rules: cameraRules(policy).map((rule) => ({ ...rule, camera: [...STREAM_CAMERA_ORDER] })),
        ...(taller ? { settings: {
                get: (key) => (key === 'camera.maxHeight.hw' ? lines : settings?.get(key)),
                has: (key) => key === 'camera.maxHeight.hw' || !!settings?.has(key),
                rev: settings?.rev ?? -1,
                ...(settings?.applyNow !== undefined ? { applyNow: settings.applyNow } : {})
            } } : {})
    };
}
export function sourceTrack(track) {
    return track._mediaStreamTrack ?? track.mediaStreamTrack;
}
function sizesOf(media) {
    let settings = {}, able = {};
    try {
        settings = media?.getSettings?.() ?? {};
        able = media?.getCapabilities?.() ?? {};
    }
    catch (e) {
    }
    return {
        settings: { width: settings.width ?? 0, height: settings.height ?? 0, deviceId: settings.deviceId ?? '' },
        most: { width: able.width?.max ?? 0, height: able.height?.max ?? 0 }
    };
}
const PROBES = { h264: 'video/H264;profile-level-id=42e01f;packetization-mode=1', h265: 'video/H265' };
export async function cameraCodec(nav = globalThis.navigator, options = {}) {
    const agent = nav?.userAgent ?? '';
    if (/firefox\/|fxios\//i.test(agent))
        return 'vp8';
    const probe = nav?.mediaCapabilities;
    const hardware = async (contentType) => {
        if (!probe || typeof probe.encodingInfo !== 'function')
            return false;
        try {
            const info = await probe.encodingInfo({ type: 'webrtc', video: { contentType, width: 1280, height: 720, framerate: 30, bitrate: 1800000 } });
            return info.supported && !!info.powerEfficient;
        }
        catch (e) {
            return false;
        }
    };
    const webkit = /iphone|ipad|ipod/i.test(agent) || /^((?!chrome|chromium|crios|edg|opr|android|firefox|fxios).)*safari/i.test(agent);
    const [h264, h265, h264Baseline] = await Promise.all([
        webkit ? true : hardware(PROBES.h264),
        options.h265 ? hardware(PROBES.h265) : false,
        options.h265 && !webkit ? hardware(CHROMIUM_H264_ENCODE) : false
    ]);
    return cameraCodecFor(agent, { h264, h265, h264Baseline }, { h265: options.h265 });
}
const CHAT_SHARE = 'estream';
const SOCKET_EVENTS = ['connect', 'disconnect', 'connect_error'];
const WATCH_AGAIN_MS = 3000;
const LIST_EVERY_MS = 30000;
const LIST_HIDDEN_MS = 5000;
const AWAY_AFTER_MS = 2000;
const hasFarewell = (chat) => typeof chat.farewell === 'function';
export const MUSIC_BITRATE = 96000;
export const MUSIC_BITRATE_PLAIN = 128000;
const SETTINGS_TRACE_AGAIN_MS = 10 * 60000;
export function musicPublishing(stereo, red) {
    return { audioPreset: { maxBitrate: red ? MUSIC_BITRATE : MUSIC_BITRATE_PLAIN }, forceStereo: stereo, red };
}
const screenFps = () => isChromium() ? SCREEN_ROOM_FPS : SCREEN_LEAST_FPS;
const isChromium = () => /Chrome\//.test(globalThis.navigator?.userAgent ?? '');
const LINES = { '720p': 720, '1080p': 1080, '1440p': 1440, '2160p': 2160 };
const LADDER = {
    '720p standard': { cameraTop: 1800000, cameraMiddle: 1200000, screenTop: 2000000, screenMiddle: 1000000, small: 600000 },
    '1080p standard': { cameraTop: 3500000, cameraMiddle: 1800000, screenTop: 4000000, screenMiddle: 2000000, small: 600000 },
    '720p high': { cameraTop: 3500000, cameraMiddle: 2000000, screenTop: 4000000, screenMiddle: 2000000, small: 800000 },
    '1080p high': { cameraTop: 6000000, cameraMiddle: 3000000, screenTop: 7000000, screenMiddle: 3000000, small: 800000 },
    '1440p standard': { cameraTop: 7000000, cameraMiddle: 3000000, screenTop: 7000000, screenMiddle: 3000000, small: 800000 },
    '1440p high': { cameraTop: 9500000, cameraMiddle: 3000000, screenTop: 9500000, screenMiddle: 3000000, small: 800000 },
    '2160p standard': { cameraTop: 11500000, cameraMiddle: 4500000, screenTop: 11500000, screenMiddle: 4500000, small: 800000 },
    '2160p high': { cameraTop: 16500000, cameraMiddle: 6000000, screenTop: 16500000, screenMiddle: 6000000, small: 800000 }
};
const rungOf = (resolution, detail) => LADDER[`${resolution} ${detail}`];
const rowOf = (lines, quality) => {
    const row = lines > 1440 * 1.02 ? '2160p' : lines > 1080 * 1.02 ? '1440p' : '1080p';
    return LINES[row] < LINES[quality] ? row : quality;
};
const choiceBits = (resolution, detail) => CHOICE_KBPS[resolution][detail] * 1000;
export function screenTop(resolution, detail) {
    return Math.min(choiceBits(resolution, detail), rungOf(resolution, detail).screenTop);
}
const CAMERA_TOPS = {
    h264: { 720: 1800000, 1080: 3500000 },
    vp8: { 720: 2500000, 1080: 4500000 },
    h265: { 720: 1300000, 1080: 2500000 },
    vp9: { 720: 1750000, 1080: 3150000 },
    av1: { 720: 1500000, 1080: 2700000 }
};
const roundBits = (bits) => Math.round(bits / 50000) * 50000;
export function cameraLadder(resolution, detail, codec) {
    const rung = rungOf(resolution, detail);
    const at = resolution === '720p' ? 720 : 1080;
    const top = Math.min(choiceBits(resolution, detail), roundBits(rung.cameraTop * CAMERA_TOPS[codec][at] / CAMERA_TOPS.h264[at]));
    const hardware = codec === 'h264' || codec === 'h265';
    const half = resolution === '2160p' ? 1080 : 720;
    const middle = resolution === '720p'
        ? { width: 960, height: 540, bitrate: rung.cameraMiddle }
        : { width: half * 16 / 9, height: half, bitrate: hardware ? rung.cameraMiddle : roundBits(rung.cameraMiddle * CAMERA_TOPS.vp8[half] / CAMERA_TOPS.h264[half]) };
    return { top, layers: [{ width: 640, height: 360, bitrate: rung.small }, middle] };
}
function screenCapture(quality) {
    return {
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true },
        selfBrowserSurface: 'exclude',
        resolution: { width: LINES[quality] * 16 / 9, height: LINES[quality], frameRate: screenFps() }
    };
}
export async function steadyScreen(track, least = SCREEN_STILL_FPS, most = screenFps()) {
    try {
        await track.applyConstraints({ ...track.getConstraints(), frameRate: { min: least, ideal: most, max: most } });
        return true;
    }
    catch (e) {
        return false;
    }
}
const SCREEN_FIT_MS = 500;
const SCREEN_PACE_LOOKS = 2;
const SCREEN_SETTLES_MS = 1500;
function screenPublishing(lk, track, quality, detail, codec, music) {
    let settings = {};
    try {
        settings = track.mediaStreamTrack.getSettings();
    }
    catch (e) {
    }
    const lines = Math.min(settings.width ?? 0, settings.height ?? 0);
    const top = screenTop(lines > 0 ? rowOf(lines, quality) : quality, detail);
    const sized = codec === 'h264' || codec === 'h265' || codec === 'vp8';
    const layers = sized ? screenLayers(settings.width ?? 0, settings.height ?? 0, quality, detail) : [];
    const { scalabilityMode } = screenPublish(settings.width ?? 0, settings.height ?? 0, codec);
    return {
        videoCodec: codec,
        screenShareEncoding: { maxBitrate: top, maxFramerate: screenFps(), priority: 'high' },
        degradationPreference: SCREEN_DEGRADATION,
        ...musicPublishing(music.stereo, music.red),
        ...(scalabilityMode ? { scalabilityMode } : {}),
        ...(layers.length > 0
            ? { simulcast: true, screenShareSimulcastLayers: layers.map((l, i) => new lk.VideoPreset(settings.width / l.scale, settings.height / l.scale, l.bitrate, screenFps(), ...(i === 0 ? ['high'] : []))) }
            : { simulcast: false })
    };
}
export function screenLayers(width, height, quality, detail = 'standard') {
    if (width <= 0 || height < 640)
        return [];
    const row = rowOf(Math.min(width, height), quality);
    const middle = row === '2160p' ? 1080 : row !== '720p' && height > 720 ? 720 : 540;
    const [small, medium] = evenScales(width, height, middle);
    const sized = (scale) => ({ width: Math.round(width / scale), height: Math.round(height / scale), scale });
    const rung = rungOf(row, detail);
    return [
        { ...sized(small), bitrate: rung.small },
        { ...sized(medium), bitrate: middle === 540 ? rungOf('720p', detail).screenMiddle : rung.screenMiddle }
    ];
}
const SCALE_PARTS = 16;
const HARDWARE_LINES = 360;
const SOFTWARE_COST = 0.45;
export function evenScales(width, height, middle) {
    const inHardware = (scale) => Math.round(width / scale) % 2 === 0 && Math.round(height / scale) % 2 === 0
        && Math.round(height / scale) >= HARDWARE_LINES;
    const off = (scale, lines) => Math.abs(Math.log(height / scale / lines));
    let best = [height / 360, height / middle];
    let least = Infinity;
    for (let whole = 3; whole <= SCALE_PARTS; whole++) {
        for (let larger = 2; larger < whole; larger++) {
            const medium = whole / larger;
            if (!inHardware(medium))
                continue;
            for (let part = 1; part < larger; part++) {
                const small = whole / part;
                const by = off(small, 360) + off(medium, middle) + (inHardware(small) ? 0 : SOFTWARE_COST);
                if (by >= least - 1e-9)
                    continue;
                best = [small, medium];
                least = by;
            }
        }
    }
    return best;
}
export function canShareScreen(nav = globalThis.navigator) {
    return typeof nav?.mediaDevices?.getDisplayMedia === 'function';
}
export function handheld(nav = globalThis.navigator) {
    const agent = String(nav?.userAgent ?? '');
    return /Android|iPhone|iPad|iPod|Mobile/i.test(agent) || (/Macintosh/.test(agent) && Number(nav?.maxTouchPoints) > 1);
}
const RESOLUTIONS = ['720p', '1080p', '1440p', '2160p'];
const DETAILS = ['standard', 'high'];
const lower = (a, b) => RESOLUTIONS.indexOf(a) <= RESOLUTIONS.indexOf(b) ? a : b;
const higher = (a, b) => lower(a, b) === a ? b : a;
const holding = (width, height) => RESOLUTIONS.find((r) => width <= LINES[r] * 16 / 9 * 1.02 && height <= LINES[r] * 1.02) ?? '2160p';
function saidAllowed(you) {
    const said = you?.role === 'host' ? you.allowed : undefined;
    if (!said || !RESOLUTIONS.includes(said.quality) || !DETAILS.includes(said.detail))
        return null;
    return { quality: said.quality, detail: said.detail };
}
function chosenOf(you) {
    const chosen = you?.role === 'host' ? you.chosen : undefined;
    if (!chosen || !RESOLUTIONS.includes(chosen.quality) || !DETAILS.includes(chosen.detail))
        return null;
    return { quality: chosen.quality, detail: chosen.detail };
}
function allowedOf(you) {
    const said = saidAllowed(you);
    if (said)
        return said;
    return { quality: you?.role === 'host' && you.quality === '1080p' ? '1080p' : '720p', detail: 'standard' };
}
const CHAT_KEPT = 200;
const REACTIONS_SHOWN = 40;
const REACTION_LIFE_MS = 4000;
const SEAT_FRESH_MS = 5 * 3600 * 1000;
const MESH_JOIN_BUDGET_MS = 5 * 60 * 1000;
const LIVE_JITTER_MS = 2000;
const DELAY_SPREAD_MS = 20000;
const MEDIA_RETRY_MS = 2000;
const MEDIA_RETRY_MAX_MS = 60000;
const FULL_RETRY_MS = 10000;
const FULL_AFTER_MS = 4000;
const NO_HOURS_RETRY_MS = 60000;
const JOIN_AGAIN_MS = 1000;
const JOIN_AGAIN_MAX_MS = 30000;
const JOIN_TRIES = 3;
const JOIN_ANSWER_MS = 20000;
const UNCONNECTED = new Set(['not_configured', 'not_licensed', 'not_included']);
const TEST_LOOK_MS = 1000;
const USAGE_EVERY_MS = 120000;
const RECONNECT_GIVE_UP_MS = 15000;
const FLOW_CHECK_MS = 3000;
const FLOW_SAMPLE_MS = 3000;
const HIDDEN_AFTER_MS = 5000;
const HIDDEN_LOW_SIDE = 360;
const STAGE_JITTER_BUFFER_MS = 150;
const TRACE_SUMMARY_MS = 5 * 60000;
const TRACE_LOSS_PCT = 1;
const TRACE_SOUND_PCT = 1;
const NOTHING_PLAYED = Object.freeze({ since: 0, freezes: 0, frozenMs: 0, sizeFreezes: 0, sizeFrozenMs: 0, lost: 0, got: 0, stalls: 0,
    stalledMs: 0, height: 0, soundSamples: 0, soundMadeUp: 0, soundStretched: 0 });
const SOUND_WINDOW_MS = 10000;
const SOUND_LOOKS = 5;
const SOUND_BROKEN_PCT = 5;
const SOUND_QUIET_MS = 30000;
const SOUND_HOLD_TRACE_MS = 250;
const SOUND_SETTLE_PER_MS = 10;
const SOUND_SETTLE_EXTRA_MS = 5000;
const KEYFRAME_WINDOW_MS = 30000;
const CHOSEN_DENSITY = 10;
const SCREEN_OVER = 1.09;
const UPLOAD_MOST_KBPS = 60000;
const TOO_SLOW_RETRY_MS = 10000;
const CHUNKS_AGAIN_MS = 60000;
const CHUNKS_AGAIN_MOST_MS = 16 * 60000;
const CHUNKS_OPENS_MS = 3000;
const CHUNKS_RETURN_RTT_MS = 100;
const CHUNKS_RETURN_HOLD_MS = CHUNKS.delay * 1000 + FIRST_CUT_MS;
const CHUNKS_UNCUT_MS = 20000;
const HOST_CHUNKS_MS = 4000;
const HOST_LINK_LEFT_MS = 60000;
const TOO_SLOW_RETRY_MAX_MS = 160000;
const TOO_SLOW_KEPT_MS = 30000;
const SYNC_TICK_MS = 2000;
const SYNC_SLACK_MS = 100;
const SYNC_STEP_MS = 20;
const SYNC_MAX_MS = 4000;
const SOUND_LEAD_MS = 50;
const initialState = {
    status: 'joining',
    error: null,
    stream: null,
    you: null,
    chatConnected: false,
    viewers: 0,
    audience: null,
    usage: null,
    cost: null,
    slow: 0,
    chat: [],
    hands: [],
    handRaised: false,
    invited: false,
    onStage: false,
    media: 'off',
    waitUntil: null,
    tiles: [],
    audioBlocked: false,
    devices: { camera: false, microphone: false },
    originalSound: false,
    musicStereo: true,
    musicRed: true,
    screenSharing: false,
    canShareScreen: false,
    reactions: [],
    encoder: null,
    quality: 'auto',
    sendQuality: '720p',
    chosenQuality: '720p',
    sendDetail: 'standard',
    gives: null,
    lowered: null,
    allowed: null,
    topQuality: '720p',
    connection: 'unknown',
    tally: { peak: 0, messages: 0, reactions: 0 },
    facing: 'user',
    pinned: null,
    layout: { mode: 'grid', identity: null },
    timeoutUntil: null,
    reactionsOn: true,
    mutedByHost: null,
    elsewhere: false,
    sentHere: false,
    stalled: false,
    tooSlow: false,
    pictureComing: false,
    chunks: false,
    behind: null,
    delay: null,
    offline: false,
    test: null,
    testElsewhere: false
};
const stateTime = (s) => Math.max(s.started_at ?? 0, s.ended_at ?? 0);
function compareChatIds(a, b) {
    const [am = 0, as = 0] = a.split('-').map(Number);
    const [bm = 0, bs = 0] = b.split('-').map(Number);
    return am !== bm ? am - bm : as - bs;
}
const GRID = { mode: 'grid', identity: null };
function cleanLayout(layout) {
    const l = layout;
    if (!l || (l.mode !== 'grid' && l.mode !== 'speaker' && l.mode !== 'spotlight'))
        return GRID;
    const corner = cleanCorner(l.corner);
    return { mode: l.mode, identity: l.mode === 'spotlight' && typeof l.identity === 'string' ? l.identity : null, ...(corner ? { corner } : {}) };
}
function cleanCorner(corner) {
    const c = corner;
    const share = (n) => typeof n === 'number' && n >= 0 && n <= 1;
    return c && share(c.x) && share(c.y) ? { x: c.x, y: c.y } : null;
}
const layoutAsked = (mode, identity, corner) => ({
    mode, ...(mode === 'spotlight' ? { identity } : {}), ...(corner ? { corner } : {})
});
function helloExtras(hello) {
    return {
        pinned: hello.pinned ?? null,
        layout: cleanLayout(hello.layout),
        timeoutUntil: typeof hello.timeout === 'number' && hello.timeout > Date.now() ? hello.timeout : null,
        reactionsOn: hello.reactions !== false,
        ...(hello.cost ? { cost: hello.cost } : {})
    };
}
function peakOf(cloud, watching, seen) {
    return typeof cloud === 'number' ? Math.max(cloud, watching) : Math.max(seen, watching);
}
const secondsOf = (ms) => ((Number(ms) || 0) / 1000).toFixed(1) + ' s';
const tenths = (pct) => Math.round(pct * 10) / 10;
const shareOf = (part, whole) => whole > 0 ? tenths(part / whole * 100) : 0;
function healthOf(quality) {
    switch (String(quality)) {
        case 'excellent':
        case 'good':
            return 'good';
        case 'poor':
            return 'poor';
        case 'lost':
            return 'lost';
        default:
            return 'unknown';
    }
}
export function personOf(identity) {
    return /^u:.+\.[0-9a-f]{8}$/.test(identity) ? identity.slice(0, identity.lastIndexOf('.')) : identity;
}
function roleOf(participant) {
    try {
        const meta = JSON.parse(participant.metadata || '{}');
        if (meta.role === 'host' || meta.role === 'guest')
            return meta.role;
    }
    catch (e) {
    }
    return 'viewer';
}
function avatarOf(participant) {
    try {
        const avatar = JSON.parse(participant.metadata || '{}').avatar;
        return typeof avatar === 'string' && avatar.startsWith('https://') ? avatar : null;
    }
    catch (e) {
        return null;
    }
}
export class EasyStreamClient {
    constructor(options) {
        this.options = options;
        this.state = initialState;
        this.listeners = new Set();
        this.lk = null;
        this.lkLoading = null;
        this.mediaRetries = 0;
        this.joined = null;
        this.joinedAt = 0;
        this.chat = null;
        this.multi = false;
        this.single = false;
        this.watching = null;
        this.watchRound = 0;
        this.room = null;
        this.chunks = null;
        this.playedTimer = null;
        this.playedEvery = PLAYED_EVERY_MS;
        this.playedAt = 0;
        this.playedSending = false;
        this.playedClient = null;
        this.playedClientSaid = '';
        this.playedStalls = 0;
        this.playedHealth = new ChunkHealthWatch();
        this.chunksOffUntil = 0;
        this.missingChunkTracks = [];
        this.checkingChunks = null;
        this.chunksAgain = null;
        this.pageDelay = null;
        this.toldDelay = null;
        this.delayTimer = null;
        this.chunksUnplayed = 0;
        this.chunksWait = CHUNKS_AGAIN_MS;
        this.chunksDue = false;
        this.chunksWhyNotSaid = false;
        this.hostComing = false;
        this.chunksRefused = false;
        this.chunksUncut = null;
        this.chunksDraw = Math.random();
        this.joining = null;
        this.connectingMedia = null;
        this.localTracks = [];
        this.findingEncoder = false;
        this.switching = null;
        this.screenTracks = [];
        this.deviceIds = {};
        this.wantedQuality = '1080p';
        this.wantedDetail = 'standard';
        this.cameraGave = new Map();
        this.screenAsked = 0;
        this.screenSince = 0;
        this.screenLooks = null;
        this.saidLive = null;
        this.caps = {};
        this.watchTimer = null;
        this.reactionTimer = null;
        this.reactionSeq = 0;
        this.stopped = false;
        this.awayWanted = false;
        this.away = false;
        this.recheck = false;
        this.listTimer = null;
        this.awayTimer = null;
        this.site = '';
        this.avatar = null;
        this.stallTimer = null;
        this.onSight = null;
        this.onSound = null;
        this.hidden = false;
        this.hiddenTimer = null;
        this.hiddenKept = false;
        this.picturesHeld = false;
        this.handheld = handheld();
        this.slowTimer = null;
        this.slowTries = 0;
        this.slowKept = null;
        this.syncTimer = null;
        this.joinTimer = null;
        this.joins = new AbortController();
        this.requestingJoin = false;
        this.joinsLost = 0;
        this.usageTimer = null;
        this.syncing = false;
        this.pictureHolds = new WeakMap();
        this.readySounds = new WeakSet();
        this.waitingSounds = new Map();
        this.openingSounds = new WeakSet();
        this.playback = new PlaybackMonitor((stalled) => this.set({ stalled }));
        this.viewerHold = new ViewerHold();
        this.trace = new StreamTrace((lines) => this.send('trace', { lines }));
        this.played = { ...NOTHING_PLAYED };
        this.soundWindow = [];
        this.soundBrokeAt = null;
        this.soundSettlesAt = 0;
        this.soundFills = 0;
        this.sending = new SendingReader();
        this.pixelDensity = 1;
        this.screenDensity = 1;
        this.onNetwork = null;
        this.onPageGone = null;
        this.testWords = null;
        this.testFeed = null;
        this.testSent = false;
        this.testOff = null;
        this.testTimer = null;
        this.onTestGone = null;
        this.testTracks = new Map();
        this.testSilent = true;
        this.getState = () => this.state;
        this.subscribe = (listener) => {
            this.listeners.add(listener);
            return () => { this.listeners.delete(listener); };
        };
        this.nobodyOn = false;
        this.shared = null;
        this.encoderWay = 'whip';
        this.rtmpMost = null;
        this.refusedTimer = null;
        this.soundChanges = Promise.resolve();
        this.settingsTraced = '';
        this.settingsTracedAt = 0;
        this.lastDecoded = null;
        this.keyframes = null;
        this.codecChoice = null;
        this.cameraWatch = null;
        this.cameraProcessed = false;
        this.choiceSince = false;
        this.screenTimer = null;
        this.tallTimers = new Set();
        this.sentWatch = null;
        this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.realtime = options.realtime ?? realtime;
        this.random = options.random ?? Math.random;
        this.video = options.video ?? true;
        this.state = { ...this.state, canShareScreen: Boolean(options.createLocalScreenTracks) || canShareScreen() };
        this.playback.onTooSlow = () => this.pictureTooSlow();
        this.playback.onLook = (look) => this.looked(look);
        this.playback.onNote = (event) => this.traceEvent(event);
    }
    wantVideo() {
        if (this.video)
            return;
        this.video = true;
        if (this.state.stream && this.state.status === 'ready' && !this.testFeed)
            this.onStreamState(this.state.stream, false);
    }
    dropVideo() {
        if (!this.video || this.state.sentHere || this.state.onStage)
            return;
        this.video = false;
        this.disconnectMedia();
        this.stopLocalTracks();
    }
    media() {
        if (this.lk)
            return Promise.resolve(this.lk);
        if (!this.lkLoading) {
            this.lkLoading = (this.options.media ?? pageMedia)().then((lk) => (this.lk = lk), (e) => {
                this.lkLoading = null;
                throw e;
            });
        }
        return this.lkLoading;
    }
    set(patch) {
        if (this.stopped)
            return;
        this.state = { ...this.state, ...patch };
        for (const listener of this.listeners)
            listener();
    }
    async start() {
        this.stopped = false;
        this.followSight();
        this.followSound();
        this.followNetwork();
        this.joinsLost = 0;
        await this.join();
    }
    stop() {
        this.joins.abort();
        this.requestingJoin = false;
        if (!this.stopped)
            this.summarize(true);
        this.trace.stop();
        if (this.testSent && this.testFeed?.endedAt === null) {
            this.testFeed.end();
            this.sayTest('off');
        }
        this.closeTest();
        this.stopTestLook();
        this.testWords?.close();
        this.testWords = null;
        if (this.chunksAgain)
            clearTimeout(this.chunksAgain);
        if (this.refusedTimer)
            clearTimeout(this.refusedTimer);
        this.refusedTimer = null;
        this.chunksAgain = null;
        if (this.delayTimer)
            clearTimeout(this.delayTimer);
        this.delayTimer = null;
        this.chunksDue = false;
        this.disconnectMedia();
        this.sentWatch?.();
        this.sentWatch = null;
        for (const timer of this.tallTimers)
            clearInterval(timer);
        this.tallTimers.clear();
        this.stopLocalTracks();
        this.stopScreenTracks();
        this.closeChat();
        this.stopList();
        if (this.awayTimer)
            clearTimeout(this.awayTimer);
        this.awayTimer = null;
        this.away = false;
        this.recheck = false;
        if (this.watchTimer)
            clearTimeout(this.watchTimer);
        if (this.reactionTimer)
            clearInterval(this.reactionTimer);
        if (this.joinTimer)
            clearTimeout(this.joinTimer);
        if (this.usageTimer)
            clearInterval(this.usageTimer);
        this.joinTimer = this.usageTimer = null;
        if (this.onSight)
            globalThis.document?.removeEventListener('visibilitychange', this.onSight);
        this.onSight = null;
        if (this.onSound)
            globalThis.document?.removeEventListener('playing', this.onSound, true);
        this.onSound = null;
        this.unhide();
        if (this.onNetwork) {
            globalThis.removeEventListener?.('online', this.onNetwork);
            globalThis.removeEventListener?.('offline', this.onNetwork);
        }
        this.onNetwork = null;
        if (this.onPageGone)
            globalThis.removeEventListener?.('pagehide', this.onPageGone);
        this.onPageGone = null;
        this.forgetSlow();
        this.stopped = true;
    }
    playbackStats() {
        return this.playback.snapshot();
    }
    async sendingDetail() {
        const room = this.room;
        return room ? this.sending.read(room) : null;
    }
    pictureLayers(track) {
        if (!track)
            return [];
        if (track instanceof ChunkTrack)
            return chunkLayers(track.variants);
        for (const participant of this.room?.remoteParticipants.values() ?? []) {
            for (const publication of participant.trackPublications.values()) {
                if (publication.track === track)
                    return layersOf(publication);
            }
        }
        return [];
    }
    setAway(away) {
        if (away === this.awayWanted)
            return;
        this.awayWanted = away;
        this.settleAway();
    }
    wantsAway() {
        return this.awayWanted && !this.recheck && !this.stopped && this.joined !== null && this.state.status === 'ready'
            && this.state.you?.role === 'viewer' && !this.state.onStage && this.state.stream?.state === 'live';
    }
    settleAway() {
        if (!this.wantsAway()) {
            if (this.awayTimer)
                clearTimeout(this.awayTimer);
            this.awayTimer = null;
            if (!this.away)
                return;
            this.away = false;
            this.stopList();
            this.openChat();
            return;
        }
        if (this.away || this.awayTimer)
            return;
        this.awayTimer = setTimeout(() => {
            this.awayTimer = null;
            if (this.away || !this.wantsAway())
                return;
            this.away = true;
            this.closeChat();
            this.set({ chatConnected: false, viewers: Math.max(0, this.state.viewers - 1) });
            this.askListIn(LIST_EVERY_MS);
        }, AWAY_AFTER_MS);
    }
    askListIn(ms) {
        this.stopList();
        this.listTimer = setTimeout(() => void this.askList(), ms);
    }
    stopList() {
        if (this.listTimer)
            clearTimeout(this.listTimer);
        this.listTimer = null;
    }
    async askList() {
        this.listTimer = null;
        if (!this.away)
            return;
        if (typeof document !== 'undefined' && document.hidden) {
            this.askListIn(LIST_HIDDEN_MS);
            return;
        }
        let live = null;
        try {
            const response = await this.fetch(this.options.cloud.replace(/\/$/, '') + LIVE_PATH + '?site=' + encodeURIComponent(this.site), { credentials: 'omit' });
            const body = await response.json();
            if (body?.ok && Array.isArray(body.live))
                live = body.live;
        }
        catch (e) {
        }
        if (!this.away)
            return;
        const listed = live?.find((s) => s.id === this.state.stream?.id);
        if (listed) {
            this.set({ viewers: Number(listed.viewers) || 0 });
        }
        else if (live) {
            this.recheck = true;
            this.settleAway();
            return;
        }
        this.askListIn(LIST_EVERY_MS);
    }
    async grant(fresh, signal) {
        const source = this.options.grant;
        if (typeof source === 'string') {
            if (fresh)
                throw new Error('expired');
            return source;
        }
        return source(signal);
    }
    async requestSeats(session, retried = false) {
        let token;
        try {
            token = await this.grant(retried, session);
        }
        catch (e) {
            if (e instanceof TypeError)
                throw new Error('server');
            throw new Error(e instanceof Error && e.message ? e.message : 'no_grant');
        }
        if (session.aborted)
            throw new Error('stopped');
        this.site = issuerOf(token) || this.site;
        this.avatar = avatarIn(token);
        this.caps = capsIn(token);
        const chunks = this.options.chunks !== false && this.chunksPlayHere();
        let body;
        const request = new AbortController();
        const abort = () => request.abort();
        session.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(abort, JOIN_ANSWER_MS);
        try {
            const res = await this.fetch(this.options.cloud.replace(/\/$/, '') + JOIN_PATH, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ grant: token, ...(chunks ? { chunks: true, chunks_player: CHUNKS.player } : {}) }),
                signal: request.signal
            });
            body = await res.json();
        }
        catch (e) {
            throw new Error('server');
        }
        finally {
            clearTimeout(timer);
            session.removeEventListener('abort', abort);
        }
        if (session.aborted)
            throw new Error('stopped');
        if (request.signal.aborted || !body || typeof body.ok !== 'boolean')
            throw new Error('server');
        if (body.ok)
            return body;
        if (body.error === 'expired' && !retried && typeof this.options.grant === 'function')
            return this.requestSeats(session, true);
        throw new Error(body.error);
    }
    async join() {
        this.joins.abort();
        this.joins = new AbortController();
        const session = this.joins.signal;
        this.requestingJoin = true;
        if (this.joinTimer)
            clearTimeout(this.joinTimer);
        this.joinTimer = null;
        if (this.joinsLost < JOIN_TRIES)
            this.set({ status: 'joining', error: null });
        let reply;
        try {
            reply = await this.requestSeats(session);
            if (session.aborted)
                return;
        }
        catch (e) {
            if (session.aborted)
                return;
            const error = e.message;
            const host = this.options.offlineHost;
            if (host && UNCONNECTED.has(error)) {
                const { q, d } = this.caps;
                const allowed = { quality: q ?? '2160p', detail: d ?? 'high' };
                this.set({ status: 'unconnected', error, you: { identity: TEST_IDENTITY, role: 'host', name: host.name, chat: 'read', mod: true, stage: false, quality: q === '720p' ? '720p' : '1080p', allowed } });
                this.set(this.sendQualities());
                if (this.video)
                    this.media().catch(() => { });
                this.followTest();
                return;
            }
            if (error === 'server') {
                const wait = Math.min(JOIN_AGAIN_MAX_MS, JOIN_AGAIN_MS * 2 ** this.joinsLost++);
                if (this.joinsLost >= JOIN_TRIES)
                    this.set({ status: 'error', error });
                if (!this.stopped)
                    this.joinTimer = setTimeout(() => { if (!this.stopped)
                        void this.join(); }, wait * (1 + this.random()));
                return;
            }
            this.joinsLost = 0;
            this.set({ status: 'error', error });
            if (error === 'no_hours' && !this.stopped) {
                this.joinTimer = setTimeout(() => { if (!this.stopped)
                    void this.join(); }, NO_HOURS_RETRY_MS + this.random() * LIVE_JITTER_MS);
            }
            return;
        }
        finally {
            if (!session.aborted)
                this.requestingJoin = false;
        }
        if (this.joinsLost >= JOIN_TRIES)
            this.set({ status: 'joining', error: null });
        this.joinsLost = 0;
        this.joined = reply;
        this.joinedAt = Date.now();
        const chosen = chosenOf(reply.you);
        const kept = chosen && !this.saidLive ? this.sentBefore(reply.stream.id) : null;
        if (kept?.said && kept.chose) {
            this.saidLive = kept.said;
            this.wantedQuality = kept.chose.q;
            this.wantedDetail = kept.chose.d;
        }
        if (chosen && !(this.saidLive?.q === chosen.quality && this.saidLive.d === chosen.detail)) {
            this.wantedQuality = chosen.quality;
            this.wantedDetail = chosen.detail;
        }
        const sends = this.sendQualities();
        if (chosen && this.pictures().length === 0)
            sends.sendQuality = lower(sends.sendQuality, chosen.quality);
        this.set({ stream: reply.stream, you: reply.you, audience: reply.audience ?? null, usage: reply.usage ?? null, ...sends, ...(kept?.lowered ? { lowered: kept.lowered } : {}) });
        if (session.aborted)
            return;
        this.heardDelay(reply.stream.delay);
        if (reply.you.role === 'host') {
            this.watchUsage();
            if (reply.usage === null && reply.you.cost !== false)
                void this.askUsage();
        }
        if (this.video && ((reply.stream.state === 'live' && !this.chunksUsable()) || reply.you.role !== 'viewer'))
            this.media().catch(() => { });
        if (this.localTracks.length > 0)
            this.refreshTiles();
        this.openChat();
    }
    watchUsage() {
        if (this.usageTimer)
            return;
        this.usageTimer = setInterval(() => {
            if (this.stopped || typeof document !== 'undefined' && document.hidden)
                return;
            void this.askUsage();
        }, USAGE_EVERY_MS);
    }
    async askUsage() {
        try {
            const token = await this.grant(false);
            const res = await this.fetch(this.options.cloud.replace(/\/$/, '') + CHECK_PATH, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ grant: token })
            });
            const body = await res.json();
            if (body?.ok && !this.stopped)
                this.set({ usage: body.usage ?? null });
        }
        catch (e) {
        }
    }
    sendQualities(encoder = this.state.encoder !== null) {
        const you = this.seat();
        const allowed = allowedOf(you);
        const within = this.chosen();
        const gives = encoder ? null : this.picturesGive();
        const sendQuality = encoder ? lower(within, this.encoderMost()) : gives ? lower(within, gives) : within;
        const sendDetail = allowed.detail === 'high' ? this.wantedDetail : 'standard';
        return { allowed: saidAllowed(you), topQuality: allowed.quality === '720p' ? '720p' : '1080p', sendQuality, sendDetail, chosenQuality: within, gives };
    }
    seat() {
        return this.joined?.you ?? (this.state.status === 'unconnected' ? this.state.you : null);
    }
    chosen() {
        return lower(this.wantedQuality, allowedOf(this.seat()).quality);
    }
    picturesGive() {
        if (!this.lk)
            return null;
        const pictures = this.pictures();
        const on = pictures.filter((t) => !t.isMuted);
        const each = (on.length > 0 ? on : pictures).flatMap((t) => {
            if (!this.isScreen(t))
                return [this.givenBy(t)];
            if (Date.now() - this.screenSince >= SCREEN_SETTLES_MS)
                this.screenGives = this.givenBy(t);
            return this.screenGives === undefined ? [] : [this.screenGives];
        });
        return each.length === 0 || each.includes(null) ? null : each.reduce(higher);
    }
    isScreen(track) {
        return track.source === this.lk.Track.Source.ScreenShare;
    }
    givenBy(track) {
        const screen = this.isScreen(track);
        const { settings, most } = sizesOf(screen ? track.mediaStreamTrack : sourceTrack(track));
        if (screen) {
            const { width, height } = settings;
            if (!width || !height)
                return null;
            const whole = width * 1.02 < this.screenAsked * 16 / 9 && height * 1.02 < this.screenAsked;
            if (!whole && (!most.width || !most.height))
                return null;
            const larger = whole ? 1 : Math.max(1, Math.min(most.width / width, most.height / height));
            return higher('1080p', holding(width * larger, height * larger));
        }
        const gave = this.cameraGave.get(settings.deviceId) ?? Infinity;
        const able = Math.min(most.width, most.height, Math.max(most.width, most.height) * 9 / 16) || Infinity;
        const lines = Math.min(gave, able);
        return lines === Infinity ? null : holding(lines * 16 / 9, lines);
    }
    cameraOpened() {
        const track = this.localTrack('video');
        if (!track)
            return;
        const { width, height, deviceId } = sizesOf(sourceTrack(track)).settings;
        const lines = Math.min(width, height);
        if (!lines)
            return;
        if (lines * 1.02 < LINES[this.asksFor()])
            this.cameraGave.set(deviceId, lines);
        else if (lines > (this.cameraGave.get(deviceId) ?? Infinity))
            this.cameraGave.delete(deviceId);
    }
    followGiven() {
        if (this.state.encoder)
            return false;
        const next = this.sendQualities(false);
        const { sendQuality, gives } = this.state;
        if (this.live()) {
            if (!this.lk || this.pictures().length === 0 || LINES[next.sendQuality] <= LINES[sendQuality])
                return false;
        }
        else if (next.sendQuality === sendQuality && next.gives === gives)
            return false;
        this.set(next);
        if (!this.live())
            return false;
        const said = this.declared();
        if (this.state.you?.role === 'host' && said.q !== this.saidLive?.q) {
            this.saidLive = said;
            void this.ack('live', said);
            if (this.state.sentHere)
                this.rememberSending();
        }
        return true;
    }
    async cameraChanged() {
        this.cameraOpened();
        const rose = this.followGiven();
        const track = this.localTrack('video');
        if (!rose || !track?.sender || !this.codecChoice)
            return;
        const codecs = await this.codecChoice;
        await this.holdTall(codecs);
        await this.fitCamera(track, codecs).catch(() => { });
    }
    lookAtScreen() {
        if (this.screenLooks)
            clearInterval(this.screenLooks);
        this.screenSince = Date.now();
        this.screenLooks = setInterval(() => {
            if (this.screenTracks.length > 0 && !this.stopped)
                return this.followGiven();
            clearInterval(this.screenLooks);
            this.screenLooks = null;
        }, SCREEN_FIT_MS);
    }
    async renewSeats() {
        const session = this.joins.signal;
        try {
            const reply = await this.requestSeats(session);
            if (session.aborted)
                return false;
            this.joined = reply;
            this.joinedAt = Date.now();
            return true;
        }
        catch (e) {
            if (!session.aborted)
                this.set({ error: e.message });
            return false;
        }
    }
    openChat() {
        if (!this.joined)
            return;
        const chat = this.joined.chat;
        this.closeChat();
        this.multi = chat.multi === true && !this.single;
        const client = this.realtime({
            server: new URL(chat.url ?? this.options.cloud).origin,
            path: chat.path,
            worker: this.options.worker
        });
        this.chat = this.multi ? client.attach({
            namespace: chat.namespace,
            share: CHAT_SHARE,
            auth: () => ({ m: 1 }),
            ready: (next) => this.watchOn(next),
            moved: (reply) => this.watched(reply, true)
        }) : client.attach({
            namespace: chat.namespace,
            auth: () => ({ t: this.joined?.chat.token ?? chat.token }),
            ready: (next) => new Promise((resolve) => next.once('hello', resolve)),
            moved: (hello) => this.takeOver(hello)
        });
        this.listen(this.chat);
    }
    closeChat() {
        const chat = this.chat;
        if (!chat)
            return;
        if (this.watching && !hasFarewell(chat))
            chat.emit('unwatch', { w: this.watching.w });
        this.watching = null;
        this.watchRound++;
        chat.close();
        this.chat = null;
    }
    watchOn(on) {
        return on.timeout(8000).emitWithAck('watch', { t: this.joined?.chat.token })
            .catch(() => ({ ok: false, error: 'timeout' }));
    }
    async watchChat() {
        const chat = this.chat;
        if (!chat)
            return;
        const round = ++this.watchRound;
        const reply = await this.watchOn(chat);
        if (this.chat !== chat || round !== this.watchRound)
            return;
        this.watched(reply, false);
    }
    watched(reply, moved) {
        if (moved)
            this.watchRound++;
        if (!reply.ok) {
            this.watching = null;
            this.parted();
            this.watchFailed(reply.error);
            return;
        }
        this.watching = { w: reply.w, key: reply.key };
        this.parted();
        if (moved)
            this.takeOver(reply.hello);
        else
            this.greet(reply.hello);
    }
    parted() {
        const chat = this.chat;
        if (!chat || !hasFarewell(chat))
            return;
        if (this.watching)
            chat.farewell('unwatch', { w: this.watching.w });
        else
            chat.farewell();
    }
    watchFailed(error) {
        const chat = this.chat;
        if (!chat)
            return;
        if (error === 'banned') {
            this.set({ status: 'error', error: 'banned' });
            this.stop();
            return;
        }
        if (error === 'bad_token') {
            void this.renewSeats().then((ok) => { if (ok && this.chat === chat)
                void this.watchChat(); });
            return;
        }
        setTimeout(() => {
            if (this.chat === chat && chat.connected && !this.watching)
                void this.watchChat();
        }, WATCH_AGAIN_MS);
    }
    forUs(to) {
        const watching = this.watching;
        if (!watching || typeof to !== 'string')
            return false;
        if (to === watching.key)
            return true;
        if (to === watching.key + '/mods')
            return this.state.you?.mod === true;
        return to === watching.key + '/' + this.state.you?.identity;
    }
    greet(hello) {
        this.set({
            status: 'ready',
            chatConnected: true,
            stream: hello.stream,
            you: hello.you,
            viewers: hello.viewers,
            slow: hello.slow,
            chat: hello.history,
            hands: hello.hands,
            ...helloExtras(hello)
        });
        this.keepHidden(hello.hidden);
        this.heardDelay(hello.stream.delay);
        if (this.live())
            this.count({ peak: peakOf(hello.peak, hello.viewers, this.state.tally.peak) });
        this.onStreamState(hello.stream, false);
        this.recheck = false;
        this.settleAway();
    }
    listen(channel) {
        const on = (event, handler) => {
            channel.on(event, (...args) => {
                if (this.chat !== channel)
                    return;
                if (this.multi && !SOCKET_EVENTS.includes(event) && !this.forUs(args.pop()))
                    return;
                handler(...args);
            });
        };
        on('hello', (hello) => this.greet(hello));
        on('connect', () => { if (this.multi)
            void this.watchChat(); });
        on('state', (stream) => {
            const wasLive = this.state.stream?.state === 'live';
            this.set({ stream });
            this.heardDelay(stream.delay);
            if (stream.state === 'live' && !wasLive)
                this.startTally();
            this.onStreamState(stream, true);
            this.settleAway();
        });
        on('chat', (message) => {
            if (this.state.chat.some((m) => m.id === message.id))
                return;
            this.set({ chat: [...this.state.chat, message].slice(-CHAT_KEPT) });
            if (this.live())
                this.count({ messages: this.state.tally.messages + 1 });
        });
        on('chat_deleted', (p) => {
            this.set({ chat: this.state.chat.filter((m) => m.id !== p.id) });
        });
        on('reactions', (counts) => {
            this.addReactions(counts);
            const n = Object.values(counts).reduce((sum, c) => sum + (Number(c) || 0), 0);
            if (this.live())
                this.count({ reactions: this.state.tally.reactions + n });
        });
        on('delay', (p) => this.heardDelay(p?.seconds));
        on('hidden', (p) => this.keepHidden(p?.pictures));
        on('chunks_move', (p) => this.chunksMove(p));
        on('viewers', (p) => {
            this.set({ viewers: p.n });
            if (this.live())
                this.count({ peak: peakOf(p.peak, p.n, this.state.tally.peak) });
        });
        on('cost', (cost) => { if (this.live())
            this.set({ cost }); });
        on('slow', (p) => this.set({ slow: p.seconds }));
        on('hands', (hands) => this.set({ hands }));
        on('encoder_refused', (p) => { if (this.state.encoder)
            this.set({ encoder: { ...this.state.encoder, coming: false, refused: this.refusedNow(p) } }); });
        on('encoder_coming', () => this.encoderComes());
        on('invited', () => this.set({ invited: true, handRaised: false }));
        on('unstaged', () => { this.backToWatching(); });
        on('pinned', (p) => this.set({ pinned: p.message ?? null }));
        on('layout', (layout) => this.set({ layout: cleanLayout(layout) }));
        on('timeout', (p) => this.set({ timeoutUntil: Number(p.until) || null }));
        on('reacting', (p) => this.set({ reactionsOn: p.on !== false }));
        on('muted', () => {
            if (!this.state.onStage || !this.state.devices.microphone)
                return;
            this.set({ mutedByHost: Date.now() });
            void this.setMicrophone(false);
        });
        on('banned', () => {
            this.set({ status: 'error', error: 'banned' });
            this.stop();
        });
        on('kicked', () => {
            this.set({ status: 'error', error: 'kicked' });
            this.stop();
        });
        on('cleared', () => this.set({ chat: [], pinned: null }));
        on('disconnect', (reason) => {
            this.set({ chatConnected: false });
            if (!this.multi)
                return;
            this.watching = null;
            this.watchRound++;
            this.parted();
            if (reason === 'io server disconnect')
                channel.connect();
        });
        on('connect_error', (e) => {
            if (e.message !== 'bad_token')
                return;
            if (this.multi) {
                this.single = true;
                this.openChat();
                return;
            }
            this.closeChat();
            void this.renewSeats().then((ok) => { if (ok && !this.away)
                this.openChat(); });
        });
    }
    takeOver(hello) {
        const last = hello.history[hello.history.length - 1]?.id ?? null;
        const later = this.state.chat.filter((m) => last === null || compareChatIds(m.id, last) > 0);
        const before = this.state.stream;
        const stream = before && stateTime(before) > stateTime(hello.stream) ? before : hello.stream;
        this.set({
            status: 'ready',
            chatConnected: true,
            stream,
            you: hello.you,
            viewers: hello.viewers,
            slow: hello.slow,
            chat: [...hello.history, ...later].slice(-CHAT_KEPT),
            hands: hello.hands,
            ...helloExtras(hello)
        });
        this.keepHidden(hello.hidden);
        this.heardDelay(hello.stream.delay);
        if (stream.state !== before?.state)
            this.onStreamState(stream, true);
    }
    ack(event, payload = {}) {
        const chat = this.chat;
        if (!chat || (this.multi && !this.watching))
            return Promise.resolve({ ok: false, error: 'offline' });
        return chat.timeout(8000).emitWithAck(event, this.addressed(payload)).catch(() => ({ ok: false, error: 'timeout' }));
    }
    send(event, payload) {
        if (this.multi && !this.watching)
            return;
        this.chat?.emit(event, this.addressed(payload));
    }
    addressed(payload) {
        return this.multi && this.watching ? { ...payload, w: this.watching.w } : payload;
    }
    onStreamState(stream, changed) {
        const you = this.state.you;
        if (!you)
            return;
        if (this.video) {
            if ((stream.state === 'live' && !this.chunksUsable()) || you.role !== 'viewer')
                this.media().catch(() => { });
            if (stream.state === 'live' && you.role === 'viewer' && !this.state.onStage && !this.room && !this.chunks) {
                this.watch(changed ? this.random() * LIVE_JITTER_MS : 0);
            }
            if (stream.state === 'live' && you.role === 'host' && !this.room && !this.chunks)
                void this.hostComes();
        }
        if (stream.state === 'ended') {
            if (!changed && !this.room && !this.chunks && !this.joining && !this.state.sentHere && !this.state.onStage) {
                this.set({ invited: false, handRaised: false });
                return;
            }
            this.disconnectMedia();
            this.stopLocalTracks();
            this.stopScreenTracks();
            this.forgetSending();
            this.set({ onStage: false, invited: false, handRaised: false, screenSharing: false, sentHere: false });
        }
    }
    sendingKey(id = this.state.stream?.id) {
        return id ? 'estream-sending:' + id : null;
    }
    rememberSending() {
        const key = this.sendingKey();
        if (!key)
            return;
        try {
            const { devices: { camera, microphone }, lowered } = this.state;
            const chose = { q: this.wantedQuality, d: this.wantedDetail };
            globalThis.sessionStorage?.setItem(key, JSON.stringify({ camera, microphone, chose, said: this.saidLive, lowered }));
        }
        catch (e) {
        }
    }
    forgetSending() {
        const key = this.sendingKey();
        if (!key)
            return;
        try {
            globalThis.sessionStorage?.removeItem(key);
        }
        catch (e) {
        }
    }
    sentBefore(stream) {
        const key = this.sendingKey(stream);
        try {
            const saved = key ? globalThis.sessionStorage?.getItem(key) : null;
            return saved ? JSON.parse(saved) : null;
        }
        catch (e) {
            return null;
        }
    }
    async resume() {
        const was = this.sentBefore();
        if (!was || (!was.camera && !was.microphone) || !this.live() || this.localTracks.length > 0)
            return;
        try {
            await this.openDevices(Boolean(was.camera), Boolean(was.microphone));
        }
        catch (e) {
            return;
        }
        await this.sendHere();
    }
    watch(delayMs) {
        if (this.watchTimer)
            clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => {
            this.watchTimer = null;
            if (this.joined && !this.room && !this.chunks && this.state.stream?.state === 'live')
                void this.connectMedia('viewer');
        }, delayMs);
    }
    chunksUsable() {
        const watches = this.state.you?.role === 'viewer' ? !this.state.onStage : this.hostOnlyWatches();
        return this.options.chunks !== false && watches && !!this.joined?.chunks
            && Date.now() >= this.chunksOffUntil && !this.chunksDue && this.chunksPlayHere();
    }
    hostOnlyWatches() {
        if (this.state.you?.role !== 'host' || !this.live() || this.state.sentHere || this.switching || this.picturesHeld)
            return false;
        if (this.localTracks.length > 0 || this.screenTracks.length > 0 || (this.state.encoder && this.studioHere()))
            return false;
        const was = this.sentBefore();
        return !was?.camera && !was?.microphone;
    }
    studioHere() {
        return this.options.studio?.() ?? true;
    }
    hostMayChunks() {
        return this.options.chunks !== false && !this.chunksRefused && this.hostOnlyWatches() && this.chunksPlayHere();
    }
    async hostComes() {
        if (this.hostComing)
            return;
        this.hostComing = true;
        let chunks = false;
        try {
            if (Date.now() >= this.chunksOffUntil && this.hostMayChunks()) {
                this.set({ media: 'connecting' });
                chunks = await Promise.race([
                    this.hostLink().then((link) => link && this.chunksPlayNow()),
                    new Promise((resolve) => setTimeout(() => resolve(false), HOST_CHUNKS_MS))
                ]);
            }
        }
        finally {
            this.hostComing = false;
        }
        if (this.stopped || !this.video || !this.live() || this.room || this.chunks || this.connectingMedia)
            return;
        if (chunks && this.chunksUsable()) {
            this.startChunks();
            return;
        }
        const room = await this.connectMedia('publisher');
        if (!room)
            return;
        await this.resume();
        if (this.room === room && this.hostMayChunks())
            this.chunksLater();
    }
    async hostLink() {
        const has = this.joined?.chunks;
        if (has && has.expires - Date.now() > HOST_LINK_LEFT_MS)
            return true;
        return !this.chunksRefused && await this.renewChunks() !== null;
    }
    chunksPlayHere() {
        const why = ChunkSession.unsupported();
        if (why && !this.chunksWhyNotSaid) {
            this.chunksWhyNotSaid = true;
            this.trace.add('chunks: this browser cannot play them, ' + why);
        }
        return why === null;
    }
    makeChunks(link) {
        const session = new ChunkSession({
            link,
            renew: (origin) => this.renewChunks(origin),
            people: (people) => { if (this.chunks === session)
                this.chunkPeople(people); },
            status: (status) => { if (this.chunks === session)
                this.chunkStatus(status); },
            log: (line) => { if (this.chunks === session)
                this.trace.add(line); },
            choice: (sizes) => this.state.quality === 'auto' ? null : chunkChoice(this.state.quality, sizes),
            behind: () => this.state.delay,
            limit: (lines) => shareLimit(this.state.stream?.chosen, lines),
        });
        return session;
    }
    startChunks(fromRoomMs, prepared) {
        const link = this.joined?.chunks;
        if (!link)
            return;
        this.missingChunkTracks = [];
        this.disconnectMedia();
        if (this.chunksAgain)
            clearTimeout(this.chunksAgain);
        this.chunksAgain = null;
        this.chunksDue = false;
        const session = prepared?.link === link ? prepared.session : this.makeChunks(link);
        this.chunks = session;
        this.playback.joining();
        this.playback.beginChunks(() => session.look());
        this.nobodyOn = false;
        this.set({ media: 'connecting', chunks: true, behind: null });
        session.start(fromRoomMs);
        this.startPlayed();
    }
    startPlayed() {
        this.stopPlayed();
        this.playedStalls = 0;
        this.playedAt = Date.now();
        this.playedHealth.start();
        this.schedulePlayed(this.playedEvery);
    }
    stopPlayed() {
        if (this.playedTimer)
            clearTimeout(this.playedTimer);
        this.playedTimer = null;
        this.playedHealth.stop();
    }
    schedulePlayed(wait) {
        if (this.playedTimer)
            clearTimeout(this.playedTimer);
        this.playedTimer = setTimeout(() => {
            this.playedTimer = null;
            void this.sendPlayed();
        }, Math.max(0, wait));
    }
    playedSoon() {
        if (!this.chunks || this.playedSending)
            return;
        this.schedulePlayed(this.playedAt + PLAYED_MIN_MS - Date.now());
    }
    async sendPlayed() {
        const session = this.chunks;
        if (!session || this.playedSending)
            return;
        this.playedSending = true;
        try {
            const report = session.played();
            this.playedAt = Date.now();
            this.playedClient ?? (this.playedClient = describeClient(this.options.app ? { name: this.options.app.name, version: this.options.app.version ?? '' } : undefined, VERSION).catch(() => ({})));
            const client = await this.playedClient;
            const said = JSON.stringify(client);
            if (said !== this.playedClientSaid && said !== '{}') {
                report.client = client;
                this.playedClientSaid = said;
            }
            const health = await this.playedHealth.reading();
            if (Object.keys(health).length)
                report.health = health;
            while (JSON.stringify(report).length > PLAYED_MAX_BYTES && report.tracks.length > 0)
                report.tracks.pop();
            if (this.chunks !== session)
                return;
            const ack = await this.ack('played', { report });
            if (ack.ok && typeof ack.every === 'number' && Number.isFinite(ack.every))
                this.playedEvery = Math.min(300000, Math.max(PLAYED_MIN_MS, ack.every));
            if (ack.ok && ack.client === true)
                this.playedClientSaid = '';
            if (!ack.ok && ack.error === 'timeout')
                this.playedEvery = Math.max(this.playedEvery, PLAYED_SILENT_MS);
        }
        catch { }
        finally {
            this.playedSending = false;
            if (this.chunks === session)
                this.schedulePlayed(this.playedEvery - (Date.now() - this.playedAt));
        }
    }
    async renewChunks(origin = this.joined?.chunks?.origin ?? 'mesh') {
        const ack = await this.ack('chunks', { origin });
        if (!ack.ok && ack.error === 'not_viewer')
            this.chunksRefused = true;
        if (!ack.ok || !ack.chunks)
            return null;
        const was = this.joined?.chunks?.origin ?? 'mesh';
        if (this.joined)
            this.joined = { ...this.joined, chunks: ack.chunks };
        if ((ack.chunks.origin ?? 'mesh') !== was)
            this.playback.note('moved', new URL(ack.chunks.url).host);
        return ack.chunks;
    }
    chunksMove(p) {
        const session = this.chunks;
        if (!session || (p?.origin !== 'mesh' && p?.origin !== 'overflow') || typeof p.share !== 'number')
            return;
        if (this.chunksDraw >= p.share)
            return;
        session.move(p.origin).catch(() => { });
    }
    chunkPeople(people) {
        const you = this.state.you;
        if (you?.role === 'host' && this.studioHere() && people.some((p) => p.encoder)) {
            this.disconnectMedia();
            void this.connectMedia('publisher');
            return;
        }
        const own = (p) => you?.role === 'host' && personOf(p.identity) === you.identity;
        this.set({ elsewhere: people.some((p) => own(p) && p.role === 'host'), tiles: people.map((p) => ({
                identity: p.identity,
                name: p.name,
                avatar: p.avatar,
                role: p.role,
                local: false,
                camera: p.camera,
                screen: p.screen,
                audio: own(p) ? [] : [p.mic, p.screenAudio].filter((t) => t !== null),
                micMuted: p.micMuted,
                screenSound: p.screenAudio !== null,
                speaking: p.speaking,
                encoder: p.encoder,
            })) });
    }
    chunkStatus(status) {
        if (status.phase === 'failed') {
            this.chunksFailed(status.failed ?? 'failed');
            return;
        }
        if (status.phase === 'playing') {
            this.chunksUnplayed = 0;
            this.chunksWait = CHUNKS_AGAIN_MS;
        }
        const stalled = status.phase === 'buffering';
        this.playback.stalled(stalled);
        if (status.stalls > this.playedStalls) {
            this.playedStalls = status.stalls;
            this.playedSoon();
        }
        if (status.phase === 'waiting')
            this.watchUncut();
        else
            this.stopUncut();
        this.nobodyOn = status.phase === 'waiting' && status.nobody;
        const media = status.phase === 'playing' || status.phase === 'buffering' ? status.reconnecting ? 'reconnecting' : 'live' : this.nobodyOn ? 'live' : 'connecting';
        if (media === 'reconnecting' && this.state.media !== 'reconnecting')
            this.playback.note('reconnecting');
        else if (media === 'live' && this.state.media === 'reconnecting')
            this.playback.note('reconnected');
        this.set({
            media,
            stalled: stalled || status.moving,
            tooSlow: status.tooSlow,
            pictureComing: status.pictureComing,
            audioBlocked: status.audioBlocked,
            behind: status.behind,
            connection: status.connection,
        });
    }
    watchUncut() {
        if (this.chunksUncut)
            return;
        const watch = { since: null, timer: setInterval(() => {
                if (this.chunksUncut !== watch || !this.chunks)
                    return;
                if (this.state.stream?.state !== 'live') {
                    watch.since = null;
                    return;
                }
                watch.since ?? (watch.since = Date.now());
                if (Date.now() - watch.since < CHUNKS_UNCUT_MS)
                    return;
                this.stopUncut();
                this.chunksFailed('not cut');
            }, 1000) };
        this.chunksUncut = watch;
    }
    stopUncut() {
        if (this.chunksUncut)
            clearInterval(this.chunksUncut.timer);
        this.chunksUncut = null;
    }
    chunksFailed(reason) {
        this.missingChunkTracks = this.chunks?.missingTracks() ?? [];
        this.playback.note('error', 'chunks ' + reason);
        const lasting = /^(video |audio )?(codec|unsupported|media error|nothing drawn)/.test(reason);
        if (!reason.startsWith('uncut '))
            this.chunksDidNotPlay();
        this.chunksOffUntil = lasting ? Infinity : Date.now() + this.chunksWait;
        const nobody = this.nobodyOn;
        this.disconnectMedia();
        if (this.state.stream?.state === 'live') {
            this.nobodyOn = nobody;
            if (nobody)
                this.set({ media: 'live' });
            void this.connectMedia(this.state.you?.role === 'host' ? 'publisher' : 'viewer');
        }
        if (!lasting)
            this.chunksLater();
    }
    chunksDidNotPlay() {
        this.chunksWait = Math.min(CHUNKS_AGAIN_MOST_MS, CHUNKS_AGAIN_MS * 2 ** this.chunksUnplayed);
        this.chunksUnplayed++;
    }
    outOfSight() {
        return globalThis.document?.visibilityState === 'hidden';
    }
    chunksLater() {
        if (this.chunksAgain)
            clearTimeout(this.chunksAgain);
        this.chunksAgain = setTimeout(() => {
            this.chunksAgain = null;
            void this.chunksBack();
        }, this.chunksWait);
    }
    async chunksBack() {
        const room = this.room;
        if (!room || this.chunks || this.state.stream?.state !== 'live' || this.chunksOffUntil === Infinity)
            return;
        if (this.outOfSight()) {
            this.chunksDue = true;
            return;
        }
        const host = this.state.you?.role === 'host';
        if (host && !this.hostMayChunks())
            return;
        this.chunksOffUntil = 0;
        let prepared;
        let playable = false;
        if ((!host || await this.hostLink()) && this.chunksUsable()) {
            playable = await this.chunksPlayNow(async (link, base, people, signal) => {
                const held = this.playingHold();
                const sender = people.filter(p => p.role === 'host' || p.role === 'guest');
                const element = this.state.tiles.find(t => !t.local && t.camera)?.camera?.attachedElements?.[0];
                if (held === undefined || held < CHUNKS_RETURN_HOLD_MS || sender.length !== 1 || !element?.clientHeight
                    || !sender[0].camera || sender[0].camera_muted || sender[0].screen || sender[0].screen_audio || this.outOfSight())
                    return;
                const session = this.makeChunks(link);
                await session.prepare(base, sender[0], element, signal);
                prepared = { link, session };
            });
            if (playable && !await mediaOpens(CHUNKS_OPENS_MS)) {
                playable = false;
                if (!this.outOfSight())
                    this.chunksDidNotPlay();
                this.trace.add('chunks: not back yet, no buffer opened here in ' + CHUNKS_OPENS_MS / 1000 + ' s');
            }
        }
        if (this.stopped || this.room !== room || this.chunks || this.state.stream?.state !== 'live')
            return;
        if (host ? !this.hostMayChunks() : !this.watchingOnly())
            return;
        if (this.outOfSight()) {
            this.chunksDue = true;
            return;
        }
        if (playable) {
            const held = this.playingHold();
            if (held === undefined || held >= CHUNKS_RETURN_HOLD_MS) {
                this.startChunks(held, held === undefined ? undefined : prepared);
                return;
            }
            this.trace.add('chunks: room still playing closer to live, hold ' + held + ' ms');
        }
        this.chunksOffUntil = Date.now() + this.chunksWait;
        this.chunksLater();
    }
    playingHold() {
        if (!this.watchingOnly() || this.state.media !== 'live' || this.state.stalled || this.state.tooSlow)
            return;
        const playing = this.state.tiles.some(t => !t.local && [t.camera, t.screen, ...t.audio].some(track => track?.attachedElements?.some(el => !el.paused && el.readyState >= 2)));
        if (!playing)
            return;
        const { video, audio } = this.playback.snapshot();
        const holds = [video?.bufferMs ?? 0, audio?.bufferMs ?? 0].filter(ms => ms > 0);
        return Math.min(ROOM_VIDEO_MS, ...holds);
    }
    async chunksPlayNow(prepare) {
        this.checkingChunks?.abort();
        const check = this.checkingChunks = new AbortController();
        const timer = setTimeout(() => check.abort(), CHUNKS.indexTimeoutMs);
        const options = { cache: 'no-store', signal: check.signal };
        try {
            let link = this.joined.chunks;
            const playing = !this.room || !this.missingChunkTracks.length ? [] : this.state.tiles
                .flatMap(t => t.local ? [] : [t.camera, t.screen, ...t.audio])
                .flatMap(t => t?.attachedElements ?? [])
                .filter(el => !el.paused && el.readyState >= 2)
                .map(el => ({ el, time: el.currentTime }));
            let sent = Date.now();
            let res = await fetch(link.url + 'index.json', options);
            if (canRenewLink(res.status, link.origin)) {
                await res.body?.cancel();
                const renewed = await this.renewChunks(link.origin);
                if (renewed) {
                    link = renewed;
                    sent = Date.now();
                    res = await fetch(link.url + 'index.json', options);
                }
            }
            if (!res.ok) {
                await res.body?.cancel();
                return false;
            }
            const base = res.redirected && res.url.endsWith('/index.json') ? res.url.slice(0, -'index.json'.length) : link.url;
            const index = await res.json();
            if (index.webm !== true && soundType() === SOUND_WEBM)
                return false;
            const roundTrip = Date.now() - sent;
            const publishers = index.publishers ?? [];
            if (this.state.you?.role === 'host' && this.studioHere() && publishers.some((p) => p.identity === INGEST_IDENTITY))
                return false;
            if (!stageReady(publishers) || publishers.some((p) => notCut(p).length > 0))
                return false;
            for (const id of this.missingChunkTracks) {
                const publisher = publishers.find(p => (p.role === 'host' || p.role === 'guest')
                    && (p.screen_audio === id || (p.mic === id && !p.mic_muted) || (p.camera === id && !p.camera_muted)));
                if (publisher && !await hasMedia(base, id, publisher.camera === id, check.signal))
                    return false;
            }
            if (roundTrip > CHUNKS_RETURN_RTT_MS && !this.state.tooSlow && !this.state.stalled
                && playing.some(({ el, time }) => !el.paused && el.currentTime > time)) {
                this.trace.add('chunks: room still playing, return waits for a shorter round trip than ' + roundTrip + ' ms');
                return false;
            }
            if (playing.length && !check.signal.aborted)
                await prepare?.(link, base, publishers, check.signal);
            return !check.signal.aborted;
        }
        catch (e) {
            check.abort();
            return false;
        }
        finally {
            clearTimeout(timer);
            if (this.checkingChunks === check)
                this.checkingChunks = null;
        }
    }
    backToLive() {
        this.chunks?.backToLive();
    }
    connectMedia(as, seat) {
        const joining = this.joinRoom(as, seat);
        this.connectingMedia = joining;
        void joining.then(() => { if (this.connectingMedia === joining)
            this.connectingMedia = null; });
        return joining;
    }
    async publisherRoom() {
        const connected = this.lk?.ConnectionState.Connected;
        if (this.room && (connected === undefined || this.room.state === connected))
            return this.room;
        if (this.connectingMedia) {
            const room = await this.connectingMedia;
            if (room && room === this.room)
                return room;
        }
        if (this.state.you?.role !== 'host')
            return this.room;
        return this.connectMedia('publisher');
    }
    async sendHere() {
        if (!this.live() || this.state.encoder || !this.publishing())
            return false;
        const room = await this.publisherRoom();
        if (!room || !this.publishing())
            return false;
        await this.publishUnpublished(room);
        this.set({ sentHere: true });
        this.rememberSending();
        return true;
    }
    async joinRoom(as, seat) {
        if (!this.joined)
            return null;
        if (as === 'viewer' && !seat && this.chunksUsable()) {
            this.startChunks();
            return null;
        }
        if (!seat) {
            if (Date.now() - this.joinedAt > SEAT_FRESH_MS && !await this.renewSeats())
                return null;
            seat = this.joined.media;
        }
        let lk;
        try {
            lk = await this.media();
        }
        catch (e) {
            this.mediaFailed(as);
            return null;
        }
        if (this.stopped || (as === 'viewer' && this.state.stream?.state !== 'live'))
            return null;
        const nobody = this.nobodyOn;
        this.disconnectMedia();
        const density = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
        const pixelDensity = Math.min(1.5, density);
        this.pixelDensity = pixelDensity;
        this.screenDensity = Math.min(2, density) * SCREEN_OVER;
        const room = new (this.options.Room ?? lk.Room)({ adaptiveStream: { pixelDensity }, dynacast: true, singlePeerConnection: false, disconnectOnPageLeave: false,
            meshUploadMostKbps: UPLOAD_MOST_KBPS,
            meshKeepUpload: true });
        this.room = room;
        this.leaveWithPage();
        this.wireRoom(room, lk);
        this.playback.joining();
        this.set({ media: this.state.media === 'waiting' && this.state.waitUntil === null ? 'waiting' : nobody ? 'live' : 'connecting', waitUntil: null });
        const options = {
            autoSubscribe: true,
            meshJoinBudgetMs: MESH_JOIN_BUDGET_MS,
            onMeshWait: (wait) => {
                if (this.room === room)
                    this.set({ media: 'waiting', waitUntil: wait.until });
            },
            ...(this.options.app ? { meshApp: this.options.app } : {})
        };
        const fullCheck = as === 'viewer' ? setTimeout(() => {
            if (this.room === room && this.state.media === 'connecting' && this.full())
                this.set({ media: 'waiting', waitUntil: null });
        }, FULL_AFTER_MS) : null;
        this.seatUrl = seat.url;
        this.joining = room;
        try {
            await room.connect(seat.url, seat.token, options);
        }
        catch (e) {
            if (this.room === room) {
                this.clearWaitingSounds();
                this.room = null;
                this.mediaFailed(as, true);
            }
            return null;
        }
        finally {
            if (this.joining === room)
                this.joining = null;
            if (fullCheck)
                clearTimeout(fullCheck);
        }
        if (this.room !== room) {
            await room.disconnect();
            return null;
        }
        this.mediaRetries = 0;
        this.set({ media: 'live', waitUntil: null, audioBlocked: !room.canPlaybackAudio, ...(this.state.error === 'media_unreachable' ? { error: null } : {}) });
        this.refreshTiles();
        this.followPictures(room);
        this.playback.begin(room, seat.url, this.ownHold());
        return room;
    }
    full() {
        return this.state.audience !== null && this.state.viewers >= this.state.audience;
    }
    mediaFailed(as, refused = false) {
        const full = refused && as === 'viewer' && this.full();
        if (!full)
            this.playback.note('error', as === 'viewer' ? 'media_unreachable' : 'publish_failed');
        this.set(full
            ? { media: 'waiting', waitUntil: null, ...(this.state.error === 'media_unreachable' ? { error: null } : {}) }
            : { media: 'off', waitUntil: null, error: as === 'viewer' ? 'media_unreachable' : 'publish_failed' });
        if (as !== 'viewer')
            return;
        const delay = full ? FULL_RETRY_MS : Math.min(MEDIA_RETRY_MAX_MS, MEDIA_RETRY_MS * 2 ** this.mediaRetries++);
        this.watch(delay + this.random() * LIVE_JITTER_MS);
    }
    wireRoom(room, { RoomEvent, DisconnectReason }) {
        const refresh = () => {
            if (this.room !== room)
                return;
            this.refreshTiles();
            this.shareRoom();
        };
        for (const event of [
            RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed,
            RoomEvent.TrackUnsubscribed, RoomEvent.TrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished,
            RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged, RoomEvent.ParticipantMetadataChanged,
            RoomEvent.ParticipantNameChanged
        ]) {
            room.on(event, refresh);
        }
        room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
            if (this.room !== room)
                return;
            this.capQuality(publication);
            this.holdArrivals(track, participant);
            this.keepEncoderOn(publication, participant);
            if (this.state.tooSlow)
                this.pictureOff(publication);
            this.findEncoder(publication, participant);
        });
        room.on(RoomEvent.LocalTrackPublished, (publication) => {
            if (this.room === room)
                this.playback.note('published', String(publication?.source ?? ''));
        });
        room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
            if (this.room === room)
                this.playback.note('unpublished', String(publication?.source ?? ''));
        });
        room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
            if (this.room === room && participant?.isLocal)
                this.set({ connection: healthOf(quality) });
        });
        room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
            if (this.room === room)
                this.set({ audioBlocked: !room.canPlaybackAudio });
        });
        room.on(RoomEvent.Reconnecting, () => {
            if (this.room !== room)
                return;
            this.playback.note('reconnecting');
            this.set({ media: 'reconnecting' });
            this.lookAgain(RECONNECT_GIVE_UP_MS);
        });
        room.on(RoomEvent.Reconnected, () => {
            if (this.room !== room)
                return;
            this.playback.note('reconnected');
            this.set({ media: 'live' });
            this.lookAgain(FLOW_CHECK_MS);
        });
        room.on(RoomEvent.Disconnected, (reason) => {
            if (this.room !== room || this.joining === room)
                return;
            this.clearWaitingSounds();
            this.room = null;
            this.playback.end();
            this.playback.note('left', reason === undefined ? undefined : String(DisconnectReason[reason] ?? reason));
            this.set({ media: 'off', tiles: this.previewTiles(), screenSharing: this.screenTracks.length > 0, connection: 'unknown', elsewhere: false });
            if (reason !== DisconnectReason.ROOM_DELETED && reason !== DisconnectReason.CLIENT_INITIATED
                && this.state.stream?.state === 'live' && this.state.you?.role === 'viewer' && !this.state.onStage) {
                this.watch(1000 + this.random() * LIVE_JITTER_MS);
            }
            if (reason !== DisconnectReason.ROOM_DELETED && reason !== DisconnectReason.CLIENT_INITIATED
                && this.state.stream?.state === 'live' && this.state.you?.role === 'host' && (this.localTracks.length > 0 || this.screenTracks.length > 0)) {
                setTimeout(() => { if (!this.stopped && !this.room)
                    void this.sendHere(); }, 1000);
            }
        });
    }
    leaveWithPage() {
        if (this.onPageGone || typeof globalThis.addEventListener !== 'function')
            return;
        this.onPageGone = () => {
            const room = this.room ?? this.joining;
            if (room)
                void room.disconnect();
        };
        globalThis.addEventListener('pagehide', this.onPageGone);
    }
    disconnectMedia() {
        this.checkingChunks?.abort();
        this.checkingChunks = null;
        if (this.watchTimer) {
            clearTimeout(this.watchTimer);
            this.watchTimer = null;
        }
        if (this.stallTimer) {
            clearTimeout(this.stallTimer);
            this.stallTimer = null;
        }
        this.stopFollowing();
        this.clearWaitingSounds();
        this.playback.end();
        this.forgetSlow();
        const room = this.room;
        this.room = null;
        this.shared = null;
        if (room && room.state !== this.lk?.ConnectionState.Disconnected)
            void room.disconnect();
        const chunks = this.chunks;
        this.chunks = null;
        chunks?.stop();
        this.stopPlayed();
        this.stopUncut();
        this.nobodyOn = false;
        this.set({ media: 'off', waitUntil: null, tiles: this.previewTiles(), connection: 'unknown', elsewhere: false, stalled: false, tooSlow: false, pictureComing: false, chunks: false, behind: null });
    }
    pictureTooSlow() {
        const room = this.room;
        if (!room || this.state.tooSlow || this.state.you?.role !== 'viewer' || this.state.onStage)
            return;
        if (this.slowKept)
            clearTimeout(this.slowKept);
        this.slowKept = null;
        const wait = Math.min(TOO_SLOW_RETRY_MAX_MS, TOO_SLOW_RETRY_MS * 2 ** this.slowTries++);
        this.playback.note('picture-off', String(wait));
        this.set({ tooSlow: true });
        for (const participant of room.remoteParticipants.values()) {
            for (const publication of participant.trackPublications.values())
                this.pictureOff(publication);
        }
        if (this.slowTimer)
            clearTimeout(this.slowTimer);
        this.slowTimer = setTimeout(() => {
            this.slowTimer = null;
            this.retryPicture();
        }, wait);
    }
    retryPicture() {
        if (this.slowTimer)
            clearTimeout(this.slowTimer);
        this.slowTimer = null;
        if (!this.state.tooSlow)
            return;
        this.playback.note('picture-retry');
        this.set({ tooSlow: false, pictureComing: !!this.chunks });
        this.chunks?.retryPicture();
        for (const participant of this.room?.remoteParticipants.values() ?? []) {
            for (const publication of participant.trackPublications.values())
                this.pictureOn(publication);
        }
        if (this.slowKept)
            clearTimeout(this.slowKept);
        this.slowKept = setTimeout(() => {
            this.slowKept = null;
            this.slowTries = 0;
        }, TOO_SLOW_KEPT_MS);
    }
    forgetSlow() {
        if (this.slowTimer)
            clearTimeout(this.slowTimer);
        if (this.slowKept)
            clearTimeout(this.slowKept);
        this.slowTimer = this.slowKept = null;
        this.slowTries = 0;
    }
    pictureOff(publication) {
        const remote = publication;
        if (publication.kind === this.lk?.Track.Kind.Video)
            remote.setEnabled?.(false);
    }
    pictureOn(publication) {
        const remote = publication;
        if (publication.kind !== this.lk?.Track.Kind.Video)
            return;
        remote.setEnabled?.(true);
        if (remote.requestedDisabled === false && typeof remote.emitTrackUpdate === 'function') {
            remote.requestedDisabled = undefined;
            remote.emitTrackUpdate();
        }
    }
    followSight() {
        const doc = globalThis.document;
        if (!doc || this.onSight)
            return;
        this.onSight = () => {
            if (doc.visibilityState === 'hidden') {
                this.hideLater();
                return;
            }
            this.unhide();
            if (this.room)
                this.lookAgain(FLOW_CHECK_MS);
            if (this.chunksDue) {
                this.chunksDue = false;
                void this.chunksBack();
            }
        };
        doc.addEventListener('visibilitychange', this.onSight);
        if (doc.visibilityState === 'hidden')
            this.hide();
    }
    followSound() {
        const doc = globalThis.document;
        if (!doc || this.onSound)
            return;
        this.onSound = (e) => {
            const room = this.room;
            const element = e.target;
            if (!room || room.canPlaybackAudio || !element || element.muted)
                return;
            const ours = [...room.remoteParticipants.values()].some((p) => [...p.trackPublications.values()]
                .some((t) => t.track?.kind === 'audio' && (t.track.attachedElements ?? []).includes(element)));
            if (!ours)
                return;
            this.trace.add('sound plays where it was blocked: the room starts it');
            room.startAudio().catch(() => { }).finally(() => {
                if (this.room === room)
                    this.set({ audioBlocked: !room.canPlaybackAudio });
            });
        };
        doc.addEventListener('playing', this.onSound, true);
    }
    hideLater() {
        if (this.hidden || this.hiddenTimer)
            return;
        this.hiddenTimer = setTimeout(() => {
            this.hiddenTimer = null;
            this.hide();
        }, HIDDEN_AFTER_MS);
    }
    hide() {
        this.hidden = true;
        this.capAll();
    }
    unhide() {
        if (this.hiddenTimer)
            clearTimeout(this.hiddenTimer);
        this.hiddenTimer = null;
        if (!this.hidden)
            return;
        this.hidden = false;
        this.capAll();
    }
    keepHidden(pictures) {
        const kept = pictures === 'low';
        if (kept === this.hiddenKept)
            return;
        this.hiddenKept = kept;
        this.capAll();
    }
    followNetwork() {
        if (this.onNetwork || typeof globalThis.addEventListener !== 'function')
            return;
        this.onNetwork = () => {
            const offline = globalThis.navigator?.onLine === false;
            if (offline === this.state.offline)
                return;
            this.set({ offline });
            this.playback.note(offline ? 'offline' : 'online');
            if (offline)
                return;
            if (this.requestingJoin || (this.joinTimer && this.joinsLost > 0)) {
                void this.join();
                return;
            }
            this.retryPicture();
            if (this.room)
                this.lookAgain(FLOW_CHECK_MS);
            else if (this.state.you?.role === 'viewer' && !this.state.onStage && this.video && !this.away)
                this.watch(0);
        };
        globalThis.addEventListener('online', this.onNetwork);
        globalThis.addEventListener('offline', this.onNetwork);
        if (globalThis.navigator?.onLine === false)
            this.onNetwork();
    }
    lookAgain(delayMs) {
        if (this.stallTimer)
            clearTimeout(this.stallTimer);
        this.stallTimer = setTimeout(() => {
            this.stallTimer = null;
            void this.rejoinStalled();
        }, delayMs);
    }
    async rejoinStalled() {
        const room = this.room;
        if (!room || this.stopped || this.state.you?.role !== 'viewer' || this.state.onStage || this.state.stream?.state !== 'live')
            return;
        if (this.state.media !== 'reconnecting') {
            if (this.state.media !== 'live' || await this.arriving(room))
                return;
        }
        if (this.room !== room || this.stopped)
            return;
        this.playback.note('rejoined', this.state.media);
        this.disconnectMedia();
        this.watch(0);
    }
    async arriving(room) {
        const before = await this.bytesIn(room);
        if (before === null)
            return true;
        await new Promise((resolve) => setTimeout(resolve, FLOW_SAMPLE_MS));
        if (this.room !== room)
            return true;
        const after = await this.bytesIn(room);
        return after === null || after > before;
    }
    async bytesIn(room) {
        let total = null;
        for (const participant of room.remoteParticipants.values()) {
            for (const publication of participant.trackPublications.values()) {
                const remote = publication;
                const track = remote.track;
                if (!track?.getRTCStatsReport || remote.isMuted || remote.isSubscribed === false || remote.isEnabled === false)
                    continue;
                const report = await track.getRTCStatsReport().catch(() => undefined);
                if (!report)
                    continue;
                total ?? (total = 0);
                report.forEach((stat) => {
                    if (stat.type === 'inbound-rtp')
                        total = (total ?? 0) + (Number(stat.bytesReceived) || 0);
                });
            }
        }
        return total;
    }
    capQuality(publication) {
        const lk = this.lk;
        const remote = publication;
        if (!lk || publication.kind !== lk.Track.Kind.Video || typeof remote.setVideoQuality !== 'function')
            return;
        const choice = this.state.quality;
        const { VideoQuality } = lk;
        const layers = layersOf(publication);
        const low = this.hiddenLow(layers);
        const held = this.picturesHeld;
        const shared = this.sharedLayer(publication, layers);
        const layer = low && this.hidden && !held ? layers[layers.length - 1].quality
            : shared ?? (choice === 'auto' ? layers[0]?.quality ?? 'high' : chosenLayer(choice, layers));
        remote.setVideoQuality(layer === 'low' ? VideoQuality.LOW : layer === 'medium' ? VideoQuality.MEDIUM : VideoQuality.HIGH);
        const track = remote.track;
        const settings = track?.adaptiveStreamSettings;
        const density = choice !== 'auto' || shared !== null ? CHOSEN_DENSITY : publication.source === lk.Track.Source.ScreenShare ? this.screenDensity : this.pixelDensity;
        if (!track || !settings)
            return;
        const resized = settings.pixelDensity !== density;
        const pause = !low && !held;
        const turned = (settings.pauseVideoInBackground ?? true) !== pause;
        if (!resized && !turned)
            return;
        track.adaptiveStreamSettings = { ...settings, pixelDensity: density, pauseVideoInBackground: pause };
        if (resized)
            track.updateDimensions?.();
        if (turned)
            track.updateVisibility?.();
    }
    sharedLayer(publication, layers) {
        const id = publication.trackSid;
        const at = this.shared?.at.get(id);
        const wants = this.shared?.pictures.find((p) => p.id === id)?.wants;
        return at === undefined || wants === undefined || at <= wants ? null : layers[at]?.quality ?? null;
    }
    shareRoom() {
        const { room, lk } = this;
        const before = this.shared;
        if (!room || !lk) {
            this.shared = null;
            return;
        }
        const pictures = [];
        let lines = 0;
        for (const participant of room.remoteParticipants.values())
            for (const publication of participant.trackPublications.values()) {
                if (publication.kind !== lk.Track.Kind.Video || publication.isMuted || !publication.track)
                    continue;
                const layers = layersOf(publication);
                const shown = [...(publication.track.attachedElements ?? [])].sort((a, b) => b.clientHeight - a.clientHeight)[0];
                if (!shown || !(shown.clientHeight > 0) || layers.length === 0 || layers.some((l) => !(l.height > 0)))
                    continue;
                const density = publication.source === lk.Track.Source.ScreenShare ? this.screenDensity : this.pixelDensity;
                const height = shown.clientHeight * density;
                const chosen = this.state.quality === 'auto' ? null : chosenLayer(this.state.quality, layers);
                const wants = chosen === null ? fitOf(layers, height) : Math.max(0, layers.findIndex((l) => l.quality === chosen));
                pictures.push({ id: publication.trackSid, sizes: layers.map((l) => ({ lines: l.height, kbps: l.kbps ?? usualKbps(Math.min(l.height, l.width || l.height)) })), wants, width: shown.clientWidth * density, height });
                lines = Math.max(lines, Math.min(layers[0].width || Infinity, layers[0].height));
            }
        this.shared = shareOut(pictures, shareLimit(this.state.stream?.chosen, lines), before);
        if (this.shared.at === before?.at || pictures.length < 2 && (before?.pictures.length ?? 0) < 2)
            return;
        this.capAll();
    }
    hiddenLow(layers) {
        const smallest = layers[layers.length - 1];
        return this.hiddenKept && !this.handheld
            && !!smallest && smallest.height > 0 && Math.min(smallest.width, smallest.height) <= HIDDEN_LOW_SIDE;
    }
    openTogether(track, participant) {
        if (!participant || !this.waitingSounds.size || !this.handheld
            || !/iPhone|iPad|iPod|Macintosh/i.test(globalThis.navigator?.userAgent ?? ''))
            return false;
        const source = this.lk.Track.Source;
        const mic = participant.getTrackPublication(source.Microphone);
        const camera = participant.getTrackPublication(source.Camera);
        if (!camera?.track || camera.isMuted || !mic?.track || mic.isMuted
            || (track !== camera.track && track !== mic.track)
            || !this.waitingSounds.has(mic.track) || this.readySounds.has(mic.track)
            || camera.track.attachedElements?.some(el => el.readyState >= 2))
            return false;
        const video = camera.track.receiver;
        const audio = mic.track.receiver;
        if (!video || !('jitterBufferTarget' in video) || !audio || !('jitterBufferTarget' in audio))
            return false;
        video.jitterBufferTarget = ROOM_MIN_MS;
        audio.jitterBufferTarget = ROOM_MIN_MS;
        this.openingSounds.add(audio);
        return true;
    }
    holdArrivals(track, participant) {
        const receiver = track.receiver;
        if (!receiver || !('jitterBufferTarget' in receiver))
            return;
        try {
            const sound = String(track.kind) === 'audio';
            if (!this.openTogether(track, participant))
                receiver.jitterBufferTarget = sound ? this.baseHold() : this.ownHold();
            if (sound)
                this.soundFills = Math.max(this.soundFills, this.baseHold());
        }
        catch { }
    }
    keepEncoderOn(publication, participant) {
        const remote = publication;
        if (participant?.identity !== INGEST_IDENTITY || this.state.you?.role !== 'host' || publication.kind !== this.lk?.Track.Kind.Video)
            return;
        remote.setEnabled?.(true);
    }
    findEncoder(publication, participant) {
        if (participant?.identity !== INGEST_IDENTITY || this.state.you?.role !== 'host' || publication.kind !== this.lk?.Track.Kind.Video)
            return;
        if (this.state.encoder || this.findingEncoder || this.localTracks.length > 0 || this.screenTracks.length > 0)
            return;
        const was = this.sentBefore();
        if (was?.camera || was?.microphone)
            return;
        this.findingEncoder = true;
        void this.ack('ingest', this.asksKey()).then((reply) => {
            if (reply.ok && !this.state.encoder && !this.stopped)
                this.set({ encoder: this.encoderOf(reply), ...this.sendQualities(true) });
        }).finally(() => { this.findingEncoder = false; });
    }
    encoderOf({ key, path, rtmp, rtmp_most, refused }) {
        this.rtmpMost = rtmp && rtmp_most && LINES[rtmp_most] > LINES[ENCODER_MOST] ? rtmp_most : ENCODER_MOST;
        return { url: this.options.cloud.replace(/\/$/, '') + path, key, ...(rtmp ? { rtmp } : {}), ...(this.rtmpMost === ENCODER_MOST ? {} : { rtmpMost: this.rtmpMost }), ...(refused ? { refused: this.refusedNow(refused) } : {}) };
    }
    encoderMost() {
        return this.encoderWay === 'rtmp' ? this.rtmpMost ?? '2160p' : ENCODER_MOST;
    }
    setEncoderWay(way) {
        if (way === this.encoderWay)
            return;
        this.encoderWay = way;
        if (!this.state.encoder)
            return;
        const { sendQuality, sendDetail } = this.sendQualities();
        if (sendQuality !== this.state.sendQuality || sendDetail !== this.state.sendDetail)
            this.set({ sendQuality, sendDetail });
        this.encoderChoice();
    }
    asksKey() {
        return { ...this.declared(true), ...(this.encoderWay === 'rtmp' ? { over: 'rtmp' } : {}) };
    }
    refusedNow(refused) {
        if (this.refusedTimer)
            clearTimeout(this.refusedTimer);
        this.refusedTimer = setTimeout(() => this.encoderIn(), REFUSED_SHOWN_MS);
        return refused;
    }
    encoderComes() {
        if (!this.state.encoder || this.state.tiles.some((t) => t.encoder))
            return;
        this.encoderIn();
        this.refusedTimer = setTimeout(() => this.encoderIn(), COMING_SHOWN_MS);
        this.set({ encoder: { ...this.state.encoder, coming: true } });
    }
    encoderIn() {
        if (this.refusedTimer)
            clearTimeout(this.refusedTimer);
        this.refusedTimer = null;
        if (!this.state.encoder?.refused && !this.state.encoder?.coming)
            return;
        const { refused, coming, ...encoder } = this.state.encoder;
        this.set({ encoder });
    }
    declared(encoder = this.state.encoder !== null) {
        if (encoder) {
            const { sendQuality, sendDetail } = this.sendQualities(true);
            return { q: sendQuality, d: sendDetail };
        }
        const { sendQuality, sendDetail, lowered } = this.state;
        return { q: lower(sendQuality, lowered ?? '2160p'), d: sendDetail };
    }
    watchingOnly() {
        return this.state.you?.role === 'viewer' && !this.state.onStage;
    }
    ownHold() {
        return this.watchingOnly() ? Math.max(this.viewerHold.ms, webrtcHoldMs(this.state.delay)) : STAGE_JITTER_BUFFER_MS;
    }
    baseHold() {
        if (!this.watchingOnly())
            return STAGE_JITTER_BUFFER_MS;
        const hold = Math.max(VIEWER_HOLDS_MS[0], webrtcHoldMs(this.state.delay));
        return Math.min(hold, ROOM_VIDEO_MS - SOUND_LEAD_MS);
    }
    soundReady(track, participant) {
        if (this.readySounds.has(track))
            return true;
        const receiver = track.receiver;
        if (!this.watchingOnly() || this.state.delay === null || !receiver
            || !('jitterBufferTarget' in receiver) || track.attachedElements?.length) {
            this.readySounds.add(track);
            return true;
        }
        if (!this.waitingSounds.has(track)) {
            const sources = this.lk.Track.Source;
            const screen = participant.getTrackPublication(sources.ScreenShareAudio)?.track === track;
            const play = () => {
                this.readySounds.add(track);
                this.refreshTiles();
            };
            const move = (ms) => {
                if (ms === null)
                    this.waitingSounds.delete(track);
                if (this.openingSounds.delete(receiver))
                    try {
                        receiver.jitterBufferTarget = this.baseHold();
                    }
                    catch { }
                const publication = participant.getTrackPublication(screen ? sources.ScreenShare : sources.Camera);
                const video = publication?.track;
                const r = video?.receiver;
                if (!r || !('jitterBufferTarget' in r))
                    return true;
                const target = ms ?? this.ownHold();
                if (r.jitterBufferTarget !== target)
                    try {
                        r.jitterBufferTarget = target;
                    }
                    catch { }
                return publication?.isMuted || !video?.attachedElements?.length || video.attachedElements.some(el => el.readyState >= 2);
            };
            this.waitingSounds.set(track, fillSound(receiver, this.baseHold(), play, move));
        }
        return false;
    }
    clearWaitingSounds() {
        for (const cancel of this.waitingSounds.values())
            cancel();
        this.waitingSounds.clear();
    }
    looked(look) {
        if (look.chunks) {
            this.countPlayed(look);
            return;
        }
        if (this.soundFills > 0 && look.sound.samples > 0) {
            this.soundMoved(this.soundFills);
            this.soundFills = 0;
        }
        this.shareRoom();
        const counted = look.at < this.soundSettlesAt ? { ...look, sound: { ...look.sound, stretched: 0 } } : look;
        this.countPlayed(counted);
        this.heard(counted);
        if (!this.watchingOnly())
            return;
        const change = this.viewerHold.look(look);
        if (change)
            this.holdMoved(change);
    }
    holdMoved(change) {
        this.holdAgain();
        this.playback.note('hold', String(change.to));
        const why = change.up
            ? `froze ${change.freezes}x ${secondsOf(change.frozenMs ?? 0)} in ${TROUBLE_WINDOW_MS / 1000} s, ${change.lost} packets lost, ${change.nacks} asked again`
            : `${Math.round((change.cleanMs ?? 0) / 60000)} min without trouble`;
        this.trace.add(`hold ${change.from} -> ${change.to} ms: ${why}${this.pictureSize(', picture ')}`);
    }
    holdAgain() {
        for (const participant of this.room?.remoteParticipants.values() ?? []) {
            for (const publication of participant.trackPublications.values()) {
                if (publication.track && String(publication.kind) === 'video')
                    this.holdArrivals(publication.track);
            }
        }
    }
    pictureSize(before) {
        const height = this.playback.snapshot().video?.height ?? 0;
        return height > 0 ? `${before}${height}p` : '';
    }
    soundMoved(ms) {
        this.soundSettlesAt = Math.max(this.soundSettlesAt, Date.now() + Math.abs(ms) * SOUND_SETTLE_PER_MS + SOUND_SETTLE_EXTRA_MS);
    }
    heard(look) {
        this.soundWindow.push({ at: look.at, ...look.sound });
        this.soundWindow = this.soundWindow.filter((s) => look.at - s.at < SOUND_WINDOW_MS);
        if (this.soundWindow.length < SOUND_LOOKS)
            return;
        const sum = this.soundWindow.reduce((a, s) => ({ samples: a.samples + s.samples, madeUp: a.madeUp + s.madeUp, stretched: a.stretched + s.stretched }), { samples: 0, madeUp: 0, stretched: 0 });
        if (sum.samples <= 0)
            return;
        const madeUp = sum.madeUp / sum.samples * 100, stretched = sum.stretched / sum.samples * 100;
        if (madeUp < SOUND_BROKEN_PCT && stretched < SOUND_BROKEN_PCT)
            return;
        const starts = this.soundBrokeAt === null || look.at - this.soundBrokeAt >= SOUND_QUIET_MS;
        this.soundBrokeAt = look.at;
        if (!starts)
            return;
        this.trace.add(`sound trouble: ${tenths(madeUp)}% made up, ${tenths(stretched)}% stretched in ${SOUND_WINDOW_MS / 1000} s`
            + `${this.pictureSize(', picture ')}, hold ${this.ownHold()} ms`);
    }
    traceEvent(event) {
        const detail = event.detail ? ' ' + event.detail : '';
        switch (event.kind) {
            case 'joining':
            case 'hold':
                return;
            case 'joined': {
                const server = this.playback.snapshot().server;
                const node = (server?.node ?? '?') + (server?.region ? ' (' + server.region + ')' : '');
                this.trace.add(`joined${detail} as ${this.state.you?.role ?? '?'}${this.state.onStage ? ' on stage' : ''}, node ${node}, hold ${this.ownHold()} ms`);
                return;
            }
            case 'first-frame': {
                const video = this.playback.snapshot().video;
                this.trace.add(`first picture in ${secondsOf(Number(event.detail))}` + (video ? `, ${video.codec ?? '?'} ${video.height}p` : ''));
                return;
            }
            case 'stalled':
                this.trace.add(`picture stopped${this.pictureSize(' at ')}`);
                return;
            case 'resumed':
                this.trace.add(`picture back after ${secondsOf(Number(event.detail))}${this.pictureSize(' at ')}`);
                return;
            default:
                this.trace.add(event.kind + detail);
        }
    }
    countPlayed(look) {
        const p = this.played;
        if (p.since === 0) {
            const session = this.playback.snapshot().session;
            this.played = { ...p, since: look.at, stalls: session.stalls, stalledMs: session.stalledMs };
        }
        this.played.freezes += look.freezes;
        this.played.frozenMs += look.frozenMs;
        this.played.sizeFreezes += look.sizeFreezes;
        this.played.sizeFrozenMs += look.sizeFrozenMs;
        this.played.lost += look.lost;
        this.played.got += look.got;
        this.played.soundSamples += look.sound.samples;
        this.played.soundMadeUp += look.sound.madeUp;
        this.played.soundStretched += look.sound.stretched;
        if (look.height > 0)
            this.played.height = look.height;
        if (look.at - this.played.since >= TRACE_SUMMARY_MS)
            this.summarize(false, look.at);
    }
    summarize(last, at = Date.now()) {
        const p = this.played;
        if (p.since === 0)
            return;
        const stats = this.playback.snapshot();
        const stalls = stats.session.stalls - p.stalls, stalledMs = stats.session.stalledMs - p.stalledMs;
        const packets = p.lost + p.got;
        const lossPct = shareOf(p.lost, packets);
        const madeUpPct = shareOf(p.soundMadeUp, p.soundSamples), stretchedPct = shareOf(p.soundStretched, p.soundSamples);
        const freezes = p.freezes + p.sizeFreezes;
        const chunks = stats.chunks ?? null;
        const held = this.watchingOnly() && !chunks ? this.ownHold() : 0;
        if (freezes > 0 || stalls > 0 || lossPct >= TRACE_LOSS_PCT || madeUpPct >= TRACE_SOUND_PCT || stretchedPct >= TRACE_SOUND_PCT
            || held > VIEWER_HOLDS_MS[0]) {
            const parts = [
                p.height > 0 ? p.height + 'p' : null,
                freezes > 0 ? `froze ${freezes}x ${secondsOf(p.frozenMs + p.sizeFrozenMs)}` + (p.sizeFreezes > 0 ? ` (${p.sizeFreezes}x at a change of size)` : '') : null,
                stalls > 0 ? `stopped ${stalls}x ${secondsOf(stalledMs)}` : null,
                chunks ? `chunks from ${chunks.origin}` + (chunks.behindMs !== null ? `, ${secondsOf(chunks.behindMs)} behind live` : '') : null,
                packets > 0 || !chunks ? `lost ${lossPct}% (${p.lost} of ${packets})` : null,
                madeUpPct > 0 ? `sound made up ${madeUpPct}%` : null,
                stretchedPct > 0 ? `sound stretched ${stretchedPct}%` : null,
                held > 0 ? `hold ${held} ms` : null,
                stats.transport?.rttMs ? `round trip ${stats.transport.rttMs} ms` : null
            ].filter(Boolean);
            this.trace.add(`${last ? 'played until now' : 'played'} ${((at - p.since) / 60000).toFixed(1)} min: ${parts.join(', ')}`);
        }
        this.played = { ...NOTHING_PLAYED, since: last ? 0 : at, stalls: stats.session.stalls, stalledMs: stats.session.stalledMs, height: p.height };
    }
    followPictures(room) {
        this.stopFollowing();
        this.syncTimer = setInterval(() => {
            if (this.room !== room) {
                this.stopFollowing();
                return;
            }
            if (this.syncing)
                return;
            this.syncing = true;
            void this.soundFollowsPicture(room).finally(() => { this.syncing = false; });
        }, SYNC_TICK_MS);
    }
    stopFollowing() {
        if (this.syncTimer)
            clearInterval(this.syncTimer);
        this.syncTimer = null;
    }
    async soundFollowsPicture(room) {
        const lk = this.lk;
        if (!lk)
            return;
        const own = this.baseHold();
        for (const participant of room.remoteParticipants.values()) {
            let picture = 0;
            const sounds = [];
            for (const publication of participant.trackPublications.values()) {
                const receiver = publication.track?.receiver;
                if (!receiver || !('jitterBufferTarget' in receiver))
                    continue;
                if (publication.kind === lk.Track.Kind.Video)
                    picture = Math.max(picture, await this.pictureHold(receiver));
                else if (publication.kind === lk.Track.Kind.Audio)
                    sounds.push(receiver);
            }
            if (this.room !== room)
                return;
            const hold = Math.min(SYNC_MAX_MS, Math.max(own, Math.round(picture - SYNC_SLACK_MS)));
            for (const sound of sounds) {
                if (this.openingSounds.has(sound))
                    continue;
                const was = sound.jitterBufferTarget ?? 0;
                if (Math.abs(was - hold) < SYNC_STEP_MS)
                    continue;
                try {
                    sound.jitterBufferTarget = hold;
                    if (Math.abs(was - hold) >= SOUND_HOLD_TRACE_MS)
                        this.soundMoved(was - hold);
                }
                catch { }
                if (Math.abs(was - hold) >= SOUND_HOLD_TRACE_MS)
                    this.trace.add(`sound hold ${was} -> ${hold} ms, following its picture`);
            }
        }
    }
    async pictureHold(receiver) {
        const report = await receiver.getStats?.().catch(() => undefined);
        let target = 0, emitted = 0, found = false;
        report?.forEach((stat) => {
            if (stat.type !== 'inbound-rtp')
                return;
            found = true;
            target += Number(stat.jitterBufferTargetDelay) || 0;
            emitted += Number(stat.jitterBufferEmittedCount) || 0;
        });
        const last = this.pictureHolds.get(receiver);
        if (!found)
            return last?.ms ?? 0;
        const frames = emitted - (last?.emitted ?? 0);
        const ms = frames > 0 ? (target - (last?.target ?? 0)) / frames * 1000 : last?.ms ?? 0;
        this.pictureHolds.set(receiver, { target, emitted, ms });
        return ms;
    }
    refreshTiles() {
        if (this.testFeed && !this.testSent)
            return;
        const room = this.room;
        const lk = this.lk;
        if (this.chunks)
            return;
        if (!room || !lk) {
            this.set({ tiles: this.previewTiles() });
            this.feedTest();
            return;
        }
        const { Track } = lk;
        const speaking = new Set(room.activeSpeakers.map((p) => p.identity));
        const tiles = [];
        const you = this.state.you;
        let elsewhere = false;
        const people = [room.localParticipant, ...room.remoteParticipants.values()];
        const removed = this.waitingSounds.size ? new Set(this.waitingSounds.keys()) : null;
        for (const p of people) {
            const camera = p.getTrackPublication(Track.Source.Camera);
            const screen = p.getTrackPublication(Track.Source.ScreenShare);
            const mic = p.getTrackPublication(Track.Source.Microphone);
            const screenAudio = p.getTrackPublication(Track.Source.ScreenShareAudio);
            const role = p.isLocal ? (you?.role ?? 'viewer') : roleOf(p);
            if (role === 'viewer' && !p.isLocal)
                continue;
            const own = p.isLocal && this.publishing() ? this.previewTiles()[0] : undefined;
            if ((p.trackPublications.size === 0 && !own) || (p.isLocal && !this.publishing()))
                continue;
            if (!p.isLocal && role === 'host' && you?.role === 'host' && personOf(p.identity) === you.identity)
                elsewhere = true;
            const silent = p.isLocal || (!!you && personOf(p.identity) === you.identity);
            if (removed && !silent && this.watchingOnly() && this.state.delay !== null) {
                if (mic?.track)
                    removed.delete(mic.track);
                if (screenAudio?.track)
                    removed.delete(screenAudio.track);
            }
            tiles.push({
                identity: p.identity,
                name: p.name || p.identity,
                avatar: avatarOf(p),
                role,
                local: p.isLocal,
                camera: camera?.track && !camera.isMuted ? camera.track : (own?.camera ?? null),
                screen: screen?.track && !screen.isMuted ? screen.track : (own?.screen ?? null),
                audio: silent ? [] : [mic?.track, screenAudio?.track].filter((t) => !!t && this.soundReady(t, p)),
                micMuted: own ? own.micMuted && (!mic || mic.isMuted) : !mic || mic.isMuted,
                screenSound: own?.screenSound || (!!screenAudio && !screenAudio.isMuted),
                speaking: speaking.has(p.identity),
                encoder: !p.isLocal && p.identity === INGEST_IDENTITY
            });
        }
        removed?.forEach(track => this.waitingSounds.get(track)?.());
        tiles.sort((a, b) => (a.role === 'host' ? 0 : 1) - (b.role === 'host' ? 0 : 1));
        this.set({ tiles, elsewhere });
        if (tiles.some((t) => t.encoder))
            this.encoderIn();
    }
    publishing() {
        const role = this.state.you?.role;
        return role === 'host' || this.state.onStage;
    }
    previewTiles() {
        const you = this.state.you;
        const lk = this.lk;
        if (!you || !lk || (this.localTracks.length === 0 && this.screenTracks.length === 0))
            return [];
        const camera = this.localTracks.find((t) => t.kind === lk.Track.Kind.Video && !t.isMuted) ?? null;
        const mic = this.localTracks.find((t) => t.kind === lk.Track.Kind.Audio);
        const screen = this.screenTracks.find((t) => t.kind === lk.Track.Kind.Video) ?? null;
        if (!camera && !screen && (!mic || mic.isMuted))
            return [];
        return [{
                identity: you.identity,
                name: you.name,
                avatar: this.avatar,
                role: you.role,
                local: true,
                camera,
                screen,
                audio: [],
                micMuted: !mic || mic.isMuted,
                screenSound: this.screenTracks.some((t) => t.kind === lk.Track.Kind.Audio),
                speaking: false,
                encoder: false
            }];
    }
    stopLocalTracks() {
        for (const track of this.localTracks)
            track.stop();
        this.localTracks = [];
        this.set({ devices: { camera: false, microphone: false }, tiles: this.room ? this.state.tiles : [] });
        this.followGiven();
    }
    async openDevices(camera, microphone) {
        this.stopLocalTracks();
        if (!camera && !microphone)
            return;
        const lk = await this.media();
        this.localTracks = await this.makeTracks(lk)({
            audio: microphone ? this.microphoneOptions() : false,
            video: camera ? this.cameraOptions(lk) : false
        });
        if (camera)
            this.codecChoice = null;
        this.set({ devices: { camera, microphone } });
        this.cameraOpened();
        this.followGiven();
        this.refreshTiles();
    }
    makeTracks(lk) {
        return this.options.createLocalTracks ?? lk.createLocalTracks;
    }
    resolution(lk) {
        const { h720, h1080, h1440, h2160 } = lk.VideoPresets;
        return { '720p': h720, '1080p': h1080, '1440p': h1440, '2160p': h2160 }[this.asksFor()].resolution;
    }
    asksFor() {
        const chosen = this.chosen(), { lowered } = this.state;
        return lowered && LINES[lowered] < LINES[chosen] ? lowered : chosen;
    }
    cameraOptions(lk) {
        return this.deviceIds.camera
            ? { resolution: this.resolution(lk), deviceId: this.deviceIds.camera }
            : { resolution: this.resolution(lk), facingMode: this.state.facing };
    }
    microphoneOptions() {
        const device = this.deviceIds.microphone ? { deviceId: this.deviceIds.microphone } : {};
        return this.state.originalSound
            ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false, channelCount: this.state.musicStereo ? 2 : 1, ...device }
            : { echoCancellation: true, noiseSuppression: true, ...device };
    }
    microphonePublishing() {
        return this.state.originalSound ? { ...musicPublishing(this.state.musicStereo, this.state.musicRed), dtx: false } : {};
    }
    localTrack(kind) {
        const lk = this.lk;
        if (!lk)
            return undefined;
        return this.localTracks.find((t) => t.kind === (kind === 'audio' ? lk.Track.Kind.Audio : lk.Track.Kind.Video));
    }
    async listDevices() {
        const none = { cameras: [], microphones: [], speakers: [] };
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices)
            return none;
        let all;
        try {
            all = await navigator.mediaDevices.enumerateDevices();
        }
        catch (e) {
            return none;
        }
        const pick = (kind) => all
            .filter((d) => d.kind === kind && d.deviceId !== '')
            .map((d) => ({ id: d.deviceId, label: d.label }));
        return { cameras: pick('videoinput'), microphones: pick('audioinput'), speakers: pick('audiooutput') };
    }
    async useDevice(kind, deviceId) {
        this.deviceIds[kind] = deviceId;
        const track = this.localTrack(kind === 'camera' ? 'video' : 'audio');
        if (!track)
            return true;
        try {
            const switched = await track.setDeviceId(deviceId);
            if (kind === 'camera')
                await this.cameraChanged();
            this.refreshTiles();
            return switched;
        }
        catch (e) {
            return false;
        }
    }
    setOriginalSound(on) {
        return this.soundChange(async () => {
            if (on === this.state.originalSound)
                return on;
            this.set({ originalSound: on });
            const opened = await this.reopenMicrophone().catch(() => false);
            if (!opened)
                this.set({ originalSound: !on });
            this.traceSettings();
            return opened ? on : !on;
        });
    }
    setMusicSound(choice) {
        return this.soundChange(async () => {
            const was = { stereo: this.state.musicStereo, red: this.state.musicRed };
            const stereo = choice.stereo ?? was.stereo;
            const red = choice.red ?? was.red;
            if (stereo === was.stereo && red === was.red)
                return was;
            this.set({ musicStereo: stereo, musicRed: red });
            const lk = this.lk;
            const screen = lk ? this.screenTracks.find((t) => t.kind === lk.Track.Kind.Audio) : undefined;
            const microphone = () => stereo !== was.stereo ? this.reopenMicrophone().catch(() => false) : this.sendAgain(this.localTrack('audio'));
            const mic = this.state.originalSound ? await microphone() : true;
            const ok = mic && await this.sendAgain(screen);
            if (!ok) {
                this.set({ musicStereo: was.stereo, musicRed: was.red });
                if (mic && this.state.originalSound)
                    await microphone();
                const room = this.room;
                if (room)
                    await this.publishUnpublished(room).catch(() => { });
            }
            this.traceSettings();
            return { stereo: this.state.musicStereo, red: this.state.musicRed };
        });
    }
    soundChange(change) {
        const next = this.soundChanges.then(change);
        this.soundChanges = next.catch(() => undefined);
        return next;
    }
    async sendAgain(track) {
        const room = this.room;
        if (!track || !room || room.localParticipant.getTrackPublication?.(track.source)?.track !== track)
            return true;
        try {
            await room.localParticipant.unpublishTrack(track, false);
            if (this.room === room)
                await this.publishUnpublished(room);
            return true;
        }
        catch (e) {
            return false;
        }
    }
    traceSettings() {
        const room = this.room;
        const lk = this.lk;
        if (!room || !lk)
            return;
        const out = (track) => Boolean(track) && room.localParticipant.getTrackPublication?.(track.source)?.track === track;
        if (![...this.localTracks, ...this.screenTracks].some(out))
            return;
        const device = (track, effect) => !track ? 'off' : track.isMuted ? 'muted' : track.getProcessor?.() ? 'on with ' + effect : 'on';
        const screenSound = this.screenTracks.some((t) => t.kind === lk.Track.Kind.Audio);
        const music = this.state.originalSound || screenSound;
        const line = 'settings: ' + [
            'sound ' + (this.state.originalSound ? 'music' : 'voice'),
            ...(music ? [
                'music ' + (this.state.musicStereo ? 'stereo' : 'mono') + ' '
                    + (this.state.musicRed ? `in red at ${MUSIC_BITRATE / 1000}` : `plain at ${MUSIC_BITRATE_PLAIN / 1000}`) + ' kbps'
            ] : []),
            'best ' + this.state.sendQuality,
            'detail ' + this.state.sendDetail,
            'camera ' + device(this.localTrack('video'), 'an effect'),
            'microphone ' + device(this.localTrack('audio'), 'noise removal'),
            'screen ' + (this.state.screenSharing ? screenSound ? 'shared with its sound' : 'shared' : 'off')
        ].join(', ');
        const now = Date.now();
        if (line === this.settingsTraced && now - this.settingsTracedAt < SETTINGS_TRACE_AGAIN_MS)
            return;
        this.settingsTraced = line;
        this.settingsTracedAt = now;
        this.trace.add(line);
    }
    async reopenMicrophone() {
        const track = this.localTrack('audio');
        const lk = this.lk;
        if (!track || !lk)
            return true;
        let fresh;
        try {
            [fresh] = await this.makeTracks(lk)({ audio: this.microphoneOptions(), video: false });
        }
        catch (e) {
            fresh = undefined;
        }
        if (!fresh)
            return false;
        const room = this.room;
        const out = room?.localParticipant.getTrackPublication?.(track.source)?.track === track;
        if (track.isMuted)
            await fresh.mute();
        this.localTracks = this.localTracks.map((t) => t === track ? fresh : t);
        if (out && room)
            await room.localParticipant.unpublishTrack(track);
        track.stop();
        if (out && room && this.room === room)
            await this.publishUnpublished(room);
        this.refreshTiles();
        return true;
    }
    async flipCamera() {
        const facing = this.state.facing === 'user' ? 'environment' : 'user';
        this.deviceIds.camera = undefined;
        this.set({ facing });
        const track = this.localTrack('video');
        const lk = this.lk;
        if (!track || !lk)
            return;
        try {
            await track.restartTrack({ resolution: this.resolution(lk), facingMode: facing });
        }
        catch (e) {
            this.set({ facing: this.state.facing === 'user' ? 'environment' : 'user' });
        }
        await this.cameraChanged();
        this.refreshTiles();
    }
    localMedia(kind) {
        const track = this.localTrack(kind);
        return track && !track.isMuted ? track.mediaStreamTrack : null;
    }
    sendingSound() {
        const lk = this.lk;
        if (!lk)
            return [];
        const microphone = this.localTrack('audio');
        const screen = this.screenTracks.find((t) => t.kind === lk.Track.Kind.Audio);
        return [microphone && !microphone.isMuted ? microphone.mediaStreamTrack : null, screen?.mediaStreamTrack ?? null]
            .filter((t) => Boolean(t) && t.readyState !== 'ended');
    }
    holdPictures(on) {
        if (on === this.picturesHeld)
            return;
        this.picturesHeld = on;
        this.capAll();
        if (this.state.you?.role !== 'host')
            return;
        if (on && this.chunks) {
            this.disconnectMedia();
            void this.connectMedia('publisher');
        }
        else if (!on && this.room && this.hostMayChunks())
            this.chunksLater();
    }
    deviceTrack(kind) {
        return this.localTrack(kind === 'camera' ? 'video' : 'audio') ?? null;
    }
    async sendingStats() {
        const room = this.room;
        const lk = this.lk;
        if (!room || !lk)
            return null;
        this.traceSettings();
        const me = room.localParticipant;
        const publication = me.getTrackPublication(lk.Track.Source.ScreenShare) ?? me.getTrackPublication(lk.Track.Source.Camera);
        const track = publication?.track;
        if (!track || publication?.isMuted || typeof track.getSenderStats !== 'function')
            return null;
        const encodings = track.sender?.getParameters?.().encodings ?? [];
        const on = encodings.map((e) => e.active !== false);
        if (on.length > 0 && !on.includes(true)) {
            return { width: 0, height: 0, fps: 0, kbps: 0, limited: null, paused: true };
        }
        const held = on.includes(true) && on[on.length - 1] === false;
        const off = new Set(encodings.filter((e) => e.active === false && e.rid).map((e) => e.rid));
        const layers = await track.getSenderStats();
        const top = layers.find((layer) => (layer.frameWidth ?? 0) > 0 && !off.has(layer.rid));
        if (!top)
            return null;
        const reason = top.qualityLimitationReason;
        return {
            width: top.frameWidth ?? 0,
            height: top.frameHeight ?? 0,
            fps: Math.round(top.framesPerSecond ?? 0),
            kbps: Math.round(track.currentBitrate / 1000),
            limited: reason === 'bandwidth' || reason === 'cpu' ? reason : null,
            ...(held ? { held: true } : {})
        };
    }
    async encoderStats() {
        const room = this.room;
        const lk = this.lk;
        if (!room || !lk)
            return null;
        const publication = room.remoteParticipants.get(INGEST_IDENTITY)?.getTrackPublication(lk.Track.Source.Camera);
        const track = publication?.track;
        if (!track || typeof track.getReceiverStats !== 'function')
            return null;
        const stats = await track.getReceiverStats();
        if (!stats)
            return null;
        const frames = stats.framesDecoded ?? 0;
        const before = this.lastDecoded;
        this.lastDecoded = { at: stats.timestamp, frames };
        const fps = before && stats.timestamp > before.at ? Math.round((frames - before.frames) * 1000 / (stats.timestamp - before.at)) : 0;
        const keyframes = await this.keyframeSeconds(track);
        const sizes = layersOf(publication);
        const layers = sizes.length;
        const known = sizes.filter((l) => l.width > 0 && l.height > 0).sort((a, b) => b.width * b.height - a.width * a.height);
        const largest = known[0], smallest = known.length === layers ? known[layers - 1] : undefined;
        return {
            width: stats.frameWidth ?? 0, height: stats.frameHeight ?? 0, fps: Math.max(0, fps), kbps: Math.round(track.currentBitrate / 1000), limited: null,
            ...(keyframes !== null ? { keyframeSeconds: keyframes } : {}),
            ...(layers > 0 ? { layers } : {}),
            ...(largest ? { largest: { width: largest.width, height: largest.height } } : {}),
            ...(smallest ? { smallest: { width: smallest.width, height: smallest.height } } : {})
        };
    }
    async keyframeSeconds(track) {
        const now = { count: null, at: 0 };
        try {
            (await track.receiver?.getStats())?.forEach((s) => {
                if (s.type !== 'inbound-rtp' || typeof s.keyFramesDecoded !== 'number')
                    return;
                now.count = s.keyFramesDecoded;
                now.at = s.timestamp ?? 0;
            });
        }
        catch (e) {
            return null;
        }
        const { count, at } = now;
        if (count === null)
            return null;
        const seen = this.keyframes;
        if (seen?.track !== track) {
            this.keyframes = { track, count, grew: [] };
            return null;
        }
        if (count > seen.count)
            seen.grew.push({ at, count });
        seen.count = count;
        while (seen.grew.length > 2 && at - seen.grew[0].at > KEYFRAME_WINDOW_MS)
            seen.grew.shift();
        const first = seen.grew[0];
        const last = seen.grew[seen.grew.length - 1];
        if (!first || !last || last.count === first.count)
            return null;
        return Math.round((last.at - first.at) / (last.count - first.count) / 100) / 10;
    }
    cameraPublishing(lk, codecs) {
        const lines = Math.min(LINES[this.state.sendQuality], codecs.height || Infinity, this.captureLines() || Infinity);
        const resolution = lines > 1440 ? '2160p' : lines > 1080 ? '1440p' : lines > 720 ? '1080p' : '720p';
        const detail = this.state.sendDetail;
        const codec = codecs.camera;
        const { top, layers } = cameraLadder(resolution, detail, codec);
        return {
            simulcast: true,
            videoCodec: codec,
            degradationPreference: 'maintain-framerate',
            videoEncoding: { maxBitrate: top, maxFramerate: 30 },
            videoSimulcastLayers: layers.map((l) => new lk.VideoPreset(l.width, l.height, l.bitrate, 30)),
            ...(codec === 'vp9' || codec === 'av1' ? { scalabilityMode: 'L3T3_KEY' } : {}),
            ...(codecs.backup ? { backupCodec: { codec: codecs.backup, encoding: { maxBitrate: cameraLadder(resolution, detail, codecs.backup).top, maxFramerate: 30 } } } : {})
        };
    }
    captureLines() {
        try {
            const { width = 0, height = 0 } = this.localTrack('video')?.mediaStreamTrack?.getSettings?.() ?? {};
            return width > 0 && height > 0 ? Math.min(width, height) : 0;
        }
        catch (e) {
            return 0;
        }
    }
    watchCamera(publication) {
        this.cameraWatch?.();
        const track = publication?.track;
        const room = this.room;
        this.cameraWatch = track?.sender
            ? watchCameraEncoder(() => track.sender, { settings: () => roomSettings(room), onDrops: () => { this.codecChoice = null; } })
            : null;
    }
    chosenCodecs(room) {
        this.codecChoice ?? (this.codecChoice = this.pickCodecs(room).catch(() => ({ camera: 'vp8', screen: 'vp8', backup: null, height: 0, hardware: { camera: false, screen: false } })));
        return this.codecChoice;
    }
    async pickCodecs(room) {
        if (this.options.cameraCodec) {
            const codec = await this.options.cameraCodec();
            return { camera: codec, screen: codec, backup: backupFor(codec), height: 0, hardware: { camera: true, screen: true } };
        }
        const agent = globalThis.navigator?.userAgent ?? '';
        const options = {
            h265: !!this.seatUrl && !!this.lk?.isMeshServer?.(this.seatUrl),
            policy: roomPolicy(room)
        };
        const caps = await (this.options.codecCaps ?? probeCodecCaps)().catch(() => null);
        const camera = await this.checkCamera(room, caps, agent, options);
        const node = roomSettings(room);
        const screenPolicy = node?.has('screen.codecs') ? { screen: node.get('screen.codecs') } : STREAM_SCREEN_POLICY;
        const hardware = hardwareFromCaps(caps);
        const screen = screenCodecFor(agent, hardware, { ...options, policy: screenPolicy });
        const source = camera.source ?? 'rule';
        this.trace.add(`codecs: camera ${camera.codec}${camera.hardware ? ' hardware' : ''} by ${source}${camera.height ? ' at ' + camera.height + 'p' : ''}${this.cameraProcessed ? ' with an effect' : ''}, screen ${screen}`);
        return { camera: camera.codec, screen, backup: camera.backup, height: camera.height ?? 0,
            hardware: { camera: camera.hardware, screen: screen !== 'vp8' && encodesInHardware(screen, agent, hardware, options) } };
    }
    async checkCamera(room, caps, agent, options) {
        const local = this.localTrack('video');
        const track = local?.mediaStreamTrack;
        const before = () => ({ ...roomCallChoice(caps, agent, options), height: 0 });
        this.cameraProcessed = !!local?.getProcessor?.();
        if (!track || options.policy?.check !== true)
            return before();
        const stop = () => this.stopped || track.readyState === 'ended' || this.localTrack('video')?.mediaStreamTrack !== track;
        let choice;
        try {
            choice = await (this.options.cameraCheck ?? checkedCameraChoice)(track, caps, agent, { ...options, policy: streamCameraPolicy(options.policy, LINES[this.state.sendQuality]), stop });
        }
        catch {
            return before();
        }
        reportMeshCamera(room, meshCameraReport(choice));
        if (choice.source === 'default' || !choice.height || stop())
            return { ...choice, height: 0 };
        const source = this.cameraProcessed ? sourceTrack(local) : track;
        const height = await fitCameraTrack(source, choice.codec, choice.hardware, choice.height).catch(() => 0);
        return { ...choice, height: height || choice.height };
    }
    async publishUnpublished(room) {
        const codecs = await this.chosenCodecs(room);
        await this.holdTall(codecs);
        const tracks = [
            ...this.localTracks.map((track) => ({
                track,
                options: track.kind === this.lk.Track.Kind.Audio
                    ? { ...this.cameraPublishing(this.lk, codecs), ...this.microphonePublishing() }
                    : this.cameraPublishing(this.lk, codecs)
            })),
            ...this.screenTracks.map((track) => ({ track, options: screenPublishing(this.lk, track, this.chosen(), this.state.sendDetail, codecs.screen, { stereo: this.state.musicStereo, red: this.state.musicRed }) }))
        ];
        for (const { track, options } of tracks) {
            const published = room.localParticipant.getTrackPublication?.(track.source);
            if (published && published.track === track)
                continue;
            const publication = await room.localParticipant.publishTrack(track, options);
            if (track.source === this.lk.Track.Source.Camera)
                this.watchCamera(publication);
            if (track.kind === this.lk.Track.Kind.Video)
                this.followTall(track, codecs);
            if (track.source === this.lk.Track.Source.ScreenShare)
                this.followScreen(track);
        }
        this.watchSent();
        this.refreshTiles();
        this.traceSettings();
    }
    async startPreview(devices = {}) {
        await this.openDevices(devices.camera ?? true, devices.microphone ?? true);
    }
    async setSendQuality(quality) {
        if (this.live() || !RESOLUTIONS.includes(quality))
            return this.state.sendQuality;
        const asked = this.asksFor();
        this.wantedQuality = quality;
        const { sendQuality, sendDetail, chosenQuality } = this.sendQualities();
        this.set({ chosenQuality });
        const tried = this.state.lowered !== null;
        if (sendQuality === this.state.sendQuality && (this.state.encoder || this.asksFor() === asked) && !tried) {
            if (sendDetail !== this.state.sendDetail) {
                this.set({ sendDetail });
                this.encoderChoice();
            }
            return sendQuality;
        }
        this.set({ sendQuality, sendDetail, lowered: null });
        this.encoderChoice();
        const track = this.localTrack('video');
        const lk = this.lk;
        const screen = lk && this.screenTracks.find((t) => t.kind === lk.Track.Kind.Video);
        if (screen)
            await this.askScreen(screen, LINES[this.asksFor()]);
        if (track && lk) {
            try {
                await track.restartTrack(this.cameraOptions(lk));
                this.cameraOpened();
            }
            catch (e) {
            }
            this.refreshTiles();
        }
        this.followGiven();
        return this.state.sendQuality;
    }
    async setSendDetail(detail) {
        if (this.live() || !DETAILS.includes(detail))
            return this.state.sendDetail;
        this.wantedDetail = detail;
        const { sendDetail } = this.sendQualities();
        if (sendDetail !== this.state.sendDetail) {
            this.set({ sendDetail });
            this.encoderChoice();
        }
        return sendDetail;
    }
    encoderChoice() {
        if (this.state.encoder && this.switching === 'encoder')
            this.choiceSince = true;
        if (!this.state.encoder || this.switching || this.live() || this.state.stream?.state === 'ended')
            return;
        void this.ack('ingest', this.asksKey()).then((reply) => {
            const encoder = reply.ok ? this.encoderOf(reply) : null;
            if (encoder && this.state.encoder && this.state.encoder.key !== encoder.key && !this.stopped)
                this.set({ encoder });
        });
    }
    async goLive() {
        if (this.state.status === 'unconnected')
            return { ok: false, error: this.state.error ?? 'not_configured' };
        if (this.state.you?.role !== 'host')
            return { ok: false, error: 'not_host' };
        if (this.switching)
            return { ok: false, error: 'switching' };
        this.switching = 'live';
        try {
            return await this.goLiveNow();
        }
        finally {
            this.switching = null;
        }
    }
    async goLiveNow() {
        if (this.state.encoder) {
            if (!this.state.tiles.some((t) => t.encoder))
                return { ok: false, error: 'no_encoder' };
        }
        else {
            if (this.localTracks.length === 0 && this.screenTracks.length === 0)
                await this.startPreview();
            const room = await this.publisherRoom();
            if (!room)
                return { ok: false, error: this.state.error ?? 'publish_failed' };
            await this.publishUnpublished(room);
        }
        const wasLive = this.live();
        this.saidLive = this.declared();
        const reply = await this.ack('live', this.saidLive);
        if (reply.ok) {
            this.set({ stream: reply.stream, ...(this.state.encoder ? {} : { sentHere: true }) });
            if (!this.state.encoder)
                this.rememberSending();
            if (!wasLive)
                this.startTally();
        }
        return reply;
    }
    async useEncoder(renew = false) {
        if (this.state.status === 'unconnected')
            return { ok: false, error: this.state.error ?? 'not_configured' };
        if (this.state.you?.role !== 'host')
            return { ok: false, error: 'not_host' };
        if (this.switching)
            return { ok: false, error: 'switching' };
        if (this.live() && !this.state.encoder)
            return { ok: false, error: 'live_here' };
        this.switching = 'encoder';
        try {
            return await this.useEncoderNow(renew);
        }
        finally {
            this.switching = null;
            if (this.choiceSince) {
                this.choiceSince = false;
                this.encoderChoice();
            }
        }
    }
    async useEncoderNow(renew) {
        const reply = await this.ack('ingest', { ...(renew ? { renew: true } : {}), ...this.asksKey() });
        if (!reply.ok)
            return reply;
        this.set({ encoder: this.encoderOf(reply), ...this.sendQualities(true) });
        if (this.state.stream?.state !== 'live')
            this.stopLocalTracks();
        if (!this.room && !await this.connectMedia('publisher'))
            return { ok: false, error: this.state.error ?? 'publish_failed' };
        this.refreshTiles();
        return { ok: true };
    }
    leaveEncoder() {
        if (this.switching || this.live())
            return;
        this.set({ encoder: null, ...this.sendQualities(false) });
        this.disconnectMedia();
    }
    async end() {
        const reply = await this.ack('end');
        if (reply.ok) {
            this.forgetSending();
            this.set({ stream: reply.stream, sentHere: false });
            this.disconnectMedia();
            this.stopLocalTracks();
        }
        return reply;
    }
    async startTest() {
        const you = this.state.you;
        const stream = this.options.stream;
        if (this.state.status !== 'unconnected' || you?.role !== 'host' || !stream)
            return { ok: false, error: this.state.error ?? 'not_configured' };
        if (this.testSent && this.testFeed?.endedAt === null)
            return { ok: true };
        if (this.localTracks.length === 0 && this.screenTracks.length === 0)
            await this.startPreview();
        this.closeTest();
        this.stopTestLook();
        const feed = new TestFeed(stream, { name: you.name, avatar: this.avatar }, Date.now());
        this.testFeed = feed;
        this.testSent = true;
        this.testOff = feed.listen((event) => this.fromTest(event));
        publishTest(feed);
        this.sayTest('on');
        this.set({ you: { ...you, chat: 'write', mod: false }, chat: [], chatConnected: true, reactions: [] });
        this.feedTest();
        this.testTimer = setInterval(() => this.feedTest(), TEST_LOOK_MS);
        this.fromTest({ type: 'change' });
        return { ok: true };
    }
    endTest() {
        const feed = this.testSent ? this.testFeed : null;
        if (!feed || feed.endedAt !== null)
            return;
        this.stopTestLook();
        feed.end();
        this.sayTest('off');
        this.stopLocalTracks();
        void this.stopScreen();
    }
    sayTest(test) {
        const stream = this.options.stream;
        if (!stream)
            return;
        this.testWords ?? (this.testWords = testChannel((word) => this.heardTest(word)));
        this.testWords?.say({ test, stream });
    }
    heardTest(word) {
        const stream = this.options.stream;
        if (word.stream !== stream)
            return;
        if (this.testSent) {
            if (word.test === 'ask' && this.testFeed?.endedAt === null)
                this.testWords?.say({ test: 'on', stream });
            return;
        }
        if (word.test === 'ask')
            return;
        const elsewhere = word.test === 'on' && !this.testFeed;
        if (elsewhere !== this.state.testElsewhere)
            this.set({ testElsewhere: elsewhere });
    }
    feedTest() {
        const feed = this.testSent ? this.testFeed : null;
        const lk = this.lk;
        if (!feed || feed.endedAt !== null || !lk)
            return;
        const camera = this.localTracks.find((t) => t.kind === lk.Track.Kind.Video && !t.isMuted);
        const mic = this.localTracks.find((t) => t.kind === lk.Track.Kind.Audio && !t.isMuted);
        const screen = this.screenTracks.find((t) => t.kind === lk.Track.Kind.Video);
        const screenSound = this.screenTracks.find((t) => t.kind === lk.Track.Kind.Audio);
        feed.update({
            camera: camera?.mediaStreamTrack ?? null,
            screen: screen?.mediaStreamTrack ?? null,
            audio: [mic?.mediaStreamTrack, screenSound?.mediaStreamTrack].filter((t) => Boolean(t)),
            micMuted: !mic
        });
    }
    followTest() {
        const stream = this.options.stream;
        if (this.testTimer || !stream || this.testSent)
            return;
        const look = () => {
            if (this.testSent)
                return;
            const feed = openerTest(stream);
            if (feed && feed !== this.testFeed && feed.endedAt === null)
                this.watchTest(feed);
            else if (this.testFeed && feed !== this.testFeed)
                this.testGone();
        };
        this.testTimer = setInterval(look, TEST_LOOK_MS);
        look();
        this.sayTest('ask');
    }
    watchTest(feed) {
        this.closeTest();
        let unlisten = () => { };
        let leave = () => { };
        try {
            unlisten = feed.listen((event) => this.fromTest(event));
            leave = feed.watch();
        }
        catch (e) {
            unlisten();
            return;
        }
        this.testFeed = feed;
        this.testSent = false;
        this.testSilent = true;
        if (this.state.testElsewhere)
            this.set({ testElsewhere: false });
        this.testOff = () => {
            unlisten();
            leave();
        };
        if (!this.onTestGone && typeof globalThis.addEventListener === 'function') {
            this.onTestGone = () => this.closeTest();
            globalThis.addEventListener('pagehide', this.onTestGone);
        }
        this.fromTest({ type: 'change' });
    }
    fromTest(event) {
        const feed = this.testFeed;
        if (!feed)
            return;
        if (event.type === 'reaction') {
            this.addReactions({ [event.kind]: 1 });
            return;
        }
        const ended = feed.endedAt !== null;
        const test = { started_at: feed.startedAt, ended_at: feed.endedAt, watching: feed.watching, watch: !this.testSent };
        if (this.testSent) {
            const you = this.state.you;
            this.set({ test, chat: feed.chat.slice(), chatConnected: !ended, ...(ended && you ? { you: { ...you, chat: 'read', mod: true } } : {}) });
            return;
        }
        this.set({
            status: 'ready',
            error: null,
            test,
            you: { identity: TEST_IDENTITY, role: 'viewer', name: this.options.offlineHost?.name ?? feed.host.name, chat: 'write', mod: false, stage: false, offline: 'closed' },
            stream: { id: feed.stream, state: ended ? 'ended' : 'live', started_at: feed.startedAt, ended_at: feed.endedAt },
            tiles: ended ? [] : [this.testTile(feed)],
            media: ended ? 'off' : 'live',
            chatConnected: !ended,
            viewers: feed.watching,
            chat: feed.chat.slice(),
            audioBlocked: this.testSilent,
            reactionsOn: true
        });
    }
    testGone() {
        const feed = this.testFeed;
        if (!feed)
            return;
        let endedAt = Date.now();
        let startedAt = endedAt;
        let id = this.state.stream?.id ?? '';
        try {
            endedAt = feed.endedAt ?? endedAt;
            startedAt = feed.startedAt;
            id = feed.stream;
        }
        catch (e) { }
        this.closeTest();
        const test = this.state.test;
        this.set({
            stream: { id, state: 'ended', started_at: startedAt, ended_at: endedAt },
            tiles: [],
            media: 'off',
            chatConnected: false,
            viewers: 0,
            test: test ? { ...test, ended_at: endedAt, watching: 0 } : null
        });
    }
    testTile(feed) {
        const { camera, screen, audio, micMuted } = feed.media;
        const shown = new Set([camera, screen, ...audio].filter((t) => Boolean(t)).map((t) => t.id));
        for (const [id, track] of [...this.testTracks]) {
            if (shown.has(id))
                continue;
            track.detach();
            this.testTracks.delete(id);
        }
        const track = (t) => this.testTrack(t);
        return {
            identity: 'test:' + TEST_IDENTITY,
            name: feed.host.name,
            avatar: feed.host.avatar,
            role: 'host',
            local: false,
            camera: camera ? track(camera) : null,
            screen: screen ? track(screen) : null,
            audio: audio.map(track),
            micMuted,
            screenSound: audio.length > (micMuted ? 0 : 1),
            speaking: false,
            encoder: false
        };
    }
    testTrack(track) {
        const known = this.testTracks.get(track.id);
        if (known && known.mediaStreamTrack === track)
            return known;
        const made = new TestTrack(track, this.testSilent);
        this.testTracks.set(track.id, made);
        return made;
    }
    closeTest() {
        const off = this.testOff;
        this.testOff = null;
        try {
            off?.();
        }
        catch (e) {
        }
        if (this.testFeed && this.testSent)
            withdrawTest(this.testFeed);
        this.testFeed = null;
        this.testSent = false;
        for (const track of this.testTracks.values())
            track.detach();
        this.testTracks.clear();
    }
    stopTestLook() {
        if (this.testTimer)
            clearInterval(this.testTimer);
        this.testTimer = null;
        if (this.onTestGone)
            globalThis.removeEventListener?.('pagehide', this.onTestGone);
        this.onTestGone = null;
    }
    async setCamera(on) {
        await this.setDevice('camera', on);
    }
    async setMicrophone(on) {
        await this.setDevice('microphone', on);
    }
    async setDevice(device, on) {
        const lk = await this.media();
        const kind = device === 'camera' ? lk.Track.Kind.Video : lk.Track.Kind.Audio;
        const track = this.localTracks.find((t) => t.kind === kind);
        if (track) {
            if (on)
                await track.unmute();
            else
                await track.mute();
        }
        else if (on) {
            const [added] = await this.makeTracks(lk)(device === 'camera'
                ? { video: this.cameraOptions(lk), audio: false }
                : { audio: this.microphoneOptions(), video: false });
            if (!added)
                return;
            this.localTracks.push(added);
            if (device === 'camera') {
                this.codecChoice = null;
                this.cameraOpened();
            }
        }
        const devices = { ...this.state.devices, [device]: on };
        this.set({ devices });
        this.followGiven();
        if (this.live() && this.publishing() && !this.state.encoder) {
            if (on)
                await this.sendHere();
            else if (this.state.sentHere)
                this.rememberSending();
        }
        this.refreshTiles();
        this.traceSettings();
    }
    async setScreenShare(on) {
        if (!on) {
            await this.stopScreen();
            return false;
        }
        if (this.screenTracks.length > 0)
            return true;
        if (!this.state.canShareScreen || !this.publishing() || this.state.encoder)
            return false;
        const lk = await this.media();
        let tracks;
        const asked = this.asksFor();
        try {
            tracks = await (this.options.createLocalScreenTracks ?? lk.createLocalScreenTracks)(screenCapture(asked));
        }
        catch (e) {
            return false;
        }
        const picture = tracks.find((t) => t.kind === lk.Track.Kind.Video);
        try {
            if (picture)
                picture.mediaStreamTrack.contentHint = SCREEN_CONTENT_HINT;
        }
        catch (e) { }
        if (picture)
            void steadyScreen(picture.mediaStreamTrack);
        picture?.mediaStreamTrack.addEventListener?.('ended', () => {
            if (this.screenTracks.includes(picture))
                void this.stopScreen();
        });
        this.screenTracks = tracks;
        this.screenAsked = LINES[asked];
        this.screenGives = undefined;
        this.set({ screenSharing: true });
        this.lookAtScreen();
        this.followGiven();
        if (this.live() || this.state.onStage) {
            const room = this.live() && this.state.you?.role === 'host' ? await this.publisherRoom() : this.room;
            if (room) {
                await this.publishUnpublished(room);
                if (this.live())
                    this.set({ sentHere: true });
            }
        }
        this.refreshTiles();
        return true;
    }
    followScreen(track) {
        this.unfollowScreen();
        if (!isChromium())
            return;
        const pace = new ScreenPace();
        let looks = 0;
        let fitting = false;
        let held = '';
        const hold = async () => {
            const { least, limit } = pace;
            if (held !== least + ' ' + limit && await steadyScreen(track.mediaStreamTrack, least, limit))
                held = least + ' ' + limit;
        };
        void hold();
        this.screenTimer = setInterval(() => {
            if (!this.screenTracks.includes(track)) {
                this.unfollowScreen();
                return;
            }
            if (fitting)
                return;
            fitting = true;
            const count = ++looks % SCREEN_PACE_LOOKS === 0;
            void this.fitScreen(track, pace, count).then(hold).finally(() => { fitting = false; });
        }, SCREEN_FIT_MS);
    }
    unfollowScreen() {
        if (this.screenTimer)
            clearInterval(this.screenTimer);
        this.screenTimer = null;
    }
    async fitScreen(track, pace, count) {
        try {
            const seen = count && track.sender ? paceLook(await track.sender.getStats()) : null;
            if (seen)
                pace.look(Date.now(), seen);
            const { width = 0, height = 0 } = track.mediaStreamTrack.getSettings();
            const chosen = this.chosen();
            const layers = screenLayers(width, height, chosen, this.state.sendDetail);
            const params = track.sender?.getParameters();
            if (!params?.encodings?.length)
                return;
            let changed = false;
            if (width > 0 && height > 0 && LINES[chosen] > HARDWARE_CALL_LINES) {
                const top = screenTop(rowOf(Math.min(width, height), chosen), this.state.sendDetail);
                [...(layers.length === 2 && params.encodings.length === 3 ? layers.map((l) => l.bitrate) : []), top].forEach((bits, i, all) => {
                    const encoding = params.encodings[params.encodings.length - all.length + i];
                    if (encoding.maxBitrate === bits)
                        return;
                    encoding.maxBitrate = bits;
                    changed = true;
                });
            }
            if (layers.length === 2 && params.encodings.length === 3)
                layers.forEach((l, i) => {
                    if (Math.abs((params.encodings[i].scaleResolutionDownBy ?? 1) - l.scale) <= 0.001)
                        return;
                    params.encodings[i].scaleResolutionDownBy = l.scale;
                    changed = true;
                });
            if (changed)
                await track.sender.setParameters(params);
        }
        catch (e) { }
    }
    pictures() {
        return [...this.localTracks, ...this.screenTracks].filter((t) => t.kind === this.lk.Track.Kind.Video);
    }
    async askScreen(track, lines) {
        const media = track.mediaStreamTrack;
        this.screenAsked = lines;
        this.screenSince = Date.now();
        try {
            await media.applyConstraints({ ...media.getConstraints(), width: { ideal: lines * 16 / 9 }, height: { ideal: lines } });
        }
        catch (e) {
        }
    }
    async bringDown(tracks, most, codecs) {
        const lines = LINES[most];
        let any = false;
        for (const track of tracks) {
            const { width = 0, height = 0 } = track.mediaStreamTrack.getSettings?.() ?? {};
            if (Math.min(width, height) <= lines * 1.02)
                continue;
            any = true;
            if (this.isScreen(track)) {
                await this.askScreen(track, lines);
            }
            else {
                const source = track.getProcessor?.() ? sourceTrack(track) : track.mediaStreamTrack;
                await fitCameraTrack(source, codecs.camera, true, height > width ? 2 * Math.round(lines * height / width / 2) : lines).catch(() => 0);
            }
        }
        if (any) {
            this.set({ lowered: most });
            if (this.state.sentHere)
                this.rememberSending();
        }
        return any;
    }
    async holdTall(codecs) {
        if (LINES[this.asksFor()] <= HARDWARE_CALL_LINES)
            return;
        for (const track of this.pictures()) {
            const hardware = track.source === this.lk.Track.Source.ScreenShare ? codecs.hardware.screen : codecs.hardware.camera;
            const most = !hardware ? '1080p' : isChromium() ? null : '1440p';
            if (most && await this.bringDown([track], most, codecs))
                this.trace.add(`sent at ${most} at most: ${hardware ? 'not Chrome' : 'no encoder in hardware'}`);
        }
    }
    followTall(track, codecs) {
        const linesNow = () => {
            const { width = 0, height = 0 } = track.mediaStreamTrack.getSettings?.() ?? {};
            return Math.min(width, height);
        };
        if (!isChromium() || LINES[this.asksFor()] <= HARDWARE_CALL_LINES)
            return;
        const pace = new TallPace();
        const out = () => !this.stopped && (this.localTracks.includes(track) || this.screenTracks.includes(track));
        let looking = false;
        const timer = setInterval(() => {
            if (!out()) {
                clearInterval(timer);
                this.tallTimers.delete(timer);
                return;
            }
            if (looking || !track.sender)
                return;
            looking = true;
            void (async () => {
                const lines = linesNow(), lower = lowerLines(lines);
                if (lower === null || !pace.look(Date.now(), paceLook(await track.sender.getStats())) || !out())
                    return;
                const most = lower === 1440 ? '1440p' : '1080p';
                this.trace.add(`${track.source}: this computer does not keep up with ${lines} lines, brought down to ${most}`);
                await this.bringDown(this.pictures(), most, codecs);
                const camera = this.localTrack('video');
                if (camera)
                    await this.fitCamera(camera, codecs);
            })().catch(() => { }).finally(() => { looking = false; });
        }, TALL_LOOK_MS);
        this.tallTimers.add(timer);
    }
    async fitCamera(track, codecs) {
        const lines = this.captureLines();
        const params = track.sender?.getParameters();
        if (!lines || params?.encodings?.length !== 3)
            return;
        const { videoEncoding, videoSimulcastLayers } = this.cameraPublishing(this.lk, codecs);
        [...videoSimulcastLayers, null].forEach((layer, i) => {
            params.encodings[i].scaleResolutionDownBy = layer ? lines / layer.height : 1;
            params.encodings[i].maxBitrate = layer ? layer.encoding.maxBitrate : videoEncoding.maxBitrate;
        });
        await track.sender.setParameters(params);
    }
    watchSent() {
        if (this.sentWatch || !isChromium())
            return;
        this.sentWatch = watchSizes(() => this.pictures().flatMap((t) => t.sender ? [t.sender] : []), (sender, rid) => {
            const screen = this.pictures().find((t) => t.sender === sender)?.source === this.lk.Track.Source.ScreenShare;
            this.trace.add(`${screen ? 'screen' : 'camera'} size ${rid || '?'}: no frame from its encoder, put on again`);
        });
    }
    stopScreenTracks() {
        this.unfollowScreen();
        for (const track of this.screenTracks)
            track.stop();
        this.screenTracks = [];
    }
    async stopScreen() {
        const tracks = this.screenTracks;
        if (tracks.length === 0)
            return;
        this.unfollowScreen();
        this.screenTracks = [];
        const room = this.room;
        for (const track of tracks) {
            try {
                if (room)
                    await room.localParticipant.unpublishTrack(track);
            }
            catch (e) { }
            track.stop();
        }
        this.set({ screenSharing: false });
        this.followGiven();
        this.refreshTiles();
        this.traceSettings();
    }
    invite(identity) { return this.ack('invite', { identity }); }
    unstage(identity) { return this.ack('unstage', { identity }); }
    async raiseHand(up) {
        const reply = await this.ack('hand', { up });
        if (reply.ok)
            this.set({ handRaised: up });
        return reply;
    }
    async acceptStage() {
        const reply = await this.ack('stage');
        if (!reply.ok) {
            this.set({ invited: false });
            return reply;
        }
        this.set({ invited: false, onStage: true });
        try {
            await this.openDevices(true, true);
        }
        catch (e) {
            await this.leaveStage();
            return { ok: false, error: 'devices' };
        }
        const room = await this.connectMedia('publisher', reply.media);
        if (!room) {
            await this.leaveStage();
            return { ok: false, error: 'publish_failed' };
        }
        await this.publishUnpublished(room);
        return { ok: true };
    }
    declineStage() {
        this.set({ invited: false });
    }
    async leaveStage() {
        const identity = this.state.you?.identity;
        if (this.state.onStage && identity)
            await this.ack('unstage', { identity });
        this.backToWatching();
    }
    backToWatching() {
        if (!this.state.onStage)
            return;
        this.set({ onStage: false, screenSharing: false });
        this.disconnectMedia();
        this.stopLocalTracks();
        this.stopScreenTracks();
        if (this.state.stream?.state === 'live')
            this.watch(0);
    }
    async sendChat(text) {
        if (this.testFeed) {
            const said = this.testFeed.say(text);
            return said ? { ok: true, id: said.id } : { ok: false, error: 'bad_request' };
        }
        const reply = await this.ack('chat', { text });
        if (!reply.ok && reply.error === 'timeout' && typeof reply.until === 'number') {
            this.set({ timeoutUntil: reply.until });
        }
        return reply;
    }
    deleteMessage(id) { return this.ack('delete', { id }); }
    ban(identity, who) { return this.ack('ban', who ? { identity, ...who } : { identity }); }
    setSlow(seconds) { return this.ack('slow', { seconds }); }
    pin(id) { return this.ack('pin', { id }); }
    unpin() { return this.ack('unpin'); }
    timeOut(identity, seconds) { return this.ack('timeout', { identity, seconds }); }
    liftTimeout(identity) { return this.ack('untimeout', { identity }); }
    kick(identity) { return this.ack('kick', { identity }); }
    bans() { return this.ack('bans'); }
    unban(identity) { return this.ack('unban', { identity }); }
    clearChat() { return this.ack('clear'); }
    people(options = {}) {
        return this.ack('people', options.everyone ? { everyone: true } : {});
    }
    setLayout(mode, identity) { return this.ack('layout', layoutAsked(mode, identity, this.state.layout.corner)); }
    async setCorner(corner) {
        const share = (n) => Math.round(Math.min(1, Math.max(0, Number(n) || 0)) * 1000) / 1000;
        const at = corner ? { x: share(corner.x), y: share(corner.y) } : null;
        const before = this.state.layout;
        this.set({ layout: { mode: before.mode, identity: before.identity, ...(at ? { corner: at } : {}) } });
        const ack = await this.ack('layout', layoutAsked(before.mode, before.identity, at));
        if (!ack.ok && this.state.layout.corner === (at ?? undefined))
            this.set({ layout: before });
        return ack;
    }
    muteGuest(identity) { return this.ack('mute', { identity }); }
    react(kind) {
        if (this.testFeed) {
            this.testFeed.react(kind);
            return;
        }
        if (this.state.reactionsOn)
            this.send('react', { kind });
    }
    setQuality(quality) {
        if (quality !== this.state.quality)
            this.playback.note('quality', quality);
        this.set({ quality });
        this.shareRoom();
        this.capAll();
        this.chunks?.chosen();
    }
    setDelay(delay) {
        this.pageDelay = cleanDelay(delay);
        this.keepDelay();
    }
    heardDelay(seconds) {
        const told = cleanDelay(seconds);
        if (told === null || (told === this.toldDelay && (this.delayTimer || told === this.state.delay)))
            return;
        this.toldDelay = told;
        if (this.delayTimer)
            clearTimeout(this.delayTimer);
        this.delayTimer = null;
        if (this.chunks && this.state.media === 'live' && told !== this.state.delay) {
            this.delayTimer = setTimeout(() => { this.delayTimer = null; this.keepDelay(); }, this.random() * DELAY_SPREAD_MS);
            return;
        }
        this.keepDelay();
    }
    keepDelay() {
        const to = this.delayTimer ? this.state.delay : this.toldDelay ?? this.pageDelay;
        if (to === this.state.delay)
            return;
        this.trace.add('delay ' + (this.state.delay ?? 'auto') + ' -> ' + (to ?? 'auto'));
        this.set({ delay: to });
        this.chunks?.chosen();
        this.holdAgain();
    }
    capAll() {
        for (const participant of this.room?.remoteParticipants.values() ?? []) {
            for (const publication of participant.trackPublications.values())
                this.capQuality(publication);
        }
    }
    async startAudio() {
        if (this.testFeed && !this.testSent) {
            this.testSilent = false;
            for (const track of this.testTracks.values())
                track.setSilent(false);
            this.set({ audioBlocked: false });
            return;
        }
        if (this.chunks) {
            this.chunks.startAudio();
            return;
        }
        await this.room?.startAudio();
        if (this.room)
            this.set({ audioBlocked: !this.room.canPlaybackAudio });
    }
    live() {
        return this.state.stream?.state === 'live';
    }
    startTally() {
        this.set({ tally: { peak: this.state.viewers, messages: 0, reactions: 0 }, cost: null });
    }
    count(patch) {
        this.set({ tally: { ...this.state.tally, ...patch } });
    }
    addReactions(counts) {
        const now = Date.now();
        const added = [];
        for (const [sent, n] of Object.entries(counts)) {
            const kind = Object.prototype.hasOwnProperty.call(REACTION_EMOJI, sent) ? REACTION_EMOJI[sent] : sent;
            for (let i = 0; i < Math.min(Number(n) || 0, 8); i++)
                added.push({ id: ++this.reactionSeq, kind, at: now + i * 120 });
        }
        this.set({ reactions: [...this.state.reactions, ...added].slice(-REACTIONS_SHOWN) });
        if (!this.reactionTimer) {
            this.reactionTimer = setInterval(() => {
                const cut = Date.now() - REACTION_LIFE_MS;
                const kept = this.state.reactions.filter((r) => r.at > cut);
                if (kept.length !== this.state.reactions.length)
                    this.set({ reactions: kept });
                if (kept.length === 0 && this.reactionTimer) {
                    clearInterval(this.reactionTimer);
                    this.reactionTimer = null;
                }
            }, 500);
        }
    }
}
