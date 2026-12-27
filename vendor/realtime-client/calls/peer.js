import { RemoteMediaTrack } from "./remote-track.js";
import { answerOrder, applyCodecPreferences, applyRedPreferences, chooseSendFamily, familyOf, fastDirection, negotiatedCodec, offerOrder, sendCapabilities } from "./codecs.js";
import { MIC_BACK_AT, MIC_CEILING, MIC_SQUEEZED_BELOW, MicCeiling } from "./mic-ceiling.js";
import { PictureSize, framesAsked, pictureSuffers, shrinkFor } from "./picture-size.js";
import { CallHold, receiveHoldOff, soundHold } from "./receive-hold.js";
import { VIEW_STEPS } from "./types.js";
import { QualityWatch } from "./quality.js";
import { selectedPair } from "./pair.js";
import { UploadJam, jamReading } from "./upload-jam.js";
import { UPLOAD_MOST_KBPS, UPLOAD_WIDE_BPS } from "./room-publish.js";
import { canMarkUpload, heldAgain, withUploadMost } from "./upload-most.js";
import { fromFirefox, inItsRole } from "./restart-offer.js";
const MAX_RESTARTS = 2;
const ANSWER_RECOVERIES = 2;
const RESTART_PENDING_MAX = 2000;
const RESTART_DEADLINE = 8000;
const DISCONNECT_GRACE = 1000;
const POLITE_RESTART_DELAY = 3000;
const POLITE_RESTART_MAX = 6000;
const POLITE_UNREACHABLE_DELAY = 1500;
const HEALTHY_RESET = 30000;
const SIGNALING_HOLD_MAX = 60000;
const HOLD_REFRESHES = 2;
const RENEW_POLITE_DELAY = 10000;
const STATS_INTERVAL = 2000;
const UPLOAD_WIDE_PASSES = 3;
const CAMERA_DIRECT_MAX_BITRATE = 10000000;
const CAMERA_RELAY_MAX_BITRATE = 4000000;
const SCREEN_AUDIO_MAX_BITRATE = 128000;
const PRIVATE_HOLD = 2000;
const STALL_TIMEOUT = 4000;
const REMOTE_REPORT_AGE = 5000;
const PULSE_LAG = 2500;
const SILENCE_SENT_MIN = 25;
const SAMPLE_HISTORY = 8;
const SILENT_NOTICE_MIN = 30000;
function faultInbound() {
    try {
        return window.localStorage.getItem('bm_p2p_fault') === 'inbound';
    }
    catch (e) {
        return false;
    }
}
const VIDEO_STALL_TIMEOUT = 6000;
const REFRESH_MIN_INTERVAL = 2000;
const REFRESH_HOLD = 500;
const CONNECT_RELAY_AT = 8000;
const CONNECT_DEADLINE = CONNECT_RELAY_AT + MAX_RESTARTS * RESTART_DEADLINE + 2000;
const NEGOTIATE_DEADLINE = CONNECT_DEADLINE;
const NEGOTIATE_IDLE = NEGOTIATE_DEADLINE;
const NEGOTIATE_MAX = 2 * NEGOTIATE_DEADLINE;
const ANSWER_WAIT = 8000;
const CODEC_DECODE_GRACE = 1200;
const CODEC_DECODE_FRAMES = 3;
const CODEC_ENCODE_GRACE = 3000;
const CODEC_ENCODE_FRAMES = 20;
const CODEC_ENCODE_SLOW_GRACE = 10000;
const DEAD_DECODER = /null|fallback/i;
const ENCODER_STARVED_TARGET = 30000;
const STARVED_NOTE_EVERY = 30000;
function encoderTarget(limit, target) {
    if (target !== null)
        return target;
    return limit === '?' ? null : 0;
}
function encoderStarved(limit, target) {
    const spend = encoderTarget(limit, target);
    return spend !== null && spend < ENCODER_STARVED_TARGET;
}
function encoderLimit(limit, target) {
    return 'limited by ' + limit + ', target ' + kbps(encoderTarget(limit, target));
}
function reportedTarget(entry) {
    const target = Number(entry.targetBitrate);
    return entry.targetBitrate !== undefined && entry.targetBitrate !== null && Number.isFinite(target) ? target : null;
}
const CAMERA_RUNGS = [
    { height: 180, maxBitrate: 200000, maxFramerate: 15 },
    { height: 360, maxBitrate: 500000, maxFramerate: 20 },
    { height: 540, maxBitrate: 1000000, maxFramerate: 25 },
    { height: 720, maxBitrate: 2000000, maxFramerate: 30 }
];
const FULL_HEIGHT = VIEW_STEPS[VIEW_STEPS.length - 1];
const DEFAULT_TRACK_HEIGHT = 1080;
const SCREEN_DEFAULT_HEIGHT = 1080;
const SCREEN_SMALL_HEIGHT = 360;
const SCREEN_SMALL_FRAMERATE = 5;
const SCREEN_FRAMERATE = 30;
const SCREEN_SQUEEZED_HEIGHT = 270;
const SCREEN_SQUEEZED_BELOW = MIC_SQUEEZED_BELOW;
const SCREEN_QUEUED_S = 0.2;
const SCREEN_RETRY_MS = 60000;
const SCREEN_RETRY_MAX_MS = 300000;
const SCREEN_RELAPSE_MS = 30000;
const SCREEN_START_WINDOW = 10000;
const SCREEN_PREVIEW_BELOW = 600000;
const SCREEN_CEILINGS = [
    { height: 540, maxBitrate: 4000000 },
    { height: 720, maxBitrate: 6000000 },
    { height: 1080, maxBitrate: 10000000 },
    { height: 1440, maxBitrate: 14000000 },
    { height: Infinity, maxBitrate: 20000000 }
];
function screenCeiling(height) {
    const tier = SCREEN_CEILINGS.find((item) => item.height >= height) ?? SCREEN_CEILINGS[SCREEN_CEILINGS.length - 1];
    return tier.maxBitrate;
}
function trackHeight(track) {
    try {
        const height = track ? track.getSettings().height : undefined;
        if (typeof height === 'number' && height > 0)
            return height;
    }
    catch (e) { }
    return DEFAULT_TRACK_HEIGHT;
}
function cameraShape(wanted, track, ceiling) {
    if (wanted === 0) {
        return { active: false, maxBitrate: ceiling, scale: 1, maxFramerate: null };
    }
    const rung = typeof wanted === 'number' && wanted < FULL_HEIGHT ? CAMERA_RUNGS.find((item) => item.height >= wanted) : undefined;
    if (!rung) {
        return { active: true, maxBitrate: ceiling, scale: 1, maxFramerate: null };
    }
    return {
        active: true,
        maxBitrate: rung.maxBitrate,
        scale: Math.max(1, trackHeight(track) / rung.height),
        maxFramerate: rung.maxFramerate
    };
}
function codecKey(codec) {
    return codec.mimeType.toLowerCase() + ' ' + (codec.sdpFmtpLine ?? '');
}
function screenShape(wanted, track, fast) {
    const full = trackHeight(track);
    if (wanted === 0) {
        return { active: false, maxBitrate: screenCeiling(full), scale: 1, maxFramerate: null };
    }
    if (typeof wanted === 'number' && wanted <= SCREEN_SMALL_HEIGHT) {
        const height = Math.min(full, SCREEN_DEFAULT_HEIGHT);
        return { active: true, maxBitrate: screenCeiling(height), scale: Math.max(1, full / height), maxFramerate: SCREEN_SMALL_FRAMERATE };
    }
    const height = Math.min(full, typeof wanted === 'number' ? wanted : SCREEN_DEFAULT_HEIGHT);
    return { active: true, maxBitrate: screenCeiling(height), scale: Math.max(1, full / height), maxFramerate: fast ? null : SCREEN_FRAMERATE };
}
function audioCeiling(source) {
    return source === 'screen_share_audio' ? SCREEN_AUDIO_MAX_BITRATE : MIC_CEILING;
}
function withStereoOpus(sdp) {
    const params = 'stereo=1;sprop-stereo=1;maxaveragebitrate=' + SCREEN_AUDIO_MAX_BITRATE;
    return sdp.split(/(?=^m=)/m).map((section) => {
        if (!/^m=audio/.test(section))
            return section;
        const opus = /^a=rtpmap:(\d+) opus\/48000\/2[^\r\n]*/mi.exec(section);
        if (!opus)
            return section;
        const fmtp = new RegExp('^a=fmtp:' + opus[1] + ' ([^\\r\\n]*)', 'm');
        if (fmtp.test(section)) {
            return section.replace(fmtp, (_line, existing) => {
                const kept = existing.split(';').map((item) => item.trim()).filter((item) => item && !/^(stereo|sprop-stereo|maxaveragebitrate)=/.test(item));
                return 'a=fmtp:' + opus[1] + ' ' + [...kept, params].join(';');
            });
        }
        return section.replace(opus[0], opus[0] + '\r\na=fmtp:' + opus[1] + ' ' + params);
    }).join('');
}
function withoutOrphanPayloads(sdp) {
    const dropped = [];
    const cleaned = sdp.split(/(?=^m=)/m).map((section) => {
        const media = /^m=\S+ \S+ \S+((?: \d+)+)\s*$/m.exec(section);
        if (!media)
            return section;
        const declared = new Set(media[1].trim().split(/\s+/));
        return section.split('\n').filter((line) => {
            const attribute = /^a=(rtcp-fb|fmtp|rtpmap):(\d+)(?=\s)/.exec(line);
            if (!attribute || declared.has(attribute[2]))
                return true;
            dropped.push(attribute[1] + ':' + attribute[2]);
            return false;
        }).join('\n');
    }).join('');
    return { sdp: cleaned, dropped };
}
function describeDropped(dropped) {
    const unique = Array.from(new Set(dropped));
    return dropped.length + ' line(s) for payload types it does not declare (' + unique.slice(0, 8).join(' ') + (unique.length > 8 ? ' …' : '') + ')';
}
const PRIVATE_V4 = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
const PRIVATE_V6 = /^(::1$|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i;
function parseCandidate(candidate) {
    const line = candidate.candidate ?? '';
    const parts = line.replace(/^candidate:/, '').split(' ');
    if (parts.length < 8)
        return null;
    const address = parts[4];
    const typeIndex = parts.indexOf('typ');
    const type = typeIndex > -1 ? parts[typeIndex + 1] : '';
    const isPrivate = /\.local$/i.test(address) || PRIVATE_V4.test(address) || PRIVATE_V6.test(address);
    return { type, address, isPrivate };
}
function iceUfrag(sdp) {
    const match = /^a=ice-ufrag:(\S+)/m.exec(sdp);
    return match ? match[1] : null;
}
function withoutTransportQuery(servers) {
    const out = [];
    for (const server of servers) {
        const urls = [];
        for (const url of Array.isArray(server.urls) ? server.urls : [server.urls]) {
            const match = /^(turns?):([^?]*)\?transport=(udp|tcp)$/i.exec(url);
            if (!match) {
                urls.push(url);
            }
            else if (match[1].toLowerCase() === 'turns' || match[3].toLowerCase() === 'udp') {
                urls.push(match[1] + ':' + match[2]);
            }
        }
        if (urls.length > 0) {
            out.push({ ...server, urls });
        }
    }
    return out;
}
function openPeerConnection(config) {
    try {
        return new RTCPeerConnection(config);
    }
    catch (e) {
        const servers = withoutTransportQuery(config.iceServers ?? []);
        if (JSON.stringify(servers) === JSON.stringify(config.iceServers ?? [])) {
            throw e;
        }
        console.warn('p2p ice servers were not accepted, retrying without the transport query', e);
        return new RTCPeerConnection({ ...config, iceServers: servers });
    }
}
function describeInbound(stream) {
    if (!stream)
        return 'no stream';
    return stream.decoded + '/' + stream.received + 'f ' + stream.packets + 'p pli' + stream.pli + ' nack' + stream.nack;
}
const REFRESH_WATCH = 12000;
function describeOutbound(stream) {
    if (!stream)
        return 'no stream';
    return (stream.produced === null ? '?' : stream.produced) + 'c ' + stream.encoded + 'f ' + stream.packets + 'p ' + stream.limit + ' ' + kbps(encoderTarget(stream.limit, stream.target));
}
function kbps(bps) {
    return bps === null ? '?' : Math.round(bps / 1000) + 'k';
}
const SOURCE_KIND = {
    camera: 'video',
    microphone: 'audio',
    screen_share: 'video',
    screen_share_audio: 'audio'
};
const SOURCE_ORDER = ['camera', 'microphone', 'screen_share', 'screen_share_audio'];
export class P2PPeer {
    constructor(options) {
        this.options = options;
        this.transceivers = new Map();
        this.sourceOfTransceiver = new Map();
        this.remoteByMid = new Map();
        this.remoteBySource = new Map();
        this.remoteMids = {};
        this.pendingCandidates = [];
        this.heldPrivateCandidates = [];
        this.privateHoldTimer = null;
        this.localPublicIps = new Set();
        this.remotePublicIps = new Set();
        this.privateDecision = null;
        this.signalChain = Promise.resolve();
        this.makingOffer = false;
        this.ignoreOffer = false;
        this.restartPending = false;
        this.restartPendingAt = 0;
        this.waitingOffer = null;
        this.offersPlain = false;
        this.towardsFirefox = false;
        this.answerRecoveries = 0;
        this.restartCount = 0;
        this.restartsTotal = 0;
        this.restartTimer = null;
        this.restartTimerRun = null;
        this.restartDeadline = null;
        this.statsTimer = null;
        this.previousInbound = new Map();
        this.closed = false;
        this.everConnected = false;
        this.inboundPackets = 0;
        this.inboundChangedAt = 0;
        this.connectedAt = 0;
        this.expectInbound = false;
        this.connectDeadline = null;
        this.connectRelayTimer = null;
        this.peerPulse = null;
        this.peerPulses = [];
        this.remoteSamples = [];
        this.silenceNoted = 0;
        this.troubleAt = 0;
        this.heldSince = 0;
        this.heldWhy = '';
        this.holdTimer = null;
        this.holdSpent = false;
        this.holdRefreshes = 0;
        this.lastReleaseAt = 0;
        this.peerHeardAt = 0;
        this.connectStartedAt = Date.now();
        this.negotiatedAt = 0;
        this.stableAt = 0;
        this.restarting = false;
        this.lastOfferAt = 0;
        this.lastRestartOfferAt = 0;
        this.relayOnlyOwed = false;
        this.lastSilentNotice = new Map();
        this.failed = false;
        this.refreshWatch = new Map();
        this.lastOutbound = new Map();
        this.lastOutboundAt = 0;
        this.cameraRate = null;
        this.smallShare = false;
        this.sharePreviewAt = null;
        this.shareClearAt = null;
        this.shareFitsAt = null;
        this.shareRetryWait = SCREEN_RETRY_MS;
        this.shareLiftedAt = null;
        this.cameraScale = 1;
        this.micCeiling = new MicCeiling();
        this.pictureSize = new PictureSize();
        this.pictureShrink = 1;
        this.pictureShrunkFrom = 0;
        this.audioShapeRefused = new Set();
        this.videoShapeRefused = new Map();
        this.expectedVideo = new Set();
        this.receiveHold = new CallHold();
        this.holdApplied = -1;
        this.holdSeen = new Map();
        this.videoProgress = new Map();
        this.refreshedAt = new Map();
        this.loggedIce = null;
        this.loggedStatsAt = 0;
        this.bwe = { out: null, in: null };
        this.wanted = new Map();
        this.shapedFrom = new Map();
        this.screenDegradation = 'maintain-resolution';
        this.screenDegradationWritten = null;
        this.paramChains = new Map();
        this.localTracks = new Map();
        this.codecWatch = new Map();
        this.brokenCodecs = new Set();
        this.starvedNotedAt = new Map();
        this.peerCaps = null;
        this.quality = new QualityWatch();
        this.uploadJam = new UploadJam();
        this.shownVideo = new Set();
        this.expectedAudio = new Set();
        this.connection = 'connecting';
        this.stats = { bytesSent: 0, bytesReceived: 0, rtt: null, packetLoss: 0, quality: 'unknown', candidatePair: null, restarts: 0, codecs: { videoSend: null, videoRecv: null, audioSend: null, audioRecv: null }, impl: { enc: null, dec: null }, counters: { inAudio: 0, inVideo: 0, outAudio: 0, outVideo: 0, remoteAudio: 0, remoteVideo: 0, remoteAt: 0 } };
        this.relayed = null;
        this.relayLimits = { camera: 0, screen_share: 0 };
        this.uploadProbe = 'idle';
        this.widePasses = 0;
        this.raising = null;
        this.refusedCodecs = new Set();
        this.ownCaps = options.caps;
        this.pc = openPeerConnection({
            iceServers: options.iceServers,
            iceTransportPolicy: options.iceTransportPolicy,
            bundlePolicy: 'max-bundle',
            rtcpMuxPolicy: 'require'
        });
        this.pc.onnegotiationneeded = () => { void this.negotiate(); };
        this.pc.onicecandidate = (event) => this.onIceCandidate(event);
        this.pc.ontrack = (event) => this.onTrack(event);
        this.pc.oniceconnectionstatechange = () => this.onIceStateChange();
        this.pc.onconnectionstatechange = () => this.onConnectionStateChange();
        this.pc.onsignalingstatechange = () => this.onSignalingStateChange();
        if (!options.polite) {
            for (const source of SOURCE_ORDER) {
                const init = { direction: 'sendrecv' };
                if (SOURCE_KIND[source] === 'video') {
                    init.sendEncodings = [{ maxBitrate: source === 'screen_share' ? screenCeiling(SCREEN_DEFAULT_HEIGHT) : CAMERA_RELAY_MAX_BITRATE }];
                }
                else {
                    init.sendEncodings = [{ maxBitrate: audioCeiling(source) }];
                }
                const transceiver = this.pc.addTransceiver(SOURCE_KIND[source], init);
                this.transceivers.set(source, transceiver);
                this.sourceOfTransceiver.set(transceiver, source);
                if (SOURCE_KIND[source] === 'video') {
                    applyCodecPreferences(transceiver, offerOrder(this.ownCaps, source));
                }
                else if (source === 'microphone' && applyRedPreferences(transceiver)) {
                    this.trace('microphone offers RED first');
                }
            }
        }
        this.statsTimer = window.setInterval(() => { void this.collectStats(); }, STATS_INTERVAL);
        this.armConnectDeadline(NEGOTIATE_DEADLINE);
    }
    onSignalingStateChange() {
        if (this.closed || this.pc.signalingState !== 'stable' || !this.pc.localDescription || !this.pc.remoteDescription)
            return;
        this.stableAt = Date.now();
        if (this.negotiatedAt > 0)
            return;
        this.negotiatedAt = this.stableAt;
        this.trace('negotiated ' + (this.negotiatedAt - this.connectStartedAt) + 'ms after the peer was made: the connect clock starts');
        this.startConnectClock();
    }
    startConnectClock() {
        if (this.closed || this.everConnected)
            return;
        if (this.connectRelayTimer !== null)
            window.clearTimeout(this.connectRelayTimer);
        this.connectRelayTimer = window.setTimeout(() => {
            this.connectRelayTimer = null;
            if (this.closed || this.everConnected || this.held || this.restarting || this.restartDeadline !== null)
                return;
            if (this.polite) {
                this.trace('no connection ' + CONNECT_RELAY_AT + 'ms after the negotiation: the other side restarts over the relay alone, this side answers');
                return;
            }
            this.trace('no connection ' + CONNECT_RELAY_AT + 'ms after the negotiation, trying the relay alone');
            void this.restart(true, 'no connection', true);
        }, CONNECT_RELAY_AT);
        this.armConnectDeadline(CONNECT_DEADLINE);
    }
    armConnectDeadline(after) {
        this.clearConnectDeadline();
        this.connectDeadline = window.setTimeout(() => {
            this.connectDeadline = null;
            if (this.closed || this.everConnected || this.held)
                return;
            if (this.restarting || this.restartDeadline !== null) {
                this.armConnectDeadline(RESTART_DEADLINE);
                return;
            }
            const now = Date.now();
            const since = now - this.connectStartedAt;
            if (this.negotiatedAt === 0 && this.peerHeardAt > 0) {
                const more = Math.min(NEGOTIATE_IDLE - (now - this.peerHeardAt), NEGOTIATE_MAX - since);
                if (more > 250) {
                    this.trace('the offer and answer were not exchanged in ' + since + 'ms, but the other side spoke ' + (now - this.peerHeardAt) + 'ms ago: waiting up to ' + more + 'ms more');
                    this.armConnectDeadline(more);
                    return;
                }
            }
            this.fail('ice_failed', this.negotiatedAt === 0
                ? 'the offer and answer were not exchanged in ' + since + 'ms'
                : 'no connection ' + (Date.now() - this.negotiatedAt) + 'ms after the negotiation, ' + since + 'ms after the peer was made');
        }, after);
    }
    get polite() {
        return this.options.polite;
    }
    heardFromPeer() {
        this.peerHeardAt = Date.now();
    }
    politeWait() {
        if (this.holdSpent)
            return POLITE_UNREACHABLE_DELAY;
        let roundTrip = 0;
        try {
            roundTrip = this.options.signalRoundTrip ? this.options.signalRoundTrip() : 0;
        }
        catch (e) { }
        return Math.min(POLITE_RESTART_MAX, POLITE_RESTART_DELAY + 2 * Math.max(0, Number.isFinite(roundTrip) ? roundTrip : 0));
    }
    trace(line) {
        if (this.options.onTrace) {
            try {
                this.options.onTrace(line);
            }
            catch (e) { }
        }
    }
    warn(line, error) {
        const detail = error instanceof Error ? error.message : (typeof error === 'string' ? error : '');
        console.warn('p2p ' + line, error);
        this.trace('warn: ' + line + (detail ? ' (' + detail.slice(0, 160) + ')' : ''));
    }
    fail(reason, why) {
        if (this.closed || this.failed)
            return;
        this.failed = true;
        this.trace('giving the direct path up: ' + reason + ' (' + why + ')');
        this.options.onFailed(reason);
    }
    clearConnectDeadline() {
        if (this.connectDeadline !== null) {
            window.clearTimeout(this.connectDeadline);
            this.connectDeadline = null;
        }
    }
    setExpectInbound(expected) {
        if (this.expectInbound !== expected) {
            this.inboundChangedAt = Date.now();
            this.trace('expect inbound=' + expected);
        }
        this.expectInbound = expected;
    }
    setPeerPulse(pulse) {
        this.peerPulse = pulse;
        if (!pulse)
            return;
        const last = this.peerPulses[this.peerPulses.length - 1];
        if (last && last.relayAt === pulse.at)
            return;
        this.peerPulses.push({ ...pulse, relayAt: pulse.at, at: Date.now() });
        if (this.peerPulses.length > SAMPLE_HISTORY)
            this.peerPulses.shift();
    }
    pulseBody() {
        const counters = this.stats.counters;
        return {
            ice: this.pc.iceConnectionState,
            in: { a: counters.inAudio, v: counters.inVideo },
            out: { a: counters.outAudio, v: counters.outVideo }
        };
    }
    setExpectedVideo(sources) {
        for (const source of Array.from(this.videoProgress.keys())) {
            if (!sources.has(source))
                this.videoProgress.delete(source);
        }
        this.expectedVideo = new Set(sources);
    }
    setShownVideo(sources) {
        this.shownVideo = new Set(sources);
    }
    setExpectedAudio(sources) {
        this.expectedAudio = new Set(sources);
    }
    qualityReading(health) {
        return this.quality.reading(health);
    }
    redState() {
        const transceiver = this.transceivers.get('microphone');
        if (!transceiver)
            return null;
        const leads = (codecs) => String(codecs?.[0]?.mimeType ?? '').toLowerCase() === 'audio/red';
        try {
            return { send: leads(transceiver.sender.getParameters().codecs), recv: leads(transceiver.receiver.getParameters().codecs) };
        }
        catch (e) {
            return null;
        }
    }
    captureMode(source) {
        try {
            const settings = this.localTracks.get(source)?.getSettings();
            if (settings && typeof settings.width === 'number' && typeof settings.height === 'number') {
                return { width: settings.width, height: settings.height, ...(typeof settings.frameRate === 'number' ? { fps: Math.round(settings.frameRate) } : {}) };
            }
        }
        catch (e) { }
        return undefined;
    }
    qualityScope(sources) {
        const sending = new Set();
        for (const source of SOURCE_ORDER) {
            const track = this.localTracks.get(source);
            if (!track || track.readyState !== 'live' || track.enabled === false)
                continue;
            if (SOURCE_KIND[source] === 'video' && this.wanted.get(source) === 0)
                continue;
            sending.add(source);
        }
        return {
            sources,
            sending,
            playing: new Set([...this.shownVideo, ...this.expectedAudio]),
            sourceOfTrack: (id) => this.sourceOfInboundTrack(id),
            modeOf: (source) => this.captureMode(source)
        };
    }
    get isConnected() {
        const state = this.pc.iceConnectionState;
        return state === 'connected' || state === 'completed';
    }
    async setLocalTrack(source, track) {
        if (this.closed)
            return;
        const newShare = source === 'screen_share' && !this.localTracks.get(source);
        if (source === 'screen_share' && this.localTracks.get(source) !== track) {
            this.smallShare = false;
            this.sharePreviewAt = null;
            this.interruptShare();
            this.shareRetryWait = SCREEN_RETRY_MS;
            this.shareLiftedAt = null;
            this.lastOutbound.delete(source);
        }
        this.localTracks.set(source, track);
        if (track && this.wanted.get(source) === 0) {
            this.wanted.delete(source);
        }
        const transceiver = this.transceivers.get(source);
        if (!transceiver)
            return;
        if (newShare && track && this.isConnected) {
            const start = await this.startScreenSmall(track);
            if (this.closed || this.localTracks.get(source) !== track || this.transceivers.get(source) !== transceiver)
                return;
            if (start === 'reduced' && this.isConnected && this.wanted.get(source) !== 0) {
                this.smallShare = true;
                this.trace('screen starts reduced: camera queued on a narrow upload');
            }
            else if (start === 'preview' && this.isConnected && !this.wanted.has(source)) {
                this.sharePreviewAt = Date.now();
            }
        }
        await this.attachLocalTrack(transceiver, source, track);
    }
    async attachLocalTrack(transceiver, source, track) {
        try {
            await transceiver.sender.replaceTrack(track);
        }
        catch (e) {
            if (!this.closed)
                this.warn('replaceTrack failed', e);
        }
        this.applyWanted(source);
    }
    nextFreeSource(kind) {
        for (const source of SOURCE_ORDER) {
            if (SOURCE_KIND[source] === kind && !this.transceivers.has(source))
                return source;
        }
        return null;
    }
    async adoptOfferedSections() {
        const attach = [];
        for (const transceiver of this.pc.getTransceivers()) {
            if (!transceiver.mid || this.sourceOfTransceiver.has(transceiver))
                continue;
            const kind = transceiver.receiver.track ? transceiver.receiver.track.kind : '';
            const mapped = this.remoteMids[transceiver.mid];
            const source = mapped && !this.transceivers.has(mapped) ? mapped : this.nextFreeSource(kind);
            if (!source || SOURCE_KIND[source] !== kind)
                continue;
            this.transceivers.set(source, transceiver);
            this.sourceOfTransceiver.set(transceiver, source);
            try {
                transceiver.direction = 'sendrecv';
            }
            catch (e) {
                if (!this.closed)
                    this.warn('could not answer sendrecv', e);
            }
            if (kind === 'video') {
                applyCodecPreferences(transceiver, answerOrder(this.ownCaps, this.peerCaps, source));
            }
            else if (source === 'microphone' && applyRedPreferences(transceiver)) {
                this.trace('microphone answers RED first');
            }
            const track = this.localTracks.get(source);
            if (track) {
                attach.push(this.attachLocalTrack(transceiver, source, track));
            }
        }
        await Promise.all(attach);
    }
    setWanted(view) {
        for (const source of ['camera', 'screen_share']) {
            const raw = view[source];
            if (typeof raw !== 'number' || !Number.isFinite(raw))
                continue;
            const height = Math.max(0, Math.round(raw));
            if (this.wanted.get(source) === height)
                continue;
            if (source === 'screen_share')
                this.sharePreviewAt = null;
            if (source === 'screen_share' && !height) {
                this.smallShare = false;
                this.interruptShare();
                this.lastOutbound.delete(source);
            }
            this.wanted.set(source, height);
            this.applyWanted(source);
        }
    }
    setRelayLimits(limits) {
        const bps = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : 0;
        const next = { camera: bps(limits?.camera), screen_share: bps(limits?.screen) };
        if (next.camera === this.relayLimits.camera && next.screen_share === this.relayLimits.screen_share)
            return;
        this.relayLimits = next;
        this.trace('relay limits: ' + (next.camera || next.screen_share ? 'camera ' + (next.camera ? next.camera / 1000 + 'k' : 'none') + ', screen ' + (next.screen_share ? next.screen_share / 1000 + 'k' : 'none') : 'none'));
        this.applyWanted('camera');
        this.applyWanted('screen_share');
    }
    setScreenDegradation(preference) {
        if (this.screenDegradation === preference)
            return;
        this.screenDegradation = preference;
        this.applyWanted('screen_share');
    }
    setPeerCaps(caps) {
        this.peerCaps = caps;
        for (const source of SOURCE_ORDER) {
            if (SOURCE_KIND[source] === 'video')
                this.applyWanted(source);
        }
    }
    setOwnCaps(caps) {
        if (this.closed)
            return;
        this.ownCaps = caps;
        for (const [source, transceiver] of this.transceivers) {
            if (SOURCE_KIND[source] !== 'video')
                continue;
            applyCodecPreferences(transceiver, this.polite ? answerOrder(this.ownCaps, this.peerCaps, source) : offerOrder(this.ownCaps, source));
        }
        for (const source of SOURCE_ORDER) {
            if (SOURCE_KIND[source] === 'video')
                this.applyWanted(source);
        }
        void this.negotiate();
    }
    get negotiated() {
        return !!this.pc.currentLocalDescription && !!this.pc.currentRemoteDescription;
    }
    applyWanted(source) {
        if (this.closed || !this.negotiated)
            return;
        const transceiver = this.transceivers.get(source);
        if (!transceiver)
            return;
        if (SOURCE_KIND[source] === 'audio') {
            this.applyAudioShape(transceiver, source);
            return;
        }
        const retryLater = () => {
            const last = this.videoShapeRefused.get(source);
            const wait = last ? Math.min(30000, last.wait * 2) : STATS_INTERVAL;
            this.videoShapeRefused.set(source, { at: Date.now(), wait });
        };
        const run = async () => {
            if (this.closed || this.transceivers.get(source) !== transceiver)
                return;
            const sender = transceiver.sender;
            const wanted = this.wanted.get(source);
            let params;
            try {
                params = sender.getParameters();
            }
            catch (e) {
                return retryLater();
            }
            if (!params.encodings || params.encodings.length === 0)
                return retryLater();
            const encoding = params.encodings[0];
            const negotiated = (params.codecs || []).map((codec) => familyOf(codec)).filter((family) => family !== null);
            const family = this.peerCaps && negotiated.length > 0 ? chooseSendFamily(this.ownCaps, this.peerCaps, negotiated, source) : null;
            const picked = family ? negotiatedCodec(params.codecs || [], family, sendCapabilities()) : null;
            const refused = !!picked && this.refusedCodecs.has(codecKey(picked));
            const codec = refused ? null : picked;
            const fast = !!family && !!this.peerCaps && fastDirection(this.ownCaps, this.peerCaps, family);
            const shape = source === 'screen_share' ? screenShape(wanted, sender.track, fast) : cameraShape(wanted, sender.track, this.relayed === false ? CAMERA_DIRECT_MAX_BITRATE : CAMERA_RELAY_MAX_BITRATE);
            const limit = this.relayed === false ? 0 : this.relayLimits[source === 'screen_share' ? 'screen_share' : 'camera'];
            if (limit > 0 && shape.maxBitrate > limit)
                shape.maxBitrate = limit;
            if (source === 'camera')
                shape.scale = Math.max(shape.scale, this.pictureShrink);
            if (source === 'screen_share' && (this.smallShare || this.sharePreviewAt !== null)) {
                const lines = this.smallShare ? SCREEN_SQUEEZED_HEIGHT : SCREEN_SMALL_HEIGHT;
                shape.scale = Math.max(shape.scale, trackHeight(sender.track) / lines);
            }
            if (!sender.track)
                shape.active = false;
            const height = trackHeight(sender.track);
            const accepted = () => {
                this.videoShapeRefused.delete(source);
                this.shapedFrom.set(source, height);
                if (source === 'camera') {
                    this.cameraRate = shape.active ? shape.maxFramerate : 0;
                    this.cameraScale = shape.scale;
                }
            };
            const wantedCodec = codec ? codec.mimeType : null;
            const currentCodec = encoding.codec ? encoding.codec.mimeType : null;
            if (encoding.active === shape.active
                && encoding.maxBitrate === shape.maxBitrate
                && encoding.scaleResolutionDownBy === shape.scale
                && (encoding.maxFramerate ?? null) === (shape.maxFramerate ?? null)
                && (refused || currentCodec === wantedCodec)
                && this.shapedFrom.get(source) === height
                && (source !== 'screen_share' || this.screenDegradationWritten === this.screenDegradation)) {
                return accepted();
            }
            encoding.active = shape.active;
            encoding.maxBitrate = shape.maxBitrate;
            encoding.scaleResolutionDownBy = shape.scale;
            if (shape.maxFramerate) {
                encoding.maxFramerate = shape.maxFramerate;
            }
            else {
                delete encoding.maxFramerate;
            }
            const degradation = this.screenDegradation;
            if (source === 'screen_share') {
                params.degradationPreference = degradation;
            }
            if (codec) {
                encoding.codec = { mimeType: codec.mimeType, clockRate: codec.clockRate, sdpFmtpLine: codec.sdpFmtpLine, channels: codec.channels };
            }
            try {
                await sender.setParameters(params);
                accepted();
                if (source === 'screen_share')
                    this.screenDegradationWritten = degradation;
            }
            catch (e) {
                if (this.closed)
                    return;
                if (codec && /codec/i.test(String(e?.message ?? e))) {
                    this.refusedCodecs.add(codecKey(codec));
                    this.warn('setParameters refused ' + codec.mimeType + ', written again without it', e);
                    await run();
                    return;
                }
                if (!this.videoShapeRefused.has(source))
                    this.warn('setParameters failed', e);
                retryLater();
            }
        };
        const chain = (this.paramChains.get(source) ?? Promise.resolve()).then(run, run);
        this.paramChains.set(source, chain);
    }
    applyAudioShape(transceiver, source) {
        const run = async () => {
            if (this.closed)
                return;
            let params;
            try {
                params = transceiver.sender.getParameters();
            }
            catch (e) {
                return;
            }
            if (!params.encodings || params.encodings.length === 0)
                return;
            const encoding = params.encodings[0];
            const ceiling = source === 'microphone' ? this.micCeiling.bitrate : audioCeiling(source);
            const active = !!transceiver.sender.track;
            if (encoding.maxBitrate === ceiling && encoding.active === active) {
                this.audioShapeRefused.delete(source);
                return;
            }
            encoding.maxBitrate = ceiling;
            encoding.active = active;
            try {
                await transceiver.sender.setParameters(params);
                this.audioShapeRefused.delete(source);
            }
            catch (e) {
                if (this.closed)
                    return;
                if (!this.audioShapeRefused.has(source))
                    this.warn('audio setParameters failed', e);
                this.audioShapeRefused.add(source);
            }
        };
        const chain = (this.paramChains.get(source) ?? Promise.resolve()).then(run, run);
        this.paramChains.set(source, chain);
    }
    midMap() {
        const map = {};
        for (const transceiver of this.pc.getTransceivers()) {
            const source = this.sourceOfTransceiver.get(transceiver);
            if (transceiver.mid && source) {
                map[transceiver.mid] = source;
            }
        }
        return map;
    }
    async negotiate() {
        if (this.raising)
            await this.raising;
        if (this.closed)
            return;
        if (this.polite && !this.pc.remoteDescription) {
            this.restartPending = false;
            return;
        }
        if (this.waitingOffer)
            return;
        try {
            this.makingOffer = true;
            if (this.restartPending && this.offersUnapplied()) {
                await this.offerUnapplied();
                return;
            }
            this.restartPending = false;
            await this.pc.setLocalDescription();
            if (this.closed)
                return;
            if (this.pc.localDescription) {
                this.options.send({ kind: 'sdp', description: this.outgoing(this.pc.localDescription), mids: this.midMap() });
            }
        }
        catch (e) {
            this.warn('negotiation failed', e);
        }
        finally {
            this.makingOffer = false;
        }
    }
    get offerOut() {
        return this.makingOffer || this.waitingOffer !== null || this.pc.signalingState !== 'stable';
    }
    offersUnapplied() {
        return !this.offersPlain && this.pc.signalingState === 'stable'
            && this.towardsFirefox && !fromFirefox(this.pc.localDescription?.sdp);
    }
    async offerUnapplied() {
        this.restartPending = false;
        const offer = await this.pc.createOffer();
        if (this.closed)
            return;
        if (this.pc.signalingState !== 'stable')
            return;
        this.waitingOffer = { type: offer.type, sdp: offer.sdp };
        const sent = this.outgoing(this.waitingOffer);
        this.options.send({
            kind: 'sdp',
            description: { type: sent.type, sdp: inItsRole(sent.sdp ?? '', this.pc.currentLocalDescription?.sdp, this.pc.currentRemoteDescription?.sdp) },
            mids: this.midMap()
        });
        this.trace('the restart\'s offer is out to Firefox, applied here once it is answered');
    }
    async applyWaitingOffer() {
        const offer = this.waitingOffer;
        this.waitingOffer = null;
        if (!offer)
            return true;
        try {
            await this.pc.setLocalDescription(offer);
            return true;
        }
        catch (e) {
            if (this.closed)
                return false;
            this.warn('the restart\'s offer could not be applied with its answer here, restarting as with any browser', e);
            this.offersPlain = true;
            await this.requestIceRestart();
            return false;
        }
    }
    handleSignal(body) {
        const run = () => this.processSignal(body).catch((e) => {
            if (!this.closed)
                this.warn('signal failed', e);
        });
        this.signalChain = this.signalChain.then(run, run);
        return this.signalChain;
    }
    async processSignal(body) {
        if (this.closed)
            return;
        if (body.kind === 'sdp') {
            const description = body.description;
            const offerCollision = description.type === 'offer' && (this.offerOut || this.restartPending);
            if (description.type === 'offer')
                this.lastOfferAt = Date.now();
            this.towardsFirefox = fromFirefox(description.sdp);
            this.ignoreOffer = !this.polite && offerCollision;
            if (this.ignoreOffer)
                return;
            if (description.type === 'offer')
                this.waitingOffer = null;
            else if (description.type === 'answer' && !await this.applyWaitingOffer())
                return;
            if (body.mids) {
                this.applyRemoteMids(body.mids);
            }
            const heldUfrag = this.pc.remoteDescription ? iceUfrag(this.pc.remoteDescription.sdp) : null;
            const newIce = heldUfrag !== null && iceUfrag(description.sdp ?? '') !== heldUfrag;
            const restarted = description.type === 'offer' && newIce;
            if (restarted)
                this.lastRestartOfferAt = Date.now();
            if (newIce) {
                this.uploadProbe = 'idle';
                this.interruptSending();
            }
            const arrived = this.incoming(description);
            const local = this.withOwnMarks(arrived);
            try {
                await this.pc.setRemoteDescription(local);
            }
            catch (e) {
                let recovered = false;
                try {
                    await this.pc.setRemoteDescription(arrived);
                    if (this.uploadProbe === 'raised' && local.sdp?.includes('x-google-max-bitrate='))
                        this.uploadProbe = 'tried';
                    recovered = true;
                    this.warn('kept the description as it arrived', e);
                }
                catch (again) {
                    if (!this.closed)
                        this.warn('setRemoteDescription failed', again);
                }
                if (!recovered) {
                    if (description.type === 'answer')
                        await this.recoverRefusedAnswer();
                    return;
                }
            }
            if (this.closed)
                return;
            if (description.type === 'offer')
                this.waitingOffer = null;
            if (description.type === 'answer')
                this.answerRecoveries = 0;
            await this.flushCandidates();
            if (description.type === 'offer' && !this.closed) {
                await this.adoptOfferedSections();
                if (this.closed)
                    return;
                try {
                    await this.pc.setLocalDescription();
                    if (this.closed)
                        return;
                    if (this.pc.localDescription) {
                        this.options.send({ kind: 'sdp', description: this.outgoing(this.pc.localDescription), mids: this.midMap() });
                    }
                }
                catch (e) {
                    this.warn('answer failed', e);
                }
                for (const source of SOURCE_ORDER) {
                    this.applyWanted(source);
                }
                if (restarted && !this.everConnected && !this.isConnected && !this.held && !this.closed && !this.failed) {
                    if (this.restartDeadline !== null) {
                        this.watchAttempt('the other side\'s restart', null);
                    }
                    else if (!this.takeOtherAttempt(null)) {
                        this.trace('the other side restarted once more than this side counts: its deadline ends it');
                    }
                }
                else if (restarted && this.polite && !this.closed && !this.failed) {
                    this.endRestartWait();
                }
            }
            return;
        }
        if (body.kind === 'candidate') {
            const parsed = parseCandidate(body.candidate);
            if (parsed && parsed.type === 'srflx' && parsed.address) {
                this.remotePublicIps.add(parsed.address);
                this.reviewHeldCandidates();
            }
            if (parsed && parsed.type === 'host' && parsed.isPrivate) {
                this.holdPrivateCandidate(body.candidate);
                return;
            }
            await this.addRemoteCandidate(body.candidate);
            return;
        }
        if (body.kind === 'refresh') {
            this.refreshSource(body.source);
        }
    }
    refreshSource(source) {
        if (this.closed || SOURCE_KIND[source] !== 'video')
            return;
        const transceiver = this.transceivers.get(source);
        const track = transceiver ? transceiver.sender.track : null;
        if (!transceiver || !track || track.readyState !== 'live' || this.wanted.get(source) === 0)
            return;
        const now = Date.now();
        if (now - (this.refreshedAt.get(source) ?? 0) < REFRESH_MIN_INTERVAL)
            return;
        this.refreshedAt.set(source, now);
        const before = this.lastOutbound.get(source);
        this.refreshWatch.set(source, { at: now, encoded: before ? before.encoded : 0, produced: before ? before.produced : null, family: before ? before.family : null });
        this.trace('starting the ' + source + ' encoder over, the other side sees no picture');
        const sender = transceiver.sender;
        const toggle = async (active) => {
            if (this.closed)
                return;
            let params;
            try {
                params = sender.getParameters();
            }
            catch (e) {
                return;
            }
            if (!params.encodings || params.encodings.length === 0)
                return;
            params.encodings[0].active = active;
            try {
                await sender.setParameters(params);
            }
            catch (e) {
                if (!this.closed)
                    this.warn('refresh setParameters failed', e);
            }
        };
        const run = async () => {
            await toggle(false);
            await new Promise((resolve) => window.setTimeout(resolve, REFRESH_HOLD));
            await toggle(true);
        };
        const chain = (this.paramChains.get(source) ?? Promise.resolve()).then(run, run);
        this.paramChains.set(source, chain);
    }
    async addRemoteCandidate(candidate) {
        if (this.closed)
            return;
        if (!this.pc.remoteDescription) {
            this.pendingCandidates.push(candidate);
            return;
        }
        try {
            await this.pc.addIceCandidate(candidate);
        }
        catch (e) {
            if (!this.ignoreOffer && !this.closed) {
                this.warn('addIceCandidate failed', e);
            }
        }
    }
    holdPrivateCandidate(candidate) {
        if (this.options.iceTransportPolicy === 'relay' || this.privateDecision === 'drop') {
            return;
        }
        if (this.privateDecision === 'keep') {
            void this.addRemoteCandidate(candidate);
            return;
        }
        this.heldPrivateCandidates.push(candidate);
        this.reviewHeldCandidates();
        if (this.privateHoldTimer === null) {
            this.privateHoldTimer = window.setTimeout(() => {
                this.privateHoldTimer = null;
                this.decidePrivateCandidates('keep');
            }, PRIVATE_HOLD);
        }
    }
    reviewHeldCandidates() {
        if (this.privateDecision !== null || this.localPublicIps.size === 0 || this.remotePublicIps.size === 0)
            return;
        let shared = false;
        for (const ip of this.remotePublicIps) {
            if (this.localPublicIps.has(ip))
                shared = true;
        }
        this.decidePrivateCandidates(shared ? 'keep' : 'drop');
    }
    decidePrivateCandidates(decision) {
        if (this.privateDecision !== null)
            return;
        this.privateDecision = decision;
        if (this.privateHoldTimer !== null) {
            window.clearTimeout(this.privateHoldTimer);
            this.privateHoldTimer = null;
        }
        const held = this.heldPrivateCandidates;
        this.heldPrivateCandidates = [];
        if (decision === 'keep') {
            for (const candidate of held) {
                void this.addRemoteCandidate(candidate);
            }
        }
    }
    async flushCandidates() {
        const pending = this.pendingCandidates;
        this.pendingCandidates = [];
        for (const candidate of pending) {
            try {
                await this.pc.addIceCandidate(candidate);
            }
            catch (e) {
                this.warn('queued candidate failed', e);
            }
        }
    }
    onIceCandidate(event) {
        if (!event.candidate || !event.candidate.candidate)
            return;
        const parsed = parseCandidate(event.candidate.toJSON());
        if (parsed && parsed.type === 'srflx' && parsed.address) {
            this.localPublicIps.add(parsed.address);
            this.reviewHeldCandidates();
        }
        this.options.send({ kind: 'candidate', candidate: event.candidate.toJSON() });
    }
    reviewUpload(estimate, pairId) {
        if (!pairId) {
            this.widePasses = 0;
            return;
        }
        if (this.uploadPair !== pairId) {
            this.uploadProbe = 'idle';
            this.widePasses = 0;
            this.uploadPair = pairId;
        }
        if (this.uploadProbe !== 'idle')
            return;
        if (!this.isConnected) {
            this.widePasses = 0;
            return;
        }
        this.widePasses = estimate !== null && estimate >= UPLOAD_WIDE_BPS ? this.widePasses + 1 : 0;
        const screen = this.localTracks.get('screen_share');
        if (this.widePasses < UPLOAD_WIDE_PASSES || !screen || !canMarkUpload(this.pc.currentRemoteDescription?.sdp))
            return;
        const current = () => this.uploadProbe === 'idle' && !this.closed && !this.held && !this.restarting && !this.restartPending
            && !this.offerOut && this.pc.signalingState === 'stable' && this.isConnected && this.uploadPair === pairId
            && this.widePasses >= UPLOAD_WIDE_PASSES && this.localTracks.get('screen_share') === screen && screen.readyState !== 'ended';
        const run = async () => {
            if (!current())
                return;
            const pair = await this.pc.getStats().then(selectedPair, () => undefined);
            if (!current())
                return;
            if (!pair || pair.id !== pairId || !Number.isFinite(pair.availableOutgoingBitrate) || pair.availableOutgoingBitrate < UPLOAD_WIDE_BPS) {
                this.widePasses = 0;
                return;
            }
            if (!canMarkUpload(this.pc.currentRemoteDescription?.sdp))
                return;
            this.uploadProbe = 'tried';
            this.trace('the upload is wide (' + kbps(estimate) + '), tried to ' + UPLOAD_MOST_KBPS / 1000 + ' Mbps');
            this.raising = this.raiseUpload();
            await this.raising;
            this.raising = null;
        };
        this.signalChain = this.signalChain.then(run, run);
    }
    async raiseUpload() {
        const held = this.pc.currentRemoteDescription;
        if (!held?.sdp)
            return;
        try {
            const again = { type: held.type, sdp: withUploadMost(heldAgain(held.sdp), UPLOAD_MOST_KBPS) };
            if (held.type === 'offer') {
                await this.pc.setRemoteDescription(again);
                if (this.restartPending) {
                    await this.pc.setRemoteDescription({ type: 'rollback' });
                    return;
                }
                if (!this.closed)
                    await this.pc.setLocalDescription();
            }
            else {
                await this.pc.setLocalDescription();
                if (!this.closed)
                    await this.pc.setRemoteDescription(again);
            }
            if (!this.closed && this.uploadProbe === 'tried')
                this.uploadProbe = 'raised';
        }
        catch (e) {
            if (this.closed)
                return;
            this.warn('the upload is left to the browser', e);
            try {
                if (this.pc.signalingState === 'have-local-offer')
                    await this.pc.setLocalDescription({ type: 'rollback' });
                else if (this.pc.signalingState === 'have-remote-offer')
                    await this.pc.setRemoteDescription({ type: 'rollback' });
            }
            catch (again) {
                if (!this.closed)
                    this.warn('could not take the description back', again);
            }
        }
    }
    withOwnMarks(description) {
        try {
            if (!description.sdp)
                return description;
            const stereo = withStereoOpus(description.sdp);
            const sdp = this.uploadProbe === 'raised' ? withUploadMost(stereo, UPLOAD_MOST_KBPS) : stereo;
            return sdp ? { type: description.type, sdp } : description;
        }
        catch (e) {
            this.warn('could not mark the screen audio stereo and the upload\'s maximum', e);
            return description;
        }
    }
    outgoing(description) {
        const json = 'toJSON' in description ? description.toJSON() : description;
        try {
            const result = withoutOrphanPayloads(json.sdp ?? '');
            if (result.dropped.length > 0) {
                this.trace((json.type ?? 'description') + ' sent without ' + describeDropped(result.dropped));
            }
            return { type: json.type, sdp: result.sdp };
        }
        catch (e) {
            return json;
        }
    }
    incoming(description) {
        try {
            if (!description.sdp)
                return description;
            const result = withoutOrphanPayloads(description.sdp);
            if (result.dropped.length > 0) {
                this.trace((description.type ?? 'description') + ' arrived with ' + describeDropped(result.dropped) + ', dropped before applying it');
            }
            return { type: description.type, sdp: result.sdp };
        }
        catch (e) {
            return description;
        }
    }
    applyRemoteMids(mids) {
        this.remoteMids = mids;
        for (const [mid, track] of this.remoteByMid.entries()) {
            const source = mids[mid];
            if (source && source !== track.source) {
                this.remoteByMid.delete(mid);
                this.remoteBySource.delete(track.source);
                this.options.onTrack(track.source, null);
                track.detach();
                const renamed = new RemoteMediaTrack(track.mediaStreamTrack, source, this.options.onPlaybackBlocked, this.options.onViewChange);
                this.remoteByMid.set(mid, renamed);
                this.remoteBySource.set(source, renamed);
                this.options.onTrack(source, renamed);
            }
        }
    }
    guessSource(kind) {
        if (kind === 'audio') {
            return this.remoteBySource.has('microphone') ? 'screen_share_audio' : 'microphone';
        }
        return this.remoteBySource.has('camera') ? 'screen_share' : 'camera';
    }
    onTrack(event) {
        const mid = event.transceiver ? event.transceiver.mid : null;
        const source = (mid && this.remoteMids[mid]) ? this.remoteMids[mid] : this.guessSource(event.track.kind);
        const track = new RemoteMediaTrack(event.track, source, this.options.onPlaybackBlocked, this.options.onViewChange);
        if (mid) {
            this.remoteByMid.set(mid, track);
        }
        const previous = this.remoteBySource.get(source);
        if (previous) {
            previous.detach();
        }
        this.remoteBySource.set(source, track);
        event.track.onended = () => {
            if (this.remoteBySource.get(source) === track) {
                this.remoteBySource.delete(source);
                if (mid)
                    this.remoteByMid.delete(mid);
                track.detach();
                this.options.onTrack(source, null);
            }
        };
        this.options.onTrack(source, track);
    }
    remoteTrack(source) {
        return this.remoteBySource.get(source) ?? null;
    }
    setConnection(state) {
        if (this.connection === state)
            return;
        this.connection = state;
        this.options.onConnection(state);
    }
    clearRestartTimers() {
        this.restartTimerRun = null;
        if (this.restartTimer !== null) {
            window.clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
        if (this.restartDeadline !== null) {
            window.clearTimeout(this.restartDeadline);
            this.restartDeadline = null;
        }
    }
    onIceStateChange() {
        if (this.closed)
            return;
        const state = this.pc.iceConnectionState;
        this.trace('ice ' + state);
        if (!this.isConnected) {
            this.uploadProbe = 'idle';
            this.interruptSending();
        }
        if (state === 'connected' || state === 'completed') {
            this.everConnected = true;
            this.connectedAt = Date.now();
            this.inboundChangedAt = this.connectedAt;
            this.clearRestartTimers();
            this.clearConnectDeadline();
            this.setConnection('connected');
            for (const source of SOURCE_ORDER) {
                this.applyWanted(source);
            }
        }
        else if (state === 'disconnected') {
            this.setConnection('reconnecting');
            this.scheduleRestart(DISCONNECT_GRACE, 'ice disconnected');
        }
        else if (state === 'failed') {
            this.setConnection('reconnecting');
            this.scheduleRestart(0, 'ice failed');
        }
    }
    onConnectionStateChange() {
        if (this.closed)
            return;
        if (this.pc.connectionState === 'failed') {
            this.trace('connection state failed');
            this.setConnection('reconnecting');
            this.scheduleRestart(0, 'connection failed');
        }
    }
    scheduleRestart(delay, why) {
        if (this.restartTimer !== null || this.restarting || this.restartDeadline !== null)
            return;
        const startedAt = Date.now();
        const politeWait = this.polite ? this.politeWait() : 0;
        const wait = delay + politeWait;
        const run = () => {
            this.restartTimer = null;
            this.restartTimerRun = null;
            if (this.restartDeadline !== null)
                return;
            const otherRestarted = this.lastOfferAt >= startedAt || this.lastRestartOfferAt >= startedAt - politeWait;
            if (this.polite && otherRestarted && !this.isConnected && this.takeOtherAttempt(null))
                return;
            void this.restart(false, why, this.restartCount > 0);
        };
        this.restartTimer = window.setTimeout(run, wait);
        this.restartTimerRun = this.polite ? run : null;
    }
    takeOtherAttempt(giveUp) {
        if (this.closed || this.failed || this.held || this.restartCount >= MAX_RESTARTS)
            return false;
        this.restartCount++;
        this.troubleAt = Date.now();
        this.trace('the other side restarted, this side answered and watches it (restart ' + this.restartCount + ' of ' + MAX_RESTARTS + ')');
        this.watchAttempt('the other side\'s restart', giveUp);
        return true;
    }
    get held() {
        return this.heldSince > 0;
    }
    setSignalingHeld(held, why) {
        if (this.closed || this.failed)
            return;
        if (!held) {
            this.holdSpent = false;
            if (this.heldSince > 0)
                this.releaseHold(why);
            return;
        }
        if (this.heldSince > 0 || this.holdSpent)
            return;
        this.heldSince = Date.now();
        this.heldWhy = why;
        this.clearRestartTimers();
        this.trace('escalation held: ' + why);
        this.holdTimer = window.setTimeout(() => {
            this.holdTimer = null;
            if (this.heldSince === 0)
                return;
            this.holdSpent = true;
            this.releaseHold('still out of reach after ' + (SIGNALING_HOLD_MAX / 1000) + 's, the hold is spent until both sides can be reached again');
        }, SIGNALING_HOLD_MAX);
    }
    releaseHold(why) {
        const heldFor = Date.now() - this.heldSince;
        this.heldSince = 0;
        this.heldWhy = '';
        if (this.holdTimer !== null) {
            window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
        }
        const refresh = this.holdRefreshes < HOLD_REFRESHES;
        this.lastReleaseAt = Date.now();
        if (refresh) {
            this.holdRefreshes++;
            this.restartCount = 0;
        }
        this.trace('escalation released after ' + (heldFor / 1000).toFixed(1) + 's: ' + why + (refresh ? '' : ', the restarts stay as they were: given back ' + HOLD_REFRESHES + ' times since the connection was last healthy'));
        if (this.closed || this.failed)
            return;
        if (!this.everConnected && (refresh || this.connectDeadline === null)) {
            this.armConnectDeadline(refresh ? MAX_RESTARTS * RESTART_DEADLINE + 2000 : RESTART_DEADLINE);
        }
        if (!this.isConnected) {
            this.scheduleRestart(0, 'the other side can be reached again');
        }
    }
    judgeSilence(now, since, counters) {
        const quiet = (now - since) / 1000;
        const reports = this.remoteSamples.filter((sample) => sample.reportAt >= since);
        const pulses = this.peerPulses.filter((pulse) => pulse.at - PULSE_LAG >= since);
        const growth = (first, last) => first && last ? (last.a - first.a) + (last.v - first.v) : 0;
        const byReports = reports.length >= 2 ? growth({ a: reports[0].audio, v: reports[0].video }, { a: reports[reports.length - 1].audio, v: reports[reports.length - 1].video }) : 0;
        const byPulses = pulses.length >= 2 ? growth(pulses[0].out, pulses[pulses.length - 1].out) : 0;
        const lastPulse = this.peerPulses[this.peerPulses.length - 1];
        const peerAlive = (counters.remoteAt > 0 && now - counters.remoteAt <= REMOTE_REPORT_AGE) || (!!lastPulse && now - lastPulse.at <= REMOTE_REPORT_AGE);
        if (byReports >= SILENCE_SENT_MIN || byPulses >= SILENCE_SENT_MIN) {
            this.trace('no inbound for ' + quiet.toFixed(1) + 's while the peer sent ' + (byReports >= SILENCE_SENT_MIN ? byReports + ' packets by its own reports' : byPulses + ' packets by the relay\'s pulses') + ' during it: the path is dead');
            this.pathDead('nothing arrives while the peer sends');
            return true;
        }
        if (reports.length >= 2 || pulses.length >= 2) {
            const source = this.expectedVideo.size > 0 && counters.inVideo === 0 ? 'camera' : 'microphone';
            const last = this.lastSilentNotice.get(source) ?? 0;
            const trickle = Math.max(byReports, byPulses);
            this.trace('no inbound for ' + quiet.toFixed(1) + 's and the peer sent ' + (trickle > 0 ? 'nothing but ' + trickle + ' padding packets' : 'nothing') + ' during it (' + (reports.length >= 2 ? 'by its own reports' : 'by the relay\'s pulses') + '): its ' + source + ' stopped, not the path');
            if (now - last >= SILENT_NOTICE_MIN) {
                this.lastSilentNotice.set(source, now);
                this.options.onPeerSilent(source);
            }
            return true;
        }
        if (!peerAlive) {
            this.trace('no inbound for ' + quiet.toFixed(1) + 's and no word from the peer at all: the transport is dead');
            this.pathDead('nothing arrives, not even the peer\'s reports');
            return true;
        }
        if (now - since >= STALL_TIMEOUT * 2) {
            this.trace('no inbound for ' + quiet.toFixed(1) + 's and the peer\'s word does not settle it (' + reports.length + ' reports, ' + pulses.length + ' pulses since): treating the path as dead');
            this.pathDead('nothing arrives and the silence cannot be accounted for');
            return true;
        }
        if (this.silenceNoted === 0) {
            this.silenceNoted = now;
            this.trace('no inbound for ' + quiet.toFixed(1) + 's, waiting for the peer\'s word on it (' + reports.length + ' reports, ' + pulses.length + ' pulses since)');
        }
        return false;
    }
    pathDead(why) {
        if (this.closed || this.failed)
            return;
        if (this.held) {
            this.trace('the path looks dead (' + why + '), and no restart can be negotiated now: ' + this.heldWhy);
            return;
        }
        if (this.restarting || this.restartDeadline !== null || this.restartTimer !== null)
            return;
        this.troubleAt = Date.now();
        if (this.restartCount >= MAX_RESTARTS) {
            this.fail('path_dead', why + ', after ' + this.restartCount + ' restarts over the relay');
            return;
        }
        if (!this.polite) {
            void this.restart(true, why, true, 'path_dead');
            return;
        }
        const startedAt = Date.now();
        void this.useRelayOnly();
        const run = () => {
            this.restartTimer = null;
            this.restartTimerRun = null;
            if (this.closed || this.failed || this.held)
                return;
            if (this.lastOfferAt >= startedAt) {
                this.restartCount++;
                this.trace('the other side restarted over the relay, this side answered (restart ' + this.restartCount + ' of ' + MAX_RESTARTS + ')');
                this.watchAttempt('the other side\'s restart', 'path_dead');
                return;
            }
            void this.restart(true, why + ', no restart came from the other side', true, 'path_dead');
        };
        this.restartTimer = window.setTimeout(run, this.politeWait());
        this.restartTimerRun = run;
    }
    watchAttempt(what, giveUp) {
        if (this.restartDeadline !== null)
            window.clearTimeout(this.restartDeadline);
        const startedAt = Date.now();
        const inboundThen = this.inboundPackets;
        let extended = false;
        const judge = () => {
            this.restartDeadline = null;
            if (this.closed || this.failed || this.held)
                return;
            const down = !this.isConnected;
            const empty = !down && this.expectInbound && this.inboundPackets === inboundThen;
            const answeredAt = this.pc.signalingState === 'stable' && !this.waitingOffer ? Math.max(this.stableAt, startedAt) : 0;
            if (down) {
                const now = Date.now();
                const left = answeredAt ? RESTART_DEADLINE - (now - answeredAt) : startedAt + RESTART_DEADLINE + ANSWER_WAIT - now;
                if (left > 250) {
                    if (!extended) {
                        extended = true;
                        this.trace(what + (answeredAt ? ' was answered ' + (answeredAt - startedAt) + 'ms after it began: its checks get ' + RESTART_DEADLINE + 'ms from the answer' : ' has no answer yet: waiting up to ' + ANSWER_WAIT + 'ms more'));
                    }
                    this.restartDeadline = window.setTimeout(judge, left);
                    return;
                }
            }
            if (!down && !empty) {
                this.trace(what + ' brought the media back in ' + (Date.now() - startedAt) + 'ms');
                this.liftRelayOnly(what + ' brought the media back');
                return;
            }
            const failedWhy = down
                ? what + ' did not connect in ' + RESTART_DEADLINE + 'ms' + (answeredAt ? ' from its answer' : ', and was never answered')
                : what + ' connected and brought nothing in ' + RESTART_DEADLINE + 'ms';
            if (this.polite) {
                if (this.lastOfferAt > (answeredAt || startedAt) && this.takeOtherAttempt(down ? giveUp : 'path_dead'))
                    return;
                if (this.restartCount < MAX_RESTARTS && !this.holdSpent) {
                    this.awaitOtherAttempt(failedWhy, giveUp);
                    return;
                }
            }
            if (down) {
                void this.restart(false, failedWhy, true, giveUp);
            }
            else {
                void this.restart(true, failedWhy, true, 'path_dead');
            }
        };
        this.restartDeadline = window.setTimeout(judge, RESTART_DEADLINE);
    }
    awaitOtherAttempt(why, giveUp) {
        if (this.restartTimer !== null)
            window.clearTimeout(this.restartTimer);
        const waitFrom = Date.now();
        const wait = this.politeWait();
        const inboundThen = this.inboundPackets;
        this.trace(why + ': waiting up to ' + wait + 'ms for the other side\'s next restart');
        const run = () => {
            this.restartTimer = null;
            this.restartTimerRun = null;
            if (this.closed || this.failed || this.held || this.restarting || this.restartDeadline !== null)
                return;
            const down = !this.isConnected;
            if (!down && (!this.expectInbound || this.inboundPackets !== inboundThen)) {
                this.trace('the media came back while this side waited for the other side\'s restart');
                this.liftRelayOnly('the media came back');
                return;
            }
            if (this.lastOfferAt >= waitFrom && this.takeOtherAttempt(down ? giveUp : 'path_dead'))
                return;
            if (down) {
                void this.restart(false, why + ', and no restart came from the other side', true, giveUp);
            }
            else {
                void this.restart(true, why + ', and no restart came from the other side', true, 'path_dead');
            }
        };
        this.restartTimer = window.setTimeout(run, wait);
        this.restartTimerRun = run;
    }
    endRestartWait() {
        const run = this.restartTimerRun;
        if (this.restartTimer === null || !run)
            return;
        window.clearTimeout(this.restartTimer);
        run();
    }
    liftRelayOnly(why) {
        if (!this.relayOnlyOwed || this.closed)
            return;
        this.relayOnlyOwed = false;
        if (this.options.iceTransportPolicy === 'relay')
            return;
        const next = { ...this.pc.getConfiguration(), iceTransportPolicy: this.options.iceTransportPolicy };
        try {
            this.pc.setConfiguration(next);
        }
        catch (e) {
            try {
                this.pc.setConfiguration({ ...next, iceServers: withoutTransportQuery(next.iceServers ?? []) });
            }
            catch (again) {
                this.warn('could not go back to the call\'s own ICE policy', again);
                return;
            }
        }
        this.trace('back to the call\'s own ICE policy (' + this.options.iceTransportPolicy + '): ' + why);
    }
    async useRelayOnly() {
        const servers = await this.freshIceServers();
        if (this.closed)
            return;
        try {
            const config = this.pc.getConfiguration();
            this.pc.setConfiguration({ ...config, iceServers: servers.length > 0 ? servers : config.iceServers, iceTransportPolicy: 'relay' });
        }
        catch (e) {
            try {
                const config = this.pc.getConfiguration();
                this.pc.setConfiguration({ ...config, iceServers: withoutTransportQuery(servers), iceTransportPolicy: 'relay' });
            }
            catch (again) {
                this.warn('could not switch to relay only', again);
                return;
            }
        }
        this.relayOnlyOwed = this.polite;
    }
    async freshIceServers() {
        try {
            return await this.options.refreshIceServers();
        }
        catch (e) {
            return [];
        }
    }
    async restart(force = false, why = 'asked', relay = false, giveUp = null) {
        if (this.closed || this.failed || (this.isConnected && !force) || this.restarting)
            return;
        if (this.held) {
            this.trace('restart (' + why + ') waits: ' + this.heldWhy);
            return;
        }
        this.troubleAt = Date.now();
        if (this.restartCount >= MAX_RESTARTS) {
            this.fail(giveUp ?? (this.everConnected ? 'ice_lost' : 'ice_failed'), why + ', ' + this.restartCount + ' restarts did not bring the media back');
            return;
        }
        this.restarting = true;
        this.restartCount++;
        this.restartsTotal++;
        try {
            const servers = await this.freshIceServers();
            if (this.closed)
                return;
            const config = this.pc.getConfiguration();
            const next = { ...config, iceServers: servers.length > 0 ? servers : config.iceServers, iceTransportPolicy: relay ? 'relay' : this.options.iceTransportPolicy };
            try {
                this.pc.setConfiguration(next);
            }
            catch (e) {
                try {
                    this.pc.setConfiguration({ ...next, iceServers: withoutTransportQuery(next.iceServers ?? []) });
                }
                catch (again) {
                    this.warn('could not apply ice servers for the restart', again);
                }
            }
            this.relayOnlyOwed = this.polite && relay;
            this.trace('ice restart #' + this.restartsTotal + ' (' + why + '), ' + this.restartCount + ' of ' + MAX_RESTARTS + (relay ? ' over the relay alone' : ' on every candidate') + ' servers=' + (servers.length > 0 ? 'fresh' : 'held'));
            await this.restartIceNow();
        }
        finally {
            this.restarting = false;
        }
        if (this.closed)
            return;
        this.watchAttempt('restart #' + this.restartsTotal, giveUp);
    }
    restartIceNow() {
        const run = () => this.requestIceRestart().catch((e) => {
            if (!this.closed)
                this.warn('ice restart failed', e);
        });
        this.signalChain = this.signalChain.then(run, run);
        return this.signalChain;
    }
    async recoverRefusedAnswer() {
        if (this.closed || this.pc.signalingState !== 'have-local-offer')
            return;
        if (this.answerRecoveries >= ANSWER_RECOVERIES) {
            this.trace('the answer was refused again, ' + ANSWER_RECOVERIES + ' recoveries since the last one that applied: left to the attempt\'s deadline');
            return;
        }
        this.answerRecoveries++;
        try {
            await this.pc.setLocalDescription({ type: 'rollback' });
        }
        catch (e) {
            this.warn('could not roll back the offer whose answer was refused', e);
            return;
        }
        if (this.closed)
            return;
        this.trace('the answer was refused: this side\'s offer rolled back, ICE restarted so the next answer may carry new credentials');
        await this.requestIceRestart();
    }
    async requestIceRestart() {
        if (this.closed)
            return;
        if (typeof this.pc.restartIce === 'function') {
            this.restartPending = true;
            this.restartPendingAt = Date.now();
            this.pc.restartIce();
            return;
        }
        try {
            this.makingOffer = true;
            const offer = await this.pc.createOffer({ iceRestart: true });
            await this.pc.setLocalDescription(offer);
            if (this.pc.localDescription) {
                this.options.send({ kind: 'sdp', description: this.outgoing(this.pc.localDescription), mids: this.midMap() });
            }
        }
        catch (e) {
            this.warn('ice restart failed', e);
        }
        finally {
            this.makingOffer = false;
        }
    }
    renewRelay(servers) {
        if (this.closed || this.failed || servers.length === 0)
            return;
        try {
            this.pc.setConfiguration({ ...this.pc.getConfiguration(), iceServers: servers });
        }
        catch (e) {
            try {
                this.pc.setConfiguration({ ...this.pc.getConfiguration(), iceServers: withoutTransportQuery(servers) });
            }
            catch (again) {
                this.warn('could not apply the renewed ice servers', again);
                return;
            }
        }
        const relayed = this.stats.candidatePair?.local === 'relay';
        this.trace('relay credentials renewed' + (relayed ? ', moving this side\'s relay onto fresh allocations' : ''));
        if (!relayed)
            return;
        const startedAt = Date.now();
        window.setTimeout(() => {
            if (this.closed || this.failed || this.held || this.restarting || !this.isConnected)
                return;
            if (this.lastOfferAt >= startedAt) {
                this.trace('the other side restarted meanwhile, which moved this side\'s relay too');
                return;
            }
            this.restartsTotal++;
            this.trace('ice restart #' + this.restartsTotal + ' (the relay credentials are about to run out), not counted as an attempt');
            void this.restartIceNow();
        }, this.polite ? RENEW_POLITE_DELAY : 0);
    }
    reviewReceiveHold(look) {
        if (this.closed || !this.isConnected || receiveHoldOff())
            return;
        const now = Date.now();
        const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
        const watching = visible && this.expectedVideo.size > 0 && (look.decoded > 0 || look.freezes > 0);
        const change = this.receiveHold.look({ at: now, watching, freezes: look.freezes, frozenMs: look.frozenMs, lost: look.lost, nacks: look.nacks, jitterMs: look.jitterMs });
        if (change) {
            this.trace('receive hold ' + change.from + ' -> ' + change.to + 'ms, sound ' + soundHold(change.to) + 'ms: ' + (change.up
                ? (change.freezes ?? 0) + ' freezes (' + ((change.frozenMs ?? 0) / 1000).toFixed(1) + 's) with ' + (change.lost ?? 0) + ' lost, ' + (change.nacks ?? 0) + ' asked again, jitter up to ' + Math.round(change.jitterMs ?? 0) + 'ms'
                : Math.round((change.cleanMs ?? 0) / 1000) + 's without trouble'));
        }
        this.applyReceiveHold(this.receiveHold.ms);
    }
    applyReceiveHold(pictureMs) {
        let held = false;
        const sound = this.expectedVideo.size > 0 ? soundHold(pictureMs) : null;
        for (const [source, transceiver] of this.transceivers.entries()) {
            const receiver = transceiver.receiver;
            if (!('jitterBufferTarget' in receiver))
                continue;
            const target = SOURCE_KIND[source] === 'video' ? pictureMs : sound;
            held = true;
            if (receiver.jitterBufferTarget === target)
                continue;
            try {
                receiver.jitterBufferTarget = target;
            }
            catch (e) { }
        }
        if (held && this.holdApplied === -1) {
            this.trace('receive hold: pictures ' + pictureMs + 'ms, sound ' + soundHold(pictureMs) + 'ms');
        }
        if (held)
            this.holdApplied = pictureMs;
    }
    reviewLocalSizes() {
        if (this.sharePreviewAt !== null) {
            const age = Date.now() - this.sharePreviewAt;
            if (age < 0 || age >= STATS_INTERVAL) {
                this.sharePreviewAt = null;
                this.applyWanted('screen_share');
            }
        }
        for (const [source, transceiver] of this.transceivers.entries()) {
            if (SOURCE_KIND[source] !== 'video')
                continue;
            const retry = this.videoShapeRefused.get(source);
            if (retry) {
                const elapsed = Date.now() - retry.at;
                if (elapsed < 0 || elapsed >= retry.wait)
                    this.applyWanted(source);
                continue;
            }
            const track = transceiver.sender.track;
            const shaped = this.shapedFrom.get(source);
            if (!track || shaped === undefined)
                continue;
            if (trackHeight(track) !== shaped)
                this.applyWanted(source);
        }
    }
    reviewCodecs(report, byId) {
        const now = Date.now();
        const judging = this.isConnected && this.connectedAt > 0 && now - this.connectedAt >= STATS_INTERVAL;
        const watch = (key, dead, ready, grace) => {
            if (!dead) {
                this.codecWatch.delete(key);
                return false;
            }
            if (!ready)
                return false;
            const since = this.codecWatch.get(key);
            if (since === undefined) {
                this.codecWatch.set(key, now);
                return false;
            }
            return judging && now - since > grace;
        };
        const feeding = new Map();
        for (const transceiver of this.pc.getTransceivers()) {
            const track = transceiver.sender.track;
            if (transceiver.mid === null)
                continue;
            feeding.set(transceiver.mid, !!track && track.kind === 'video' && track.readyState === 'live' && !track.muted);
        }
        report.forEach((entry) => {
            if (entry.kind !== 'video')
                return;
            const codec = entry.codecId ? byId.get(entry.codecId) : null;
            const family = codec && typeof codec.mimeType === 'string' ? familyOf(codec) : null;
            if (!family)
                return;
            if (entry.type === 'inbound-rtp') {
                const frames = Number(entry.framesReceived ?? 0);
                const decoded = Number(entry.framesDecoded ?? 0);
                const gaveUp = typeof entry.decoderImplementation === 'string' && DEAD_DECODER.test(entry.decoderImplementation);
                if (decoded === 0 && frames > 0 && gaveUp) {
                    this.onCodecBroken(family, 'dec');
                    return;
                }
                if (watch('dec:' + entry.id + ':' + family, decoded === 0, frames >= CODEC_DECODE_FRAMES, CODEC_DECODE_GRACE)) {
                    this.onCodecBroken(family, 'dec');
                }
                return;
            }
            if (entry.type !== 'outbound-rtp' || entry.active === false)
                return;
            const source = entry.mediaSourceId ? byId.get(entry.mediaSourceId) : null;
            const produced = source ? Number(source.frames ?? NaN) : NaN;
            const counted = Number.isFinite(produced);
            const ready = counted ? produced >= CODEC_ENCODE_FRAMES : feeding.get(entry.mid) === true;
            const encoded = Number(entry.framesEncoded ?? 0);
            const key = 'enc:' + entry.id + ':' + family;
            if (watch(key, encoded === 0, ready, counted ? CODEC_ENCODE_GRACE : CODEC_ENCODE_SLOW_GRACE)) {
                const limit = typeof entry.qualityLimitationReason === 'string' ? entry.qualityLimitationReason : '?';
                const target = reportedTarget(entry);
                if (encoderStarved(limit, target)) {
                    this.codecWatch.delete(key);
                    this.noteStarved(family, encoderLimit(limit, target));
                }
                else {
                    this.onCodecBroken(family, 'enc', encoderLimit(limit, target));
                }
            }
        });
    }
    noteStarved(family, why) {
        const now = Date.now();
        if (now - (this.starvedNotedAt.get(family) ?? 0) < STARVED_NOTE_EVERY)
            return;
        this.starvedNotedAt.set(family, now);
        this.trace(family.replace('video/', '') + ' encodes nothing, but its encoder is starved (' + why + '): not written off');
    }
    onCodecBroken(family, direction, why = '') {
        const key = family + ':' + direction;
        if (this.closed || this.brokenCodecs.has(key))
            return;
        this.brokenCodecs.add(key);
        this.warn(family + ' negotiated but ' + (direction === 'dec' ? 'decoded no frame' : 'encoded no frame') + (why ? ' (' + why + ')' : '') + ', dropping it');
        this.options.onCodecBroken(family, direction);
    }
    interruptSending() {
        this.widePasses = 0;
        this.interruptShare();
        this.micCeiling.interrupt();
        this.pictureSize.interrupt();
        this.lastOutbound.clear();
        this.lastOutboundAt = 0;
    }
    interruptShare() {
        this.shareClearAt = null;
        this.shareFitsAt = null;
    }
    screenSending(screen) {
        return !!screen && !!this.transceivers.get('screen_share')?.sender.track
            && screen.encoded > (this.lastOutbound.get('screen_share')?.encoded ?? 0);
    }
    reviewMicCeiling(now, estimate, outbound, reducedShare, voice) {
        const videoSending = Array.from(outbound.entries()).some(([source, stream]) => stream.encoded > (this.lastOutbound.get(source)?.encoded ?? 0));
        const flow = this.cameraFlow(now, outbound);
        const squeezed = estimate !== null && estimate < MIC_SQUEEZED_BELOW && !!flow && pictureSuffers(flow);
        const starved = squeezed && (flow?.produced ?? 0) > 0;
        if (!this.micCeiling.review(now, estimate, videoSending || starved || reducedShare, squeezed || reducedShare ? 0 : undefined, voice))
            return;
        this.trace('microphone ceiling ' + kbps(this.micCeiling.bitrate) + ': bwe out=' + kbps(estimate) + (videoSending ? '' : ', no video going out'));
        this.applyWanted('microphone');
    }
    cameraFlow(now, outbound) {
        const camera = outbound.get('camera');
        const before = this.lastOutbound.get('camera');
        if (!camera || !before || camera.encoded < before.encoded || !this.transceivers.get('camera')?.sender.track)
            return null;
        const recovering = this.pictureSize.lines > 0 && camera.limit === 'none';
        if (!recovering && camera.limit !== 'bandwidth' && camera.limit !== '?')
            return null;
        const packets = camera.packets - before.packets;
        const flow = {
            produced: framesAsked(camera.produced !== null && before.produced !== null ? camera.produced - before.produced : null, this.cameraRate, now - this.lastOutboundAt),
            encoded: camera.encoded - before.encoded,
            waitMs: camera.waited !== null && before.waited !== null && packets > 0 ? 1000 * (camera.waited - before.waited) / packets : null
        };
        return recovering && (!flow.encoded || (flow.produced !== null && flow.produced <= 0) || pictureSuffers(flow)) ? null : flow;
    }
    async startScreenSmall(track) {
        const age = Date.now() - this.connectStartedAt;
        const mid = this.transceivers.get('camera')?.mid;
        if (age < 0 || age > SCREEN_START_WINDOW || mid == null || this.restarting || this.restartPending)
            return false;
        const connectedAt = this.connectedAt;
        let timer;
        try {
            const settings = track.getSettings();
            if (settings.displaySurface !== 'browser' || !settings.height || settings.height < 720)
                return false;
            const report = await Promise.race([
                this.pc.getStats(),
                new Promise(resolve => { timer = window.setTimeout(() => resolve(null), 100); })
            ]);
            if (!report || this.connectedAt !== connectedAt || this.restarting || this.restartPending)
                return false;
            const pair = selectedPair(report);
            const estimate = pair?.availableOutgoingBitrate;
            if (!pair?.id || (this.lastOutboundAt >= connectedAt && this.uploadPair && pair.id !== this.uploadPair)
                || !Number.isFinite(estimate) || estimate <= 0 || estimate >= SCREEN_PREVIEW_BELOW)
                return false;
            if (pair.state !== 'succeeded' && !(pair.state === 'in-progress' && pair.bytesSent > 0 && pair.bytesReceived > 0))
                return false;
            let measured = false, queued = false;
            report.forEach((s) => {
                if (s.type === 'outbound-rtp' && s.kind === 'video' && s.mid === mid
                    && (s.qualityLimitationReason === 'bandwidth' || s.qualityLimitationReason === 'none')
                    && s.framesEncoded > 0 && s.packetsSent >= 10 && Number.isFinite(s.totalPacketSendDelay) && s.totalPacketSendDelay >= 0) {
                    measured = true;
                    if (s.totalPacketSendDelay / s.packetsSent >= 1 / SCREEN_FRAMERATE)
                        queued = true;
                }
            });
            if (queued && estimate < SCREEN_SQUEEZED_BELOW)
                return 'reduced';
            return measured ? 'preview' : false;
        }
        catch (e) {
            return false;
        }
        finally {
            if (timer !== undefined)
                window.clearTimeout(timer);
        }
    }
    reviewShareSize(now, estimate, outbound) {
        const track = this.transceivers.get('screen_share')?.sender.track;
        const screen = outbound.get('screen_share');
        const before = this.lastOutbound.get('screen_share');
        const elapsed = now - this.lastOutboundAt;
        if (!track || track.enabled === false || track.readyState === 'ended' || track.muted
            || this.wanted.get('screen_share') === 0 || !screen || !before || screen.family !== before.family
            || estimate === null || !Number.isFinite(estimate) || estimate <= 0 || elapsed < STATS_INTERVAL / 2 || elapsed > 2 * STATS_INTERVAL
            || screen.encoded < before.encoded || screen.packets < before.packets || screen.waited === null || before.waited === null || screen.waited < before.waited) {
            this.interruptShare();
            return false;
        }
        const packets = screen.packets - before.packets;
        const wait = packets ? (screen.waited - before.waited) / packets : null;
        const frames = screen.encoded - before.encoded;
        const made = screen.produced !== null && before.produced !== null ? screen.produced - before.produced : null;
        if (this.smallShare) {
            const measured = screen.limit === 'none' || screen.limit === 'bandwidth';
            const clear = measured && frames > 0 && wait !== null && wait < SCREEN_QUEUED_S;
            const still = measured && !frames && made !== null && made <= 0;
            if (estimate < SCREEN_SQUEEZED_BELOW || (!clear && !still))
                this.shareFitsAt = null;
            else if (clear && this.shareFitsAt === null)
                this.shareFitsAt = now;
            if (!clear || this.shareFitsAt === null || now - this.shareFitsAt < this.shareRetryWait) {
                if (estimate < MIC_BACK_AT || !clear) {
                    this.shareClearAt = null;
                    return !frames && (made ?? 0) > 0 && screen.limit === 'bandwidth' && estimate < SCREEN_SQUEEZED_BELOW;
                }
                if (this.shareClearAt === null) {
                    this.shareClearAt = now;
                    return false;
                }
                if (now - this.shareClearAt < STATS_INTERVAL * 0.9)
                    return false;
            }
        }
        else {
            if (estimate >= SCREEN_SQUEEZED_BELOW || screen.limit !== 'bandwidth' || trackHeight(track) <= SCREEN_SQUEEZED_HEIGHT)
                return false;
            if (made !== null && made <= 0)
                return false;
            const rate = (this.wanted.get('screen_share') ?? Infinity) <= SCREEN_SMALL_HEIGHT ? SCREEN_SMALL_FRAMERATE : SCREEN_FRAMERATE;
            const asked = framesAsked(made, rate, elapsed);
            if (!((wait !== null && wait >= SCREEN_QUEUED_S) || (asked !== null && frames < asked / 2)))
                return false;
            if (frames * 1000 >= 3 * elapsed && packets > 0 && packets <= 12 * frames)
                return false;
        }
        this.smallShare = !this.smallShare;
        this.interruptShare();
        if (this.smallShare) {
            const relapsed = this.shareLiftedAt !== null && now - this.shareLiftedAt <= SCREEN_RELAPSE_MS;
            this.shareRetryWait = relapsed ? Math.min(2 * this.shareRetryWait, SCREEN_RETRY_MAX_MS) : SCREEN_RETRY_MS;
            this.shareLiftedAt = null;
        }
        else {
            this.shareLiftedAt = now;
        }
        this.trace('screen ' + (this.smallShare ? 'reduced' : 'restored') + ': bwe out=' + kbps(estimate));
        this.applyWanted('screen_share');
        return this.smallShare;
    }
    reviewPictureSize(now, estimate, outbound) {
        const camera = outbound.get('camera');
        const flow = this.cameraFlow(now, outbound);
        if (!this.transceivers.get('camera')?.sender.track || this.screenSending(outbound.get('screen_share'))) {
            this.pictureSize.reset();
            if (this.pictureShrink > 1) {
                this.pictureShrink = 1;
                this.applyWanted('camera');
            }
            return;
        }
        if (!camera || !flow) {
            this.pictureSize.interrupt();
            return;
        }
        const changed = this.pictureSize.review(now, { ...flow, estimate: estimate === null ? null : estimate / 1000, lines: camera.lines });
        const most = this.pictureSize.lines;
        const settled = camera.lines !== this.pictureShrunkFrom;
        const tooSmall = settled && this.pictureShrink > 1 && most > 0 && camera.lines > 0 && camera.lines < most * 0.75;
        if (!changed && !tooSmall)
            return;
        this.pictureShrink = shrinkFor(most, this.cameraScale, camera.lines);
        this.pictureShrunkFrom = camera.lines;
        this.trace('camera ' + (most ? 'at most ' + most + ' lines' : 'back at its full size') + ': bwe out=' + kbps(estimate) + ', was ' + camera.lines + ' lines, ' + flow.encoded + '/' + flow.produced + ' frames, waited ' + (flow.waitMs === null ? '?' : Math.round(flow.waitMs)) + ' ms, scale ' + this.pictureShrink.toFixed(2));
        this.applyWanted('camera');
    }
    async collectStats() {
        if (this.closed)
            return;
        for (const source of this.audioShapeRefused)
            this.applyWanted(source);
        this.reviewLocalSizes();
        if (this.restartPending && !this.offerOut && Date.now() - this.restartPendingAt > RESTART_PENDING_MAX) {
            this.trace('the restart\'s negotiation did not begin by itself, offering it');
            void this.negotiate();
        }
        try {
            const report = await this.pc.getStats();
            const byId = new Map();
            report.forEach((entry) => byId.set(entry.id, entry));
            this.reviewCodecs(report, byId);
            let bytesSent = 0;
            let bytesReceived = 0;
            let lost = 0;
            let received = 0;
            let inboundPackets = 0;
            const counters = { inAudio: 0, inVideo: 0, outAudio: 0, outVideo: 0, remoteAudio: 0, remoteVideo: 0, remoteAt: 0 };
            let rtt = null;
            let candidatePair = null;
            const codecs = { videoSend: null, videoRecv: null, audioSend: null, audioRecv: null };
            const impl = { enc: null, dec: null };
            const codecOf = (entry) => {
                const moving = Number(entry.framesEncoded ?? entry.framesDecoded ?? entry.packetsSent ?? entry.packetsReceived ?? 0) > 0;
                const codec = entry.codecId ? byId.get(entry.codecId) : null;
                if (!moving || !codec || typeof codec.mimeType !== 'string')
                    return null;
                return codec.mimeType.split('/')[1] ?? null;
            };
            let videoSendFrames = 0;
            let videoRecvFrames = 0;
            const sources = this.midMap();
            const inboundVideo = new Map();
            const outboundVideo = new Map();
            let speech;
            let bweOut = null;
            let bweIn = null;
            const holdLook = { freezes: 0, frozenMs: 0, lost: 0, nacks: 0, decoded: 0, jitterMs: 0 };
            report.forEach((entry) => {
                if (entry.type === 'outbound-rtp') {
                    bytesSent += Number(entry.bytesSent ?? 0);
                    if (entry.kind === 'video') {
                        counters.outVideo += Number(entry.packetsSent ?? 0);
                        const frames = Number(entry.framesEncoded ?? 0);
                        const codec = frames > videoSendFrames ? codecOf(entry) : null;
                        if (codec) {
                            videoSendFrames = frames;
                            codecs.videoSend = codec;
                            impl.enc = typeof entry.encoderImplementation === 'string' ? entry.encoderImplementation : null;
                        }
                        const source = sources[String(entry.mid ?? '')];
                        if (source) {
                            const capture = entry.mediaSourceId ? byId.get(entry.mediaSourceId) : undefined;
                            const codecEntry = entry.codecId ? byId.get(entry.codecId) : null;
                            outboundVideo.set(source, {
                                produced: capture && capture.frames !== undefined ? Number(capture.frames) : null,
                                encoded: frames,
                                packets: Number(entry.packetsSent ?? 0),
                                limit: typeof entry.qualityLimitationReason === 'string' ? entry.qualityLimitationReason : '?',
                                target: reportedTarget(entry),
                                lines: Math.min(Number(entry.frameWidth ?? 0) || 0, Number(entry.frameHeight ?? 0) || 0),
                                waited: typeof entry.totalPacketSendDelay === 'number' ? entry.totalPacketSendDelay : null,
                                family: codecEntry && typeof codecEntry.mimeType === 'string' ? familyOf(codecEntry) : null
                            });
                        }
                    }
                    else if (entry.kind === 'audio') {
                        counters.outAudio += Number(entry.packetsSent ?? 0);
                        if (sources[String(entry.mid ?? '')] === 'microphone') {
                            const track = this.localTracks.get('microphone');
                            if (track?.readyState === 'live' && track.enabled && !track.muted && entry.active !== false
                                && !this.localTracks.get('camera') && !this.localTracks.get('screen_share') && !this.localTracks.get('screen_share_audio')
                                && entry.id && Number.isFinite(entry.packetsSent)) {
                                const lost = byId.get(entry.remoteId)?.packetsLost;
                                speech = { track, id: entry.id, remoteId: entry.remoteId, sent: entry.packetsSent,
                                    lost: Number.isFinite(lost) ? lost : null };
                            }
                        }
                        const codec = codecOf(entry);
                        if (codec)
                            codecs.audioSend = codec;
                    }
                }
                else if (entry.type === 'inbound-rtp') {
                    bytesReceived += Number(entry.bytesReceived ?? 0);
                    inboundPackets += Number(entry.packetsReceived ?? 0);
                    if (entry.kind === 'video') {
                        counters.inVideo += Number(entry.packetsReceived ?? 0);
                        const frames = Number(entry.framesDecoded ?? 0);
                        const codec = frames > videoRecvFrames ? codecOf(entry) : null;
                        if (codec) {
                            videoRecvFrames = frames;
                            codecs.videoRecv = codec;
                            impl.dec = typeof entry.decoderImplementation === 'string' ? entry.decoderImplementation : null;
                        }
                        const source = sources[String(entry.mid ?? '')] ?? this.sourceOfInboundTrack(entry.trackIdentifier);
                        if (source) {
                            const codecEntry = entry.codecId ? byId.get(entry.codecId) : null;
                            inboundVideo.set(source, {
                                decoded: frames,
                                received: Number(entry.framesReceived ?? 0),
                                packets: Number(entry.packetsReceived ?? 0),
                                pli: Number(entry.pliCount ?? 0),
                                nack: Number(entry.nackCount ?? 0),
                                family: codecEntry && typeof codecEntry.mimeType === 'string' ? familyOf(codecEntry) : null
                            });
                            if (this.expectedVideo.has(source)) {
                                const now = {
                                    freezes: Number(entry.freezeCount ?? 0),
                                    frozenMs: Number(entry.totalFreezesDuration ?? 0) * 1000,
                                    lost: Number(entry.packetsLost ?? 0),
                                    nacks: Number(entry.nackCount ?? 0),
                                    decoded: frames
                                };
                                const seen = this.holdSeen.get(entry.id) ?? now;
                                holdLook.freezes += Math.max(0, now.freezes - seen.freezes);
                                holdLook.frozenMs += Math.max(0, now.frozenMs - seen.frozenMs);
                                holdLook.lost += Math.max(0, now.lost - seen.lost);
                                holdLook.nacks += Math.max(0, now.nacks - seen.nacks);
                                holdLook.decoded += Math.max(0, now.decoded - seen.decoded);
                                holdLook.jitterMs = Math.max(holdLook.jitterMs, Number(entry.jitter ?? 0) * 1000);
                                this.holdSeen.set(entry.id, now);
                            }
                        }
                    }
                    else if (entry.kind === 'audio') {
                        counters.inAudio += Number(entry.packetsReceived ?? 0);
                        const codec = codecOf(entry);
                        if (codec)
                            codecs.audioRecv = codec;
                    }
                    const previous = this.previousInbound.get(entry.id) ?? { lost: 0, received: 0 };
                    const currentLost = Number(entry.packetsLost ?? 0);
                    const currentReceived = Number(entry.packetsReceived ?? 0);
                    lost += Math.max(0, currentLost - previous.lost);
                    received += Math.max(0, currentReceived - previous.received);
                    this.previousInbound.set(entry.id, { lost: currentLost, received: currentReceived });
                }
                else if (entry.type === 'remote-outbound-rtp') {
                    const sent = Number(entry.packetsSent ?? 0);
                    if (entry.kind === 'audio') {
                        counters.remoteAudio += sent;
                    }
                    else if (entry.kind === 'video') {
                        counters.remoteVideo += sent;
                    }
                    const at = Number(entry.timestamp ?? 0);
                    if (at > counters.remoteAt)
                        counters.remoteAt = at;
                }
            });
            const pair = selectedPair(report);
            if (pair) {
                if (typeof pair.currentRoundTripTime === 'number') {
                    rtt = pair.currentRoundTripTime;
                }
                const local = byId.get(pair.localCandidateId);
                const remote = byId.get(pair.remoteCandidateId);
                if (Number.isFinite(pair.availableOutgoingBitrate) && pair.availableOutgoingBitrate >= 0)
                    bweOut = pair.availableOutgoingBitrate;
                if (typeof pair.availableIncomingBitrate === 'number')
                    bweIn = pair.availableIncomingBitrate;
                candidatePair = {
                    local: local ? local.candidateType ?? null : null,
                    remote: remote ? remote.candidateType ?? null : null,
                    protocol: local ? (local.relayProtocol ?? local.protocol ?? null) : null
                };
            }
            const now = Date.now();
            if (this.isConnected)
                this.quality.tick(report, this.qualityScope(sources), now);
            if (pair && this.isConnected && this.uploadJam.review(jamReading(pair, now))) {
                this.trace(this.uploadJam.jammed ? 'upload jammed' : 'upload no longer jammed');
                this.options.onUploadJam?.(this.uploadJam.jammed);
            }
            if (faultInbound() && this.everConnected) {
                inboundPackets = this.inboundPackets;
            }
            const lastSample = this.remoteSamples[this.remoteSamples.length - 1];
            if (counters.remoteAt > 0 && (!lastSample || lastSample.reportAt !== counters.remoteAt)) {
                this.remoteSamples.push({ audio: counters.remoteAudio, video: counters.remoteVideo, reportAt: counters.remoteAt });
                if (this.remoteSamples.length > SAMPLE_HISTORY)
                    this.remoteSamples.shift();
            }
            if (inboundPackets > this.inboundPackets) {
                this.inboundPackets = inboundPackets;
                this.inboundChangedAt = now;
                this.silenceNoted = 0;
            }
            else if (inboundPackets < this.inboundPackets) {
                this.inboundPackets = inboundPackets;
                this.inboundChangedAt = now;
                this.silenceNoted = 0;
            }
            else if (this.isConnected && this.expectInbound && this.connectedAt > 0 && now - Math.max(this.inboundChangedAt, this.connectedAt) >= STALL_TIMEOUT) {
                this.stats = { ...this.stats, counters };
                if (this.judgeSilence(now, Math.max(this.inboundChangedAt, this.connectedAt), counters)) {
                    this.inboundChangedAt = now;
                    this.silenceNoted = 0;
                }
            }
            if (this.restartCount > 0 && this.isConnected && this.troubleAt > 0 && now - this.troubleAt >= HEALTHY_RESET && (now - this.inboundChangedAt < STALL_TIMEOUT || !this.expectInbound)) {
                this.trace((this.expectInbound ? 'media has flowed' : 'the connection has held, with nothing expected from the other side,') + ' for ' + (HEALTHY_RESET / 1000) + 's since the last trouble, the restarts are back');
                this.restartCount = 0;
                this.liftRelayOnly('the restarts are back');
            }
            if (this.holdRefreshes > 0 && !this.held && this.isConnected && now - this.lastReleaseAt >= HEALTHY_RESET && now - this.troubleAt >= HEALTHY_RESET && (now - this.inboundChangedAt < STALL_TIMEOUT || !this.expectInbound)) {
                this.holdRefreshes = 0;
            }
            this.reviewReceiveHold(holdLook);
            this.bwe = { out: bweOut, in: bweIn };
            const gap = this.lastOutboundAt && (now < this.lastOutboundAt || now - this.lastOutboundAt > 2 * STATS_INTERVAL);
            if (!this.isConnected || this.uploadPair !== pair?.id || gap)
                this.interruptSending();
            if (this.isConnected) {
                const reducedShare = this.reviewShareSize(now, bweOut, outboundVideo);
                this.reviewMicCeiling(now, bweOut, outboundVideo, reducedShare, speech && pair?.id ? { ...speech, rtt } : undefined);
                this.reviewPictureSize(now, bweOut, outboundVideo);
                this.lastOutbound = outboundVideo;
                this.lastOutboundAt = now;
            }
            this.reviewUpload(bweOut, pair?.id);
            this.reviewVideoSources(now, inboundVideo);
            for (const [source, at] of this.refreshedAt.entries()) {
                if (now - at > REFRESH_WATCH)
                    continue;
                const stream = outboundVideo.get(source);
                this.trace(source + ' ' + ((now - at) / 1000).toFixed(1) + 's after the restart: ' + describeOutbound(stream) + ' bwe out=' + kbps(bweOut));
                const watch = this.refreshWatch.get(source);
                if (!watch || !stream || now - at < CODEC_ENCODE_GRACE)
                    continue;
                const producedSince = stream.produced !== null && watch.produced !== null ? stream.produced - watch.produced : null;
                const encodedSince = stream.encoded - watch.encoded;
                if (producedSince !== null && producedSince >= CODEC_ENCODE_FRAMES && encodedSince === 0 && stream.family) {
                    const why = encoderLimit(stream.limit, stream.target);
                    this.refreshWatch.delete(source);
                    if (encoderStarved(stream.limit, stream.target)) {
                        this.trace('the ' + source + ' encoder took ' + producedSince + ' frames since the restart and encoded none, starved (' + why + '): ' + stream.family.replace('video/', '') + ' is not written off');
                    }
                    else {
                        this.trace('the ' + source + ' encoder took ' + producedSince + ' frames since the restart and encoded none (' + why + '): ' + stream.family.replace('video/', '') + ' is dead here');
                        this.onCodecBroken(stream.family, 'enc', why);
                    }
                }
            }
            const packetLoss = (lost + received) > 0 ? lost / (lost + received) : 0;
            let quality = 'unknown';
            if (!this.isConnected) {
                quality = this.everConnected ? 'lost' : 'unknown';
            }
            else if (packetLoss < 0.02 && (rtt === null || rtt < 0.15)) {
                quality = 'excellent';
            }
            else if (packetLoss < 0.05 && (rtt === null || rtt < 0.3)) {
                quality = 'good';
            }
            else {
                quality = 'poor';
            }
            this.stats = { bytesSent, bytesReceived, rtt, packetLoss, quality, candidatePair, restarts: this.restartsTotal, codecs, impl, counters };
            this.options.onStats(this.stats);
            if (candidatePair) {
                const relayed = candidatePair.local === 'relay' || candidatePair.remote === 'relay';
                if (relayed !== this.relayed) {
                    this.relayed = relayed;
                    this.trace('camera ceiling ' + (relayed ? CAMERA_RELAY_MAX_BITRATE : CAMERA_DIRECT_MAX_BITRATE) / 1000 + 'k: ' + (relayed ? 'relayed' : 'direct'));
                    this.applyWanted('camera');
                    this.applyWanted('screen_share');
                }
            }
            const ice = this.pc.iceConnectionState;
            if (ice !== this.loggedIce || now - this.loggedStatsAt > 30000) {
                this.loggedIce = ice;
                this.loggedStatsAt = now;
                const video = Array.from(inboundVideo.entries())
                    .map(([source, item]) => source + '=' + describeInbound(item))
                    .join(' ');
                const sent = Array.from(outboundVideo.entries())
                    .map(([source, item]) => source + '=' + describeOutbound(item))
                    .join(' ');
                this.trace('stats ice=' + ice + ' sent=' + bytesSent + ' recv=' + bytesReceived +
                    ' videoSend=' + (codecs.videoSend ?? 'null') + ' videoRecv=' + (codecs.videoRecv ?? 'null') +
                    ' audioSend=' + (codecs.audioSend ?? 'null') + ' audioRecv=' + (codecs.audioRecv ?? 'null') +
                    ' rtt=' + (rtt === null ? 'null' : rtt.toFixed(3)) + ' loss=' + packetLoss.toFixed(3) +
                    ' bwe out=' + kbps(bweOut) + ' in=' + kbps(bweIn) +
                    (video ? ' in[' + video + ']' : '') + (sent ? ' out[' + sent + ']' : ''));
            }
        }
        catch {
            this.interruptSending();
        }
    }
    sourceOfInboundTrack(trackId) {
        if (typeof trackId !== 'string' || !trackId)
            return null;
        for (const [source, track] of this.remoteBySource.entries()) {
            if (track.mediaStreamTrack.id === trackId)
                return source;
        }
        return null;
    }
    reviewVideoSources(now, inbound) {
        if (!this.isConnected || this.connectedAt === 0)
            return;
        for (const source of this.expectedVideo) {
            if (source !== 'camera' && source !== 'screen_share')
                continue;
            const stream = inbound.get(source);
            const frames = stream?.decoded ?? 0;
            const progress = this.videoProgress.get(source);
            if (!progress) {
                this.videoProgress.set(source, { frames, since: now, refreshed: false });
                continue;
            }
            if (frames !== progress.frames) {
                progress.frames = frames;
                progress.since = now;
                progress.refreshed = false;
                continue;
            }
            const quiet = now - Math.max(progress.since, this.connectedAt);
            if (quiet >= STATS_INTERVAL) {
                this.trace(source + ' silent ' + (quiet / 1000).toFixed(1) + 's: ' + describeInbound(stream) + ' bwe in=' + kbps(this.bwe.in));
            }
            if (quiet <= VIDEO_STALL_TIMEOUT)
                continue;
            progress.since = now;
            if (!progress.refreshed) {
                progress.refreshed = true;
                progress.receivedAtAsk = stream ? stream.received : 0;
                progress.packetsAtAsk = stream ? stream.packets : 0;
                this.trace('no picture from ' + source + ' for ' + VIDEO_STALL_TIMEOUT + 'ms, asking for a fresh one');
                this.options.send({ kind: 'refresh', source });
                continue;
            }
            progress.refreshed = false;
            const assembled = stream ? stream.received - (progress.receivedAtAsk ?? 0) : 0;
            const packets = stream ? stream.packets - (progress.packetsAtAsk ?? 0) : 0;
            if (assembled > 0 && stream && stream.family) {
                this.trace('still no picture from ' + source + ' after asking, while ' + assembled + ' frames arrived whole: the ' + stream.family.replace('video/', '') + ' decoder is dead here');
                this.onCodecBroken(stream.family, 'dec');
                continue;
            }
            if (packets > 0) {
                this.trace('still no picture from ' + source + ' after asking: ' + packets + ' packets arrived and no frame was whole, the path is losing too much');
                this.pathDead('the ' + source + ' arrives too broken to decode');
                continue;
            }
            this.trace('still no picture from ' + source + ' after asking and nothing arrived for it at all: the sender\'s ' + source + ' stopped, not the path');
            const kind = 'camera';
            const last = this.lastSilentNotice.get(kind) ?? 0;
            if (source === 'camera' && now - last >= SILENT_NOTICE_MIN) {
                this.lastSilentNotice.set(kind, now);
                this.options.onPeerSilent(kind);
            }
        }
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        this.clearRestartTimers();
        this.clearConnectDeadline();
        if (this.connectRelayTimer !== null) {
            window.clearTimeout(this.connectRelayTimer);
            this.connectRelayTimer = null;
        }
        if (this.holdTimer !== null) {
            window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
        }
        this.heldSince = 0;
        this.holdSpent = false;
        if (this.privateHoldTimer !== null) {
            window.clearTimeout(this.privateHoldTimer);
            this.privateHoldTimer = null;
        }
        this.heldPrivateCandidates = [];
        this.pendingCandidates = [];
        this.waitingOffer = null;
        if (this.statsTimer !== null) {
            window.clearInterval(this.statsTimer);
            this.statsTimer = null;
        }
        for (const track of this.remoteBySource.values()) {
            track.detach();
        }
        this.remoteBySource.clear();
        this.remoteByMid.clear();
        this.pc.onnegotiationneeded = null;
        this.pc.onicecandidate = null;
        this.pc.ontrack = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.onconnectionstatechange = null;
        try {
            this.pc.close();
        }
        catch (e) { }
        this.setConnection('closed');
    }
}
