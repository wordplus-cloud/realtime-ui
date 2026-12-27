import { P2PPeer } from "./peer.js";
import { P2PSignaling } from "./signaling.js";
import { fromBase64, isSealedSignal, SignalCipher, toBase64 } from "./cipher.js";
import { forgetBroken, hardwareFamilies, markBroken, probeCodecCaps } from "./codecs.js";
import { appLabel, browserLabel, deviceKind, networkEstimate, networkType, platformLabel } from "./platform.js";
import { VERSION } from "../version.js";
import { callUserOf } from "./users.js";
import { CallHealthWatch } from "./health.js";
import { compareStreamIds } from "./types.js";
const VISIBLE_DEFAULT = { camera: false, microphone: false, screen_share: false, screen_share_audio: false };
const VIEW_SETTLE_MS = 300;
const VIEW_SETTLE_MAX = 1200;
const REPORT_BYTES_MS = 15000;
const VIDEO_SOURCES = ['camera', 'screen_share'];
const KEEPALIVE_MS = 60000;
const SETUP_ALIVE_MS = 5000;
const SETUP_ALIVE_RECENT_MS = SETUP_ALIVE_MS - 1000;
const REJOIN_WAIT_MS = 3000;
const REJOIN_CHECK_MS = 1000;
const TRACE_FLUSH_MS = 2000;
const TRACE_MAX_LINES = 200;
export const DATA_MAX_BYTES = 1024;
const DATA_MAX_BASE64 = Math.ceil(DATA_MAX_BYTES / 3) * 4;
const DATA_BURST = 8;
const DATA_WINDOW_MS = 2000;
const STATE_RESEND_TICKS = 8;
const RENEW_MARGIN = 10 * 60000;
const RENEW_JOIN_DELAY = 1000;
const RENEW_MIN_DELAY = 60000;
const TIMER_MAX = 2 ** 31 - 1;
const ICE_SERVERS_BUDGET = 2000;
function roomTokenUsable(token) {
    try {
        const payload = token.split('.')[1] ?? '';
        const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
        return typeof claims.exp !== 'number' || claims.exp * 1000 - Date.now() > 60000;
    }
    catch (e) {
        return false;
    }
}
function keepaliveMs() {
    try {
        const value = Number(window.localStorage.getItem('bm_p2p_keepalive_ms'));
        if (Number.isFinite(value) && value >= 3000)
            return value;
    }
    catch (e) { }
    return KEEPALIVE_MS;
}
function iceTransportPolicy() {
    try {
        return window.localStorage.getItem('bm_p2p_ice_policy') === 'relay' ? 'relay' : 'all';
    }
    catch (e) {
        return 'all';
    }
}
function sdpHold() {
    try {
        const ms = Number(window.localStorage.getItem('bm_p2p_hold_sdp'));
        return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 60000) : 0;
    }
    catch (e) {
        return 0;
    }
}
function forcedFailure() {
    try {
        return window.localStorage.getItem('bm_p2p_force_fail') === '1';
    }
    catch (e) {
        return false;
    }
}
function ignoreFallback() {
    try {
        return window.localStorage.getItem('bm_p2p_ignore_fallback') === '1';
    }
    catch (e) {
        return false;
    }
}
export class P2PCallSession {
    constructor(options) {
        this.listeners = new Map();
        this.localTracks = new Map();
        this.blockedElements = new Set();
        this.peer = null;
        this.role = 'polite';
        this.generation = -1;
        this.iceServers = [];
        this.epoch = 0;
        this.lastId = null;
        this.heardIds = new Set();
        this.pendingSignals = [];
        this.dataSentAt = [];
        this.remoteState = { ...VISIBLE_DEFAULT };
        this.remoteStateKnown = false;
        this.quality = 'unknown';
        this.stateTimer = null;
        this.aliveTimer = null;
        this.aliveAt = 0;
        this.setupAliveTimer = null;
        this.viewTimer = null;
        this.sentView = null;
        this.pictureFloor = null;
        this.viewPendingSince = 0;
        this.remoteWanted = null;
        this.screenDegradation = 'maintain-resolution';
        this.handedOff = false;
        this.cipher = null;
        this.sentReport = null;
        this.sentReportAt = 0;
        this.knownCodecs = { videoSend: null, videoRecv: null, audioSend: null, audioRecv: null };
        this.bytesSeen = { sent: 0, recv: 0 };
        this.caps = { families: {}, switch: false };
        this.peerCaps = null;
        this.outbound = Promise.resolve();
        this.inbound = Promise.resolve();
        this.traceLines = [];
        this.traceTimer = null;
        this.traceStart = Date.now();
        this.traceDropped = 0;
        this.pulseTicks = 0;
        this.health = new CallHealthWatch();
        this.netQuality = networkEstimate();
        this.qualityEvery = 0;
        this.qualityAt = 0;
        this.standby = null;
        this.relayLimits = null;
        this.joinedSocket = false;
        this.peerLost = false;
        this.joining = null;
        this.sdpHeld = false;
        this.iceExpiresAt = 0;
        this.renewTimer = null;
        this.ended = false;
        this.started = false;
        this.stopReconnectListener = null;
        this.pageHideListener = null;
        this.peerUserId = null;
        this.peerPresent = false;
        this.stats = { bytesSent: 0, bytesReceived: 0, rtt: null, packetLoss: 0, quality: 'unknown', candidatePair: null, restarts: 0, codecs: { videoSend: null, videoRecv: null, audioSend: null, audioRecv: null }, impl: { enc: null, dec: null }, counters: { inAudio: 0, inVideo: 0, outAudio: 0, outVideo: 0, remoteAudio: 0, remoteVideo: 0, remoteAt: 0 } };
        this.uploadJammed = false;
        this.transport = options.transport;
        this.callId = options.callId;
        this.threadId = options.threadId ?? 0;
        this.type = options.type;
        this.signalKey = options.signalKey ?? '';
        this.signaling = new P2PSignaling(options.transport, options.callId, (message) => this.onServerMessage(message));
    }
    on(event, listener) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, new Set());
        }
        this.listeners.get(event).add(listener);
        return () => this.listeners.get(event)?.delete(listener);
    }
    emit(event, ...args) {
        const set = this.listeners.get(event);
        if (!set)
            return;
        for (const listener of Array.from(set)) {
            try {
                listener(...args);
            }
            catch (e) {
                console.error(e);
            }
        }
    }
    get peerIdentity() {
        return 'user_' + String(this.peerUserId ?? 0);
    }
    get isConnected() {
        return !!this.peer && this.peer.isConnected;
    }
    leaveAfterHandoff(reason) {
        this.sfuTrace('room: leaving (' + reason + ')');
        this.flushTrace();
        try {
            this.transport.send({ op: 'leave', call_id: this.callId, session: this.signaling.session, reason });
        }
        catch (e) { }
        this.signaling.close();
    }
    async start() {
        if (this.started || this.ended)
            return false;
        this.started = true;
        this.stopReconnectListener = this.transport.onReconnect(() => {
            this.joinedSocket = false;
            this.reviewHold();
            if (this.transport.available && this.signaling.connected) {
                void this.resume(true);
            }
        });
        this.pageHideListener = () => {
            this.beaconLeave();
            this.end('page_closed');
        };
        window.addEventListener('pagehide', this.pageHideListener);
        this.cipher = await SignalCipher.create(this.signalKey);
        forgetBroken();
        this.caps = await probeCodecCaps();
        if (this.ended)
            return false;
        return this.join(false);
    }
    join(resume) {
        this.joining = this.joinNow(resume);
        return this.joining;
    }
    async joinNow(resume) {
        if (this.ended)
            return false;
        let ack;
        try {
            ack = await this.signaling.join({ epoch: this.epoch, last_id: this.lastId, resume });
        }
        catch (e) {
            if (resume)
                return false;
            this.finish('signaling_unavailable');
            return false;
        }
        if (this.ended)
            return false;
        if (!ack.ok) {
            if (resume && ack.error === 'call_ended') {
                this.finish(ack.reason ?? 'ended');
                return false;
            }
            if (resume && (ack.error === 'answered_elsewhere' || ack.error === 'no_call' || ack.error === 'not_participant')) {
                this.finish(ack.error);
                return false;
            }
            if (!resume) {
                this.finish(ack.error ?? 'join_failed');
            }
            return false;
        }
        if (ack.mode === 'sfu' && ack.sfu) {
            this.handoff(ack.sfu, 'the join says the call is on the room');
            return true;
        }
        const kept = this.peer;
        this.role = ack.role ?? 'polite';
        this.standby = ack.sfu ?? null;
        this.takeRelayLimits(ack.relay_limits);
        this.peerUserId = (ack.peer ? callUserOf(ack.peer.user_id) : null) ?? this.peerUserId;
        this.joinedSocket = true;
        this.peerLost = !!(ack.peer && ack.peer.gone);
        const renewed = this.takeIceServers(ack.ice_servers ?? [], ack.ice_expires_at, RENEW_JOIN_DELAY);
        this.trace((resume ? 'rejoin' : 'join') +
            ' role=' + this.role +
            ' gen=' + this.generation +
            ' peer=' + this.peerUserId +
            ' peer_present=' + !!(ack.peer && ack.peer.present) +
            ' replay=' + (Array.isArray(ack.replay) ? ack.replay.length : 0) +
            ' room_token=' + (this.standby ? 'held' : 'none'));
        if (typeof ack.generation === 'number' && ack.generation !== this.generation && this.peer) {
            this.generation = ack.generation;
            this.rebuildPeer();
        }
        else if (typeof ack.generation === 'number') {
            this.generation = ack.generation;
        }
        if (ack.peer && ack.peer.present) {
            this.markPeerPresent();
        }
        this.sendCaps();
        for (const envelope of ack.replay ?? []) {
            this.onSignal(envelope, true);
        }
        const wasHeld = !!this.peer && this.peer.held;
        this.reviewHold();
        if (resume && renewed && this.peer && this.peer === kept) {
            this.peer.renewRelay(this.iceServers);
        }
        if (resume && !wasHeld && this.peer && this.role === 'impolite' && !this.peer.isConnected) {
            void this.peer.restart();
        }
        this.startKeepalive();
        return true;
    }
    startKeepalive() {
        if (this.aliveTimer !== null || this.ended)
            return;
        this.aliveTimer = window.setInterval(() => {
            void this.keepalive();
        }, keepaliveMs());
        this.setupAliveTimer = window.setInterval(() => {
            if (this.ended || this.handedOff || (this.peer && this.peer.isConnected))
                return;
            if (!this.joinedSocket || !this.signaling.connected || Date.now() - this.aliveAt < SETUP_ALIVE_RECENT_MS)
                return;
            void this.keepalive();
        }, SETUP_ALIVE_MS);
    }
    stopKeepalive() {
        if (this.aliveTimer !== null) {
            window.clearInterval(this.aliveTimer);
            this.aliveTimer = null;
        }
        if (this.setupAliveTimer !== null) {
            window.clearInterval(this.setupAliveTimer);
            this.setupAliveTimer = null;
        }
    }
    async pulse() {
        const peer = this.peer;
        if (this.ended || !peer || !peer.isConnected || !this.signaling.connected)
            return;
        this.pulseTicks++;
        if (this.pulseTicks % STATE_RESEND_TICKS === 0) {
            this.sendState();
        }
        let quality;
        const now = Date.now();
        if (this.qualityEvery > 0 && now - this.qualityAt >= this.qualityEvery) {
            this.qualityAt = now;
            quality = peer.qualityReading(this.health.reading(now));
        }
        let ack;
        try {
            ack = await this.signaling.pulse(peer.pulseBody(), quality);
        }
        catch (e) {
            return;
        }
        if (this.ended || this.peer !== peer)
            return;
        if (!ack.ok) {
            if (ack.error === 'not_joined')
                void this.resume();
            return;
        }
        const every = typeof ack.qms === 'number' && ack.qms > 0 ? ack.qms : 0;
        if (every !== this.qualityEvery) {
            this.qualityEvery = every;
            this.qualityAt = now;
            if (every > 0)
                this.health.start();
            else
                this.health.stop();
        }
        this.takeRelayLimits(ack.relay_limits);
        peer.setPeerPulse(ack.peer ?? null);
        if (ack.sfu && !ignoreFallback()) {
            this.handoff(ack.sfu, 'the relay judged the direct path dead from both sides\' counters');
        }
    }
    takeRelayLimits(limits) {
        this.relayLimits = limits ?? null;
        this.peer?.setRelayLimits(this.relayLimits);
    }
    async keepalive() {
        if (this.ended || !this.signaling.connected)
            return;
        this.aliveAt = Date.now();
        let ack;
        try {
            ack = await this.signaling.alive();
        }
        catch (e) {
            return;
        }
        if (this.ended)
            return;
        if (ack.ok) {
            if (ack.mode === 'sfu' && ack.sfu && !ignoreFallback()) {
                this.handoff(ack.sfu, 'the alive says the call is on the room');
            }
            return;
        }
        if (ack.error === 'call_ended') {
            this.finish(ack.reason ?? 'ended');
        }
        else if (ack.error === 'not_joined') {
            void this.resume();
        }
    }
    async resume(check = false) {
        if (this.ended || !this.started)
            return;
        if (!this.joining)
            return;
        await Promise.race([
            this.joining.catch(() => false),
            new Promise((resolve) => window.setTimeout(resolve, REJOIN_WAIT_MS))
        ]);
        if (this.ended)
            return;
        const joined = await this.join(true);
        if (joined && check) {
            window.setTimeout(() => { void this.keepalive(); }, REJOIN_CHECK_MS);
        }
    }
    markPeerPresent() {
        if (this.peerPresent)
            return;
        this.peerPresent = true;
        if (this.peerUserId !== null) {
            this.emit('peerJoined', this.peerUserId);
        }
    }
    onServerMessage(message) {
        if (this.handedOff) {
            if (message.op === 'ended') {
                this.signaling.close();
                this.emit('ended', message.reason ?? 'ended');
            }
            return;
        }
        if (this.ended)
            return;
        switch (message.op) {
            case 'ready':
                this.onReady(message);
                break;
            case 'signal':
                if (this.peerLost) {
                    this.peerLost = false;
                    this.reviewHold();
                }
                if (!this.peer && this.joinedSocket && Number(message.generation) === this.generation) {
                    this.trace('the other side is heard with no ready from the relay, making the peer');
                    this.onReady(message);
                }
                if (message.id && message.body) {
                    this.onSignal({
                        id: message.id,
                        from: callUserOf(message.from) ?? 0,
                        from_epoch: Number(message.from_epoch ?? 0),
                        generation: Number(message.generation),
                        body: message.body
                    });
                }
                break;
            case 'peer_lost':
                if (!this.peer || !this.peer.isConnected) {
                    this.quality = 'lost';
                }
                this.peerLost = true;
                this.reviewHold();
                this.publishParticipant();
                if (message.peer) {
                    this.emit('peerLost', callUserOf(message.peer.user_id) ?? 0);
                }
                break;
            case 'peer_back': {
                const wasHeld = !!this.peer && this.peer.held;
                this.peerLost = false;
                this.reviewHold();
                if (this.peer && this.peer.isConnected && this.quality === 'lost') {
                    const measured = this.peer.stats.quality;
                    this.quality = measured === 'unknown' || measured === 'lost' ? 'excellent' : measured;
                    this.publishParticipant();
                }
                if (!wasHeld && this.peer && this.role === 'impolite' && !this.peer.isConnected) {
                    void this.peer.restart();
                }
                break;
            }
            case 'fallback':
                if (message.sfu && !ignoreFallback()) {
                    this.handoff(message.sfu, 'fallback from the relay');
                }
                else if (message.sfu) {
                    this.trace('fallback from the relay ignored by switch');
                }
                break;
            case 'ended':
                this.finish(message.reason ?? 'ended');
                break;
        }
    }
    onReady(message) {
        const generation = Number(message.generation ?? 0);
        if (message.peer) {
            this.peerUserId = callUserOf(message.peer.user_id);
        }
        this.markPeerPresent();
        this.peerLost = false;
        if (this.peer && generation <= this.generation) {
            this.reviewHold();
            return;
        }
        this.generation = generation;
        this.rebuildPeer();
    }
    rebuildPeer() {
        if (this.peer) {
            this.peer.close();
            this.peer = null;
        }
        this.remoteState = { ...VISIBLE_DEFAULT };
        this.remoteStateKnown = false;
        const peer = new P2PPeer({
            polite: this.role === 'polite',
            iceServers: this.iceServers,
            iceTransportPolicy: iceTransportPolicy(),
            send: (body) => this.sendSignal(peer, body),
            onTrack: () => this.publishParticipant(),
            onConnection: (state) => this.onPeerConnection(peer, state),
            onStats: (stats) => this.onPeerStats(peer, stats),
            onUploadJam: (jammed) => { if (this.peer === peer)
                this.sayUploadJam(jammed); },
            onFailed: (reason) => this.onPeerFailed(peer, reason),
            refreshIceServers: () => this.refreshIceServers(),
            signalRoundTrip: () => this.signaling.roundTrip(),
            onPlaybackBlocked: (element) => this.onPlaybackBlocked(element),
            onViewChange: () => this.scheduleView(),
            onCodecBroken: (family, direction) => { void this.onCodecBroken(family, direction); },
            onPeerSilent: (source) => this.onPeerSilent(source),
            onTrace: (line) => this.trace(line),
            caps: this.caps
        });
        this.peer = peer;
        peer.setRelayLimits(this.relayLimits);
        this.sayUploadJam(false);
        this.sentView = null;
        this.pulseTicks = 0;
        if (this.peerCaps) {
            peer.setPeerCaps(this.peerCaps);
        }
        peer.setScreenDegradation(this.screenDegradation);
        for (const [source, track] of this.localTracks.entries()) {
            void peer.setLocalTrack(source, track);
        }
        if (this.remoteWanted) {
            peer.setWanted(this.remoteWanted);
        }
        this.sendState();
        this.sendCaps();
        const pending = this.pendingSignals;
        this.pendingSignals = [];
        for (const envelope of pending) {
            this.handleSignal(envelope, true);
        }
        if (forcedFailure()) {
            window.setTimeout(() => this.onPeerFailed(peer, 'forced'), 500);
        }
        this.reviewHold();
        this.publishParticipant();
    }
    async onCodecBroken(family, direction) {
        if (this.ended || !markBroken(family, direction))
            return;
        this.trace('wrote off ' + family.replace('video/', '') + ':' + direction + ' on this device');
        const caps = await probeCodecCaps();
        if (this.ended)
            return;
        this.caps = caps;
        this.sendCaps();
        this.peer?.setOwnCaps(caps);
    }
    trace(line) {
        if (this.ended && !this.handedOff)
            return;
        this.queueTrace(line);
    }
    sfuTrace(line) {
        if (!this.handedOff || this.signaling.isClosed)
            return;
        this.queueTrace(line);
    }
    queueTrace(line) {
        const stamped = '+' + ((Date.now() - this.traceStart) / 1000).toFixed(3) + ' ' + line;
        if (this.traceLines.length < TRACE_MAX_LINES) {
            this.traceLines.push(stamped);
        }
        else {
            this.traceDropped++;
        }
        if (this.traceTimer !== null)
            return;
        this.traceTimer = window.setTimeout(() => {
            this.traceTimer = null;
            this.flushTrace();
        }, TRACE_FLUSH_MS);
    }
    flushTrace() {
        if (this.traceDropped > 0) {
            this.traceLines.push('+' + ((Date.now() - this.traceStart) / 1000).toFixed(3) + ' trace: ' + this.traceDropped + ' lines were dropped here, the queue was full');
            this.traceDropped = 0;
        }
        if (this.traceLines.length === 0)
            return;
        const lines = this.traceLines;
        this.traceLines = [];
        this.signaling.trace(lines).then((ack) => {
            if (!ack.ok)
                this.requeueTrace(lines);
        }).catch(() => this.requeueTrace(lines));
    }
    requeueTrace(lines) {
        if (this.signaling.isClosed)
            return;
        const merged = lines.concat(this.traceLines);
        const overflow = Math.max(0, merged.length - TRACE_MAX_LINES);
        this.traceDropped += overflow;
        this.traceLines = merged.slice(overflow);
    }
    sendCaps() {
        if (this.ended)
            return;
        const generation = this.generation;
        const cipher = this.cipher;
        const { h264Baseline: _own, ...caps } = this.caps;
        const body = { kind: 'caps', caps };
        this.outbound = this.outbound.then(async () => {
            const wire = cipher ? await cipher.seal(body) : body;
            if (this.ended)
                return;
            this.signaling.signal(generation, wire).catch(() => undefined);
        }).catch(() => undefined);
    }
    sendSignal(peer, body) {
        if (this.ended || this.peer !== peer)
            return;
        const generation = this.generation;
        const cipher = this.cipher;
        const hold = body.kind === 'sdp' && !this.sdpHeld ? sdpHold() : 0;
        if (hold > 0) {
            this.sdpHeld = true;
            this.trace('test switch: this side\'s socket stalls for ' + hold + 'ms from its first sdp');
            this.signaling.stallForTest(hold);
        }
        this.outbound = this.outbound.then(async () => {
            const wire = cipher ? await cipher.seal(body) : body;
            if (this.ended || this.peer !== peer)
                return;
            this.signaling.signal(generation, wire).then((ack) => {
                this.trace((body.kind ?? 'signal') + ' sent gen=' + generation +
                    (ack.ok ? (ack.queued ? ' -> queued' : ' -> delivered') : ' -> refused ' + (ack.error ?? '?')));
                if (!ack.ok && ack.error === 'stale_generation' && typeof ack.generation === 'number' && ack.generation > this.generation && this.peer === peer) {
                    this.generation = ack.generation;
                    this.rebuildPeer();
                }
            }).catch((e) => {
                this.trace((body.kind ?? 'signal') + ' sent gen=' + generation + ' -> failed ' + (e && e.message ? e.message : 'error'));
            });
        }).catch(() => undefined);
    }
    onSignal(envelope, late = false) {
        if (this.ended || !envelope.body)
            return;
        const body = envelope.body;
        this.inbound = this.inbound.then(async () => {
            if (this.ended)
                return;
            if (isSealedSignal(body)) {
                const opened = this.cipher ? await this.cipher.open(body) : null;
                if (!opened) {
                    console.warn('p2p signal could not be opened');
                    return;
                }
                this.handleSignal({ ...envelope, body: opened }, false, late);
                return;
            }
            this.handleSignal(envelope, false, late);
        }).catch(() => undefined);
    }
    handleSignal(envelope, replayed = false, late = false) {
        if (this.ended || !envelope.body || isSealedSignal(envelope.body))
            return;
        if (!replayed) {
            if (this.heardIds.has(envelope.id))
                return;
            this.heardIds.add(envelope.id);
            if (!this.lastId || compareStreamIds(envelope.id, this.lastId) > 0) {
                this.lastId = envelope.id;
            }
        }
        if (envelope.generation < this.generation) {
            return;
        }
        if (envelope.body.kind === 'data') {
            if (!replayed && !late && this.peer && envelope.generation === this.generation) {
                this.peer.heardFromPeer();
                this.takeData(envelope.body.payload);
            }
            return;
        }
        if (!this.peer || envelope.generation > this.generation) {
            this.pendingSignals.push(envelope);
            return;
        }
        this.peer.heardFromPeer();
        if (envelope.body.kind === 'state') {
            this.remoteState = { ...VISIBLE_DEFAULT, ...envelope.body.state };
            this.remoteStateKnown = true;
            this.updateExpectInbound();
            this.publishParticipant();
            this.scheduleView();
            return;
        }
        if (envelope.body.kind === 'view') {
            this.remoteWanted = { ...envelope.body.view };
            this.peer.setWanted(this.remoteWanted);
            return;
        }
        if (envelope.body.kind === 'caps') {
            this.peerCaps = envelope.body.caps;
            this.trace('peer caps: ' + Object.keys(this.peerCaps.families)
                .filter((family) => {
                const score = this.peerCaps.families[family];
                return !!score && (score.enc.ok || score.dec.ok);
            })
                .map((family) => {
                const score = this.peerCaps.families[family];
                const flags = (half) => !half.ok ? '-' : (half.hw ? 'h' : '') + (half.smooth ? 's' : '') + (half.fast ? 'f' : '');
                return family.replace('video/', '') + ' e:' + flags(score.enc) + ' d:' + flags(score.dec);
            })
                .join(' '));
            this.peer.setPeerCaps(this.peerCaps);
            return;
        }
        if (envelope.body.kind === 'reacquire') {
            this.trace('the other side says this side\'s ' + envelope.body.source + ' sends nothing, opening it again');
            this.emit('reacquire', envelope.body.source);
            return;
        }
        void this.peer.handleSignal(envelope.body);
    }
    updateExpectInbound() {
        if (!this.peer)
            return;
        const video = new Set();
        const expected = Object.keys(this.remoteState).some((source) => {
            if (!this.remoteState[source])
                return false;
            if (source !== 'camera' && source !== 'screen_share')
                return true;
            const wanted = this.sentView ? this.sentView[source] : undefined;
            if (wanted === undefined || wanted > 0) {
                video.add(source);
                return true;
            }
            return false;
        });
        this.peer.setExpectInbound(expected);
        this.peer.setExpectedVideo(video);
        this.peer.setShownVideo(new Set(VIDEO_SOURCES.filter((source) => {
            const wanted = this.sentView ? this.sentView[source] : undefined;
            return this.remoteState[source] && (wanted === undefined || wanted > 0);
        })));
        this.peer.setExpectedAudio(new Set(['microphone', 'screen_share_audio'].filter((source) => this.remoteState[source])));
    }
    currentView() {
        if (!this.peer || !this.remoteStateKnown)
            return null;
        const view = {};
        for (const source of VIDEO_SOURCES) {
            if (!this.remoteState[source])
                continue;
            const track = this.peer.remoteTrack(source);
            view[source] = Math.max(track ? track.wantedHeight() : 0, this.pictureFloor?.[source] ?? 0);
        }
        return view;
    }
    scheduleView() {
        if (this.ended)
            return;
        const now = Date.now();
        if (this.viewTimer === null) {
            this.viewPendingSince = now;
        }
        else {
            if (now - this.viewPendingSince >= VIEW_SETTLE_MAX)
                return;
            window.clearTimeout(this.viewTimer);
        }
        this.viewTimer = window.setTimeout(() => {
            this.viewTimer = null;
            this.sendView();
        }, VIEW_SETTLE_MS);
    }
    sendView() {
        if (this.ended || !this.peer || !this.peer.isConnected)
            return;
        const view = this.currentView();
        if (!view)
            return;
        const same = this.sentView !== null && VIDEO_SOURCES.every((source) => this.sentView[source] === view[source]);
        if (same)
            return;
        this.sentView = view;
        this.updateExpectInbound();
        this.trace('view sent ' + VIDEO_SOURCES.map((source) => source + '=' + view[source]).join(' '));
        this.sendSignal(this.peer, { kind: 'view', view });
    }
    onPeerConnection(peer, state) {
        if (this.peer !== peer || this.ended)
            return;
        this.trace('connection ' + state);
        if (state === 'connected') {
            this.quality = peer.stats.quality === 'unknown' || peer.stats.quality === 'lost' ? 'excellent' : peer.stats.quality;
            this.sentView = null;
            this.scheduleView();
        }
        else if (state === 'reconnecting') {
            this.quality = 'lost';
        }
        this.publishParticipant();
        this.emit('connection', state);
    }
    sayUploadJam(jammed) {
        if (this.uploadJammed === jammed || this.ended)
            return;
        this.uploadJammed = jammed;
        this.emit('uploadJam', jammed);
    }
    onPeerStats(peer, stats) {
        if (this.peer !== peer)
            return;
        this.stats = stats;
        this.reviewHold();
        void this.pulse();
        if (peer.isConnected && stats.quality !== this.quality && stats.quality !== 'unknown') {
            this.quality = stats.quality;
            this.publishParticipant();
        }
        this.sendReport(peer, stats);
        this.emit('stats', stats);
    }
    sendReport(peer, stats, force = false) {
        if (this.ended && !force)
            return;
        const pair = stats.candidatePair;
        if (!pair)
            return;
        const codecs = this.knownCodecs;
        for (const key of Object.keys(codecs)) {
            if (stats.codecs[key])
                codecs[key] = stats.codecs[key];
        }
        this.bytesSeen.sent = Math.max(this.bytesSeen.sent, stats.bytesSent);
        this.bytesSeen.recv = Math.max(this.bytesSeen.recv, stats.bytesReceived);
        const red = peer.redState();
        const app = appLabel();
        const device = deviceKind();
        const network = networkType();
        const hwEnc = hardwareFamilies(this.caps, 'enc');
        const hwDec = hardwareFamilies(this.caps, 'dec');
        const report = {
            browser: browserLabel(),
            platform: platformLabel(),
            client: 'web',
            ...(app ? { app } : {}),
            lib: 'realtime-client ' + VERSION,
            ...(device ? { device } : {}),
            ...(network ? { network } : {}),
            ...(this.netQuality ? { netQuality: this.netQuality } : {}),
            ...(hwEnc ? { hwEnc } : {}),
            ...(hwDec ? { hwDec } : {}),
            path: (pair.local === 'relay' || pair.remote === 'relay') ? 'relay' : 'direct',
            candidate: { local: pair.local ?? '', remote: pair.remote ?? '', protocol: pair.protocol ?? '' },
            restarts: stats.restarts,
            video: { send: codecs.videoSend ?? '', recv: codecs.videoRecv ?? '' },
            audio: { send: codecs.audioSend ?? '', recv: codecs.audioRecv ?? '', ...(red ? { red } : {}) },
            impl: { enc: stats.impl.enc ?? '', dec: stats.impl.dec ?? '' },
            bytes: { sent: Math.round(this.bytesSeen.sent), recv: Math.round(this.bytesSeen.recv) }
        };
        const signature = JSON.stringify({ ...report, bytes: null });
        const now = Date.now();
        if (!force && signature === this.sentReport && now - this.sentReportAt < REPORT_BYTES_MS)
            return;
        this.sentReport = signature;
        this.sentReportAt = now;
        this.signaling.report(report).catch(() => undefined);
    }
    onPeerFailed(peer, reason) {
        if (this.peer !== peer || this.ended)
            return;
        this.trace('direct path given up: ' + reason);
        const standby = this.standby && roomTokenUsable(this.standby.token) ? this.standby : null;
        if (this.standby && !standby) {
            this.trace('the room token held from the join has run out, waiting for a fresh one');
        }
        const pending = this.signaling.failed(reason);
        if (standby && !ignoreFallback()) {
            pending.then((ack) => {
                this.sfuTrace('failed acked: ' + (ack.ok ? 'mode=' + (ack.mode ?? '?') : 'refused'));
            }).catch((e) => {
                this.sfuTrace('failed not acked: ' + (e && e.message ? e.message : 'error'));
            });
            this.handoff(standby, reason + ', with the room token held from the join');
            return;
        }
        pending.then((ack) => {
            if (this.ended)
                return;
            if (ack.ok && ack.sfu && !ignoreFallback()) {
                this.handoff(ack.sfu, reason + ', with the room token from the answer');
            }
            else {
                this.trace('failed acked without a room' + (ignoreFallback() ? ' (the fallback is ignored by switch)' : '') + ', ending');
                this.finish('connection_failed');
            }
        }).catch((e) => {
            if (this.ended)
                return;
            this.trace('failed not acked (' + (e && e.message ? e.message : 'error') + '), ending');
            this.finish('connection_failed');
        });
    }
    onPeerSilent(source) {
        if (this.ended || !this.peer)
            return;
        this.trace('telling the other side its ' + source + ' sends nothing');
        this.sendSignal(this.peer, { kind: 'reacquire', source });
        this.emit('peerSilent', source);
    }
    async fetchIceServers() {
        try {
            const ack = await this.signaling.iceServers();
            if (ack.ok && ack.sfu) {
                this.standby = ack.sfu;
            }
            if (ack.ok && ack.ice_servers && ack.ice_servers.length > 0) {
                return { servers: ack.ice_servers, expiresAt: ack.ice_expires_at };
            }
        }
        catch (e) { }
        return null;
    }
    takeIceServers(servers, expiresAt, soonest) {
        this.iceServers = servers;
        return this.setIceExpiry(expiresAt, soonest);
    }
    refreshIceServers() {
        return new Promise((resolve) => {
            let settled = false;
            const budget = window.setTimeout(() => {
                settled = true;
                resolve([]);
            }, ICE_SERVERS_BUDGET);
            void this.fetchIceServers().then((fresh) => {
                if (settled)
                    return;
                settled = true;
                window.clearTimeout(budget);
                if (!fresh || this.ended) {
                    resolve([]);
                    return;
                }
                this.takeIceServers(fresh.servers, fresh.expiresAt, RENEW_MIN_DELAY);
                resolve(fresh.servers);
            });
        });
    }
    reviewHold() {
        const peer = this.peer;
        if (!peer || this.ended)
            return;
        if (!this.signaling.connected) {
            this.joinedSocket = false;
        }
        const stalled = this.joinedSocket ? this.signaling.stalledFor() : 0;
        if (!this.joinedSocket) {
            peer.setSignalingHeld(true, 'this side\'s realtime connection is down');
        }
        else if (stalled > 0) {
            peer.setSignalingHeld(true, 'this side\'s realtime connection has answered nothing for ' + (stalled / 1000).toFixed(1) + 's');
        }
        else if (this.peerLost) {
            peer.setSignalingHeld(true, 'the relay says the other side\'s connection is down');
        }
        else {
            peer.setSignalingHeld(false, 'both sides can be reached');
        }
    }
    setIceExpiry(expiresAt, soonest) {
        if (!expiresAt || !Number.isFinite(expiresAt))
            return false;
        const moved = expiresAt * 1000 !== this.iceExpiresAt;
        this.iceExpiresAt = expiresAt * 1000;
        this.scheduleRenewal(soonest);
        return moved;
    }
    scheduleRenewal(soonest) {
        if (this.renewTimer !== null) {
            window.clearTimeout(this.renewTimer);
            this.renewTimer = null;
        }
        if (this.ended || this.iceExpiresAt === 0)
            return;
        const left = this.iceExpiresAt - Date.now();
        const margin = Math.min(RENEW_MARGIN, Math.max(5000, left / 4));
        this.renewTimer = window.setTimeout(() => {
            this.renewTimer = null;
            void this.renewRelay();
        }, Math.min(TIMER_MAX, Math.max(soonest, left - margin)));
    }
    async renewRelay() {
        if (this.ended || !this.peer)
            return;
        const fresh = await this.fetchIceServers();
        if (this.ended || !this.peer)
            return;
        if (!fresh) {
            this.trace('the relay credentials could not be renewed, asking again in a minute');
            this.renewTimer = window.setTimeout(() => {
                this.renewTimer = null;
                void this.renewRelay();
            }, RENEW_MIN_DELAY);
            return;
        }
        this.takeIceServers(fresh.servers, fresh.expiresAt, RENEW_MIN_DELAY);
        this.peer.renewRelay(fresh.servers);
    }
    onPlaybackBlocked(element) {
        this.blockedElements.add(element);
        this.emit('playbackBlocked');
    }
    holdPictures(floor) {
        this.pictureFloor = floor ? { ...floor } : null;
        this.trace(floor ? 'pictures held at ' + VIDEO_SOURCES.map((source) => source + '=' + (floor[source] ?? 0)).join(' ') : 'pictures let go');
        this.scheduleView();
    }
    async resumePlayback() {
        const elements = Array.from(this.blockedElements);
        this.blockedElements.clear();
        for (const element of elements) {
            try {
                await element.play();
            }
            catch (e) { }
        }
    }
    setLocalTrack(source, track) {
        if (this.ended)
            return;
        if (track) {
            this.localTracks.set(source, track);
        }
        else {
            this.localTracks.delete(source);
        }
        if (this.peer) {
            void this.peer.setLocalTrack(source, track);
        }
        this.sendState();
    }
    setScreenDegradation(preference) {
        if (this.ended)
            return;
        this.screenDegradation = preference;
        this.peer?.setScreenDegradation(preference);
    }
    sendData(payload) {
        if (this.ended || !this.peer || !this.signaling.connected)
            return false;
        if (payload.byteLength === 0 || payload.byteLength > DATA_MAX_BYTES)
            return false;
        const now = Date.now();
        this.dataSentAt = this.dataSentAt.filter((at) => now - at < DATA_WINDOW_MS);
        if (this.dataSentAt.length >= DATA_BURST)
            return false;
        this.dataSentAt.push(now);
        const body = { kind: 'data', payload: toBase64(payload) };
        const generation = this.generation;
        const cipher = this.cipher;
        this.outbound = this.outbound.then(async () => {
            const wire = cipher ? await cipher.seal(body) : body;
            if (this.ended)
                return;
            this.signaling.signalNow(generation, wire).catch(() => undefined);
        }).catch(() => undefined);
        return true;
    }
    takeData(payload) {
        if (typeof payload !== 'string' || payload.length === 0 || payload.length > DATA_MAX_BASE64)
            return;
        let bytes;
        try {
            bytes = fromBase64(payload);
        }
        catch {
            return;
        }
        if (bytes.byteLength > DATA_MAX_BYTES)
            return;
        this.emit('data', bytes);
    }
    localState() {
        const has = (source) => {
            const track = this.localTracks.get(source);
            return !!track && track.readyState === 'live';
        };
        return {
            camera: has('camera'),
            microphone: has('microphone'),
            screen_share: has('screen_share'),
            screen_share_audio: has('screen_share_audio')
        };
    }
    sendState() {
        if (this.stateTimer !== null) {
            window.clearTimeout(this.stateTimer);
        }
        this.stateTimer = window.setTimeout(() => {
            this.stateTimer = null;
            if (this.ended || !this.peer)
                return;
            this.sendSignal(this.peer, { kind: 'state', state: this.localState() });
        }, 50);
    }
    participant() {
        if (this.peerUserId === null)
            return null;
        const track = (source) => {
            if (!this.peer || !this.remoteStateKnown)
                return null;
            if (!this.remoteState[source])
                return null;
            return this.peer.remoteTrack(source);
        };
        return {
            identity: this.peerIdentity,
            user_id: this.peerUserId,
            video: track('camera'),
            audio: track('microphone'),
            screen: track('screen_share'),
            screenAudio: track('screen_share_audio'),
            quality: this.quality,
            mediaState: { ...this.remoteState },
            mediaStateKnown: this.remoteStateKnown
        };
    }
    publishParticipant() {
        const view = this.participant();
        if (view) {
            this.emit('participant', view);
        }
    }
    handoff(sfu, why = 'told by the relay') {
        if (this.ended)
            return;
        this.trace('handing off to the room: ' + why);
        this.flushTrace();
        this.handedOff = true;
        this.teardown(true);
        this.emit('fallback', sfu);
    }
    finish(reason) {
        if (this.ended)
            return;
        this.trace('ended: ' + reason);
        this.flushTrace();
        this.teardown();
        this.emit('ended', reason);
    }
    teardown(keepListening = false) {
        this.ended = true;
        this.health.stop();
        if (this.stopReconnectListener) {
            this.stopReconnectListener();
            this.stopReconnectListener = null;
        }
        if (this.pageHideListener) {
            window.removeEventListener('pagehide', this.pageHideListener);
            this.pageHideListener = null;
        }
        if (this.stateTimer !== null) {
            window.clearTimeout(this.stateTimer);
            this.stateTimer = null;
        }
        if (this.viewTimer !== null) {
            window.clearTimeout(this.viewTimer);
            this.viewTimer = null;
        }
        if (this.renewTimer !== null) {
            window.clearTimeout(this.renewTimer);
            this.renewTimer = null;
        }
        this.stopKeepalive();
        if (this.peer) {
            this.peer.close();
            this.peer = null;
        }
        if (!keepListening) {
            this.signaling.close();
        }
    }
    beaconLeave() {
        if (this.ended || !this.transport.beacon)
            return;
        try {
            this.transport.beacon(this.callId, this.signaling.session);
        }
        catch (e) { }
    }
    end(reason) {
        if (this.ended)
            return;
        if (this.peer) {
            this.sendReport(this.peer, this.peer.stats, true);
        }
        this.trace('ended: ' + reason);
        this.flushTrace();
        this.signaling.leave(reason).catch(() => undefined);
        this.teardown();
    }
}
