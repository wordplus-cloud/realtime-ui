import { aheadOf, CLOCK, goesOnTo, leaderOf, newClock, rangeAt, startPoint, step } from "./clock.js";
import { cover, STILL, uncover } from "./still.js";
import { ChunkTrack, FIRST_CUT_MS, keyPart, mediaSourceCtor, pictureType, plays, SOUND_WEBM, soundType } from "./track.js";
import { DeviceWatch } from "./weak.js";
import { CHUNK_EPOCH_MS, parseMaster, parseMedia } from "./m3u8.js";
import { behindKept, keepBehind } from "./behind.js";
import { ABR, abrStep, carriesUp, fitOf, lowestRate, needOf, newAbr } from "./abr.js";
import { shareOut } from "../share.js";
import { PLAYED_TRACKS_MAX } from "../protocol.js";
export function canRenewLink(status, origin) {
    return status === 401 || (status === 403 && origin === 'overflow');
}
export const notCut = (p) => p.lacks ?? p.uncut ?? [];
export function stageReady(list) {
    return list.some((p) => (p.role === 'host' || p.role === 'guest')
        && !!(p.camera || p.mic || p.camera_muted || p.mic_muted || p.screen || p.screen_audio));
}
export const CHUNKS = {
    indexEveryMs: 1000,
    nobodyMs: 2000,
    indexQuietMs: 5000,
    tracksQuietMs: 1000,
    tickMs: 250,
    renewBeforeMs: 90000,
    giveUpMs: 15000,
    stuckMs: 20000,
    openMs: 6000,
    openLookMs: 1000,
    indexTimeoutMs: 4000,
    moveAfterMs: 3000,
    leftForMs: 30000,
    player: 2,
    delay: 1.2,
    delayFixed: 2.4,
    reserveKept: 3,
    edgeWindowMs: 10000,
    edgeAheadMost: 2.5,
    tooSlowRetryMs: 300000,
    leadOnlyRetryMs: 300000,
    probeFirstMs: 8000,
    probeEveryMs: 15000,
    probeMaxMs: 60000,
    returnHoldMs: 30000,
    probeTimeoutMs: 10000,
    probeGiveUpMs: 500,
    joinWaitMs: 8000,
    outLookMs: 1000,
    comingAfterMs: 2000,
    stallCheckMs: 2500,
    keptCheckMs: 800,
    reserveStep: 1.5,
    reserveMost: 6,
    reserveLow: 0.25,
    reserveAgainMs: 3000,
    reserveEaseMs: 180000,
    reserveEaseMostMs: 30 * 60000,
    waitsAfterMs: 5000,
    keptOutMs: 2000,
    triesAgainMs: 10000,
    triesMostMs: 120000,
    triedForMs: 6000,
    hiddenKeepsMs: 60000,
    comingMs: 4000,
    startHeight: 720,
    startMostHeight: 1100,
    lostAfterMs: 5000,
    poorAfterStallMs: 10000,
    maxDensity: 1.5,
    maxScreenDensity: 2,
    screenFit: 0.98,
    smallerWaitsMs: 4000,
    screenStartMs: 1500,
    microphoneStartMs: 5000,
    firstIn: 0.01,
    switchIn: 0.02,
    unsentMs: 3000,
    screenOutsMost: 2,
    screenOutsMs: 30000,
    screenLagMost: 1,
};
const INGEST_IDENTITY = 'ingest';
const isScreen = (source) => source === 'screen' || source === 'screen_audio';
const INDEX_HEADER = 'Live-Index';
const SPEAKING_HEADER = 'Live-Speaking';
export function qualityOf(r, lost, tooSlow) {
    if (lost)
        return 'lost';
    if (r.stalls > 0 || tooSlow)
        return 'poor';
    if (r.speedKbps !== undefined && r.kbps > 0 && r.speedKbps < r.kbps * 1.5)
        return 'poor';
    if (r.behindMs !== null && r.behindMs > 3000)
        return 'good';
    return 'excellent';
}
export class ChunkSession {
    static supported() {
        return ChunkSession.unsupported() === null;
    }
    static unsupported() {
        if (!mediaSourceCtor())
            return 'no MediaSource';
        if (!soundType())
            return 'no Opus';
        if (!plays(pictureType('avc1.42e01f')))
            return 'no H.264';
        return null;
    }
    constructor(opts) {
        this.opts = opts;
        this.tracks = new Map();
        this.people = [];
        this.clock = newClock();
        this.edge = null;
        this.edgeSeen = [];
        this.stopped = false;
        this.failure = null;
        this.waiting = true;
        this.audioBlocked = false;
        this.refused = new Set();
        this.unlocking = new WeakMap();
        this.refusedPictures = new Set();
        this.toLive = false;
        this.joining = new Map();
        this.switchedInPlace = new WeakMap();
        this.joinSince = new Map();
        this.outSince = new Map();
        this.inSince = new Map();
        this.joinFrom = new Map();
        this.lateOnce = new Set();
        this.slowGone = new Set();
        this.backSince = null;
        this.hiddenSize = new Map();
        this.interrupted = false;
        this.shared = null;
        this.suspended = new Set();
        this.renewing = null;
        this.timers = [];
        this.indexFailingSince = null;
        this.indexing = false;
        this.lastGood = Date.now();
        this.indexVersion = null;
        this.saidVersion = null;
        this.versionSaidAt = 0;
        this.indexAskedAt = 0;
        this.indexReadAt = 0;
        this.lastMedia = Date.now();
        this.others = [];
        this.left = new Map();
        this.lastStatus = '';
        this.abr = new Map();
        this.device = new Map();
        this.unseen = new WeakSet();
        this.watched = new WeakSet();
        this.sight = null;
        this.seeks = new WeakMap();
        this.stood = new WeakMap();
        this.tooSlowUntil = null;
        this.leadOnly = null;
        this.lead = null;
        this.leadIsScreen = false;
        this.pictures = [];
        this.firstFrames = new Map();
        this.firstTimer = null;
        this.nearSince = null;
        this.screenHeldSince = null;
        this.hasPlayed = false;
        this.fromRoom = null;
        this.prepared = null;
        this.screenLag = 0;
        this.screenOuts = [];
        this.screenStopped = null;
        this.smallestRates = new Map();
        this.probeAt = null;
        this.probeFails = 0;
        this.probing = false;
        this.returnedAt = null;
        this.stallCheckedAt = 0;
        this.keptStall = false;
        this.reserve = 0;
        this.reserveBefore = 0;
        this.reserveAt = 0;
        this.reserveEase = CHUNKS.reserveEaseMs;
        this.easedAt = null;
        this.chosenBehind = null;
        this.movingSince = null;
        this.tried = new Map();
        this.hiddenAt = null;
        this.picturesSince = 0;
        this.lastStallAt = 0;
        this.shownStallAt = 0;
        this.reconnectStall = false;
        this.nobodySince = null;
        this.stuckSince = null;
        this.unopenedSince = null;
        this.unopenedSeen = 0;
        this.ticking = false;
        this.indexAsked = 0;
        this.indexRefused = {};
        this.rttMs = null;
        this.lastRttMs = null;
        this.reported = {
            at: Date.now(), stalls: 0, stalledMs: 0, bytes: new Map(), dropped: new Map(),
        };
        this.onGesture = (event) => {
            if (event.isTrusted)
                this.startPictures();
        };
        this.onVisibility = () => {
            this.hiddenAt = this.hidden() ? this.hiddenAt ?? Date.now() : null;
            if (!this.hidden()) {
                const together = this.interrupted && this.clock.phase === 'starting';
                this.interrupted = false;
                for (const track of this.tracks.values())
                    this.backInSight(track, together);
                if (this.clock.phase === 'starting') {
                    this.clock = { ...this.clock, startingSince: null, startingUntil: null, startingGrewAt: null, held: 0 };
                }
            }
            this.tick();
        };
        this.link = opts.link;
        this.base = opts.link.url;
    }
    async prepare(base, person, element, signal) {
        this.base = base;
        this.prepared = { at: Date.now(), person };
        const camera = person.camera && !person.camera_muted ? this.track('video', person.camera, 'camera') : null;
        const sound = person.mic && !person.mic_muted ? this.track('audio', person.mic, 'microphone') : null;
        await Promise.all([camera?.prepare(element, signal), sound?.prepare(element, signal)]);
    }
    start(fromRoomMs) {
        this.chosenBehind = this.opts.behind?.() ?? null;
        if (fromRoomMs !== undefined)
            this.fromRoom = { at: Date.now(), held: fromRoomMs / 1000 };
        this.reserve = this.reserveToStart();
        if (this.reserve > 0)
            this.reserveAt = Date.now();
        if (this.prepared) {
            if (Date.now() - this.prepared.at < FIRST_CUT_MS)
                this.setPeople([this.prepared.person], false);
            else
                this.tracks.clear();
            this.prepared = null;
        }
        this.readIndex();
        this.timers.push(setInterval(() => this.pollIndex(), CHUNKS.indexEveryMs));
        this.timers.push(setInterval(() => this.tick(), CHUNKS.tickMs));
        this.scheduleRenewal();
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', this.onVisibility);
            document.addEventListener('click', this.onGesture, true);
            document.addEventListener('keydown', this.onGesture, true);
        }
    }
    stop() {
        this.stopped = true;
        for (const t of this.timers)
            clearInterval(t);
        this.timers = [];
        if (this.firstTimer !== null)
            clearTimeout(this.firstTimer);
        this.firstTimer = null;
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this.onVisibility);
            document.removeEventListener('click', this.onGesture, true);
            document.removeEventListener('keydown', this.onGesture, true);
        }
        this.sight?.disconnect();
        for (const track of this.tracks.values())
            track.stop();
        this.tracks.clear();
    }
    retryPicture() {
        if (this.tooSlowUntil === null)
            return;
        this.tooSlowUntil = null;
        this.probeAt = null;
        this.picturesSince = Date.now();
        this.backSince = Date.now();
        if (this.pictures.length > 1)
            this.leadOnly = Date.now();
        this.log('chunks: the picture tried again, asked');
        this.readIndex();
    }
    backToLive() {
        this.keepsReserve(0);
        this.toLive = true;
        this.tick();
    }
    startPictures() {
        if (!this.refusedPictures.size || this.stopped)
            return;
        for (const track of this.tracks.values()) {
            const el = track.element;
            if (!el || track.kind !== 'video' || !this.refusedPictures.delete(track.sid))
                continue;
            el.play().then(() => {
                if (track.element === el && (this.clock.phase !== 'playing' || this.joining.has(track.sid)))
                    el.pause();
            }).catch((e) => {
                if (e?.name === 'NotAllowedError' && track.element === el && !this.stopped)
                    this.refusedPictures.add(track.sid);
            });
        }
    }
    startAudio() {
        this.interrupted = false;
        this.audioBlocked = false;
        this.startPictures();
        const at = this.playhead();
        for (const track of this.tracks.values()) {
            const el = track.element;
            if (!el || track.kind !== 'audio' || this.joining.has(track.sid))
                continue;
            if (this.refused.delete(track.sid) && at !== null) {
                const to = at - this.lagOf(track.source);
                el.currentTime = to;
                this.unlocking.set(el, to);
                this.clock.jumps = { ...this.clock.jumps, [track.sid]: { at: Date.now(), ahead: 0 } };
            }
            el.play().then(() => {
                if (track.element === el && this.clock.phase !== 'playing')
                    el.pause();
            }).catch(() => { });
        }
        this.refused.clear();
        this.report();
        this.soon();
    }
    currentLink() {
        return { url: this.base, expires: this.link.expires, ...(this.link.origin ? { origin: this.link.origin } : {}) };
    }
    missingTracks() {
        return [...this.tracks.values()].filter(t => t.partsMissing).map(t => t.track);
    }
    log(line) {
        this.opts.log?.(line);
    }
    fail(reason) {
        if (this.failure || this.stopped)
            return;
        this.failure = reason;
        if (/^(stuck|not opened) /.test(reason)) {
            const page = 'chunks: the page ' + (this.hidden() ? 'out of sight' : 'in sight') + ', ';
            for (const track of [...this.tracks.values()].slice(0, 4))
                this.log(page + track.how());
        }
        this.log('chunks: watched another way, ' + reason);
        this.report();
    }
    pollIndex(tick = false) {
        const now = Date.now();
        if (now - this.versionSaidAt > CHUNKS.indexQuietMs) {
            if (!tick)
                this.readIndex();
            return;
        }
        if (now - this.indexAskedAt < CHUNKS.indexEveryMs)
            return;
        if (this.saidVersion !== this.indexVersion
            || this.indexFailingSince !== null || this.waiting || this.tracks.size === 0
            || now - this.lastMedia >= CHUNKS.tracksQuietMs || now - this.indexReadAt >= CHUNKS.indexQuietMs)
            this.readIndex();
    }
    answered(kind, id, res) {
        const now = Date.now();
        this.lastGood = now;
        if (!res?.headers || !res.url || new URL(res.url).origin !== new URL(this.base).origin)
            return;
        this.lastMedia = now;
        const version = res.headers.get(INDEX_HEADER);
        if (version !== null) {
            this.saidVersion = version;
            this.versionSaidAt = now;
            if (version !== this.indexVersion && now - this.indexAskedAt >= CHUNKS.indexEveryMs)
                this.readIndex();
        }
        const speaking = kind === 'audio' ? res.headers.get(SPEAKING_HEADER) : null;
        if (speaking === '1' || speaking === '0')
            this.setSpeaking(id, speaking === '1');
    }
    setSpeaking(id, speaking) {
        if (!this.people.some((p) => p.mic?.track === id && p.speaking !== speaking))
            return;
        this.people = this.people.map((p) => p.mic?.track === id ? { ...p, speaking } : p);
        this.opts.people(this.people);
    }
    indexHangMs(asked) {
        if (this.versionSaidAt === 0)
            return CHUNKS.indexTimeoutMs;
        return Math.max(CHUNKS.indexTimeoutMs / 2, Math.min(CHUNKS.indexTimeoutMs, this.lastMedia + CHUNKS.indexTimeoutMs - asked));
    }
    async readIndex() {
        if (this.stopped || this.failure || this.indexing)
            return;
        this.indexing = true;
        const asked = Date.now();
        this.indexAskedAt = asked;
        const from = this.base;
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), this.indexHangMs(asked));
        const read = async () => {
            const sent = performance.now();
            this.indexAsked++;
            try {
                const res = await fetch(this.base + 'index.json', { cache: 'no-store', signal: abort.signal });
                if (res.ok && !res.redirected) {
                    this.lastRttMs = Math.round(performance.now() - sent);
                    this.rttMs = Math.min(this.rttMs ?? Infinity, this.lastRttMs);
                }
                if (!res.ok)
                    this.indexRefused[String(res.status)] = (this.indexRefused[String(res.status)] ?? 0) + 1;
                return res;
            }
            catch (e) {
                this.indexRefused['0'] = (this.indexRefused['0'] ?? 0) + 1;
                throw e;
            }
        };
        try {
            let res = await read();
            if ((res.status === 401 || res.status === 403) && await this.renewRefused(res.status)) {
                res = await read();
            }
            if (this.stopped)
                return;
            if (res.status === 404) {
                await res.body?.cancel();
                this.indexFailingSince = null;
                this.lastGood = Date.now();
                this.nobodySince = null;
                this.setPeople([], true);
                return;
            }
            if (!res.ok) {
                await res.body?.cancel();
                if (res.status === 401 || res.status === 403)
                    this.fail('refused ' + res.status);
                else
                    this.indexTrouble('index ' + res.status, asked, from);
                return;
            }
            if (res.redirected && res.url.endsWith('/index.json'))
                this.base = res.url.slice(0, -'index.json'.length);
            const index = await res.json();
            if (index.webm !== true && soundType() === SOUND_WEBM) {
                this.fail('no webm on the node');
                return;
            }
            this.indexFailingSince = null;
            this.lastGood = Date.now();
            this.indexReadAt = Date.now();
            this.indexVersion = res.headers?.get?.(INDEX_HEADER) ?? null;
            this.others = Array.isArray(index.others) ? index.others.filter((o) => typeof o === 'string' && /^https?:\/\//.test(o)) : [];
            this.goSelf(index.self, from);
            const publishers = index.publishers ?? [];
            if (publishers.some((p) => p.role === 'host' || p.role === 'guest'))
                this.nobodySince = null;
            else
                this.nobodySince ?? (this.nobodySince = this.people.length > 0 ? -Infinity : Date.now());
            this.setPeople(publishers, !stageReady(publishers));
        }
        catch (e) {
            if (!this.stopped)
                this.indexTrouble(abort.signal.aborted ? 'index no answer' : e.message, asked, from);
        }
        finally {
            clearTimeout(timer);
            this.indexing = false;
        }
    }
    goSelf(self, from) {
        if ((this.link.origin ?? 'mesh') !== 'mesh' || this.base !== from || typeof self !== 'string' || !/^https?:\/\/[^/]+\/?$/.test(self))
            return;
        const at = new URL(this.base), own = new URL(self);
        if (own.origin === at.origin || Date.now() - (this.left.get(own.origin) ?? -Infinity) <= CHUNKS.leftForMs)
            return;
        this.base = own.origin + at.pathname;
        this.log('chunks: on ' + own.host + ', its node by its own name, from ' + at.host);
    }
    indexTrouble(why, asked, from) {
        const now = Date.now();
        if (new URL(from).origin !== new URL(this.base).origin) {
            this.left.set(new URL(from).origin, now);
            return;
        }
        this.indexFailingSince ?? (this.indexFailingSince = this.versionSaidAt > 0 ? Math.max(asked - CHUNKS.tracksQuietMs, Math.min(asked, this.lastMedia)) : asked);
        if (now - this.indexFailingSince >= CHUNKS.moveAfterMs)
            this.leaveNode(why);
        if (now - this.indexFailingSince > CHUNKS.giveUpMs && now - this.lastGood > CHUNKS.giveUpMs)
            this.fail('trouble ' + why);
    }
    leaveNode(why) {
        if ((this.link.origin ?? 'mesh') !== 'mesh')
            return;
        const now = Date.now();
        const was = new URL(this.base);
        this.left.set(was.origin, now);
        const own = new URL(this.link.url);
        const open = (origin) => origin !== was.origin && now - (this.left.get(origin) ?? -Infinity) > CHUNKS.leftForMs;
        const next = this.others.find(open) ?? (open(own.origin) ? own.origin : null);
        if (next === null)
            return;
        this.base = next + was.pathname;
        this.log('chunks: ' + was.host + ' out of reach (' + why + '), ' + (next === own.origin ? 'back to ' : 'on to ') + new URL(next).host);
        for (const track of this.tracks.values()) {
            if (this.suspended.has(track.sid))
                continue;
            track.restart();
        }
    }
    setPeople(list, notLive) {
        this.waiting = notLive;
        const uncut = list.flatMap((p) => notCut(p).map((s) => p.identity + ' ' + s));
        if (uncut.length > 0) {
            this.fail('uncut ' + uncut.join(', '));
            return;
        }
        const keep = new Set();
        const people = [];
        const tooSlow = this.tooSlowUntil !== null && Date.now() < this.tooSlowUntil;
        const onStage = list.filter((p) => p.role === 'host' || p.role === 'guest');
        onStage.sort((a, b) => (a.role === 'host' ? 0 : 1) - (b.role === 'host' ? 0 : 1));
        this.pictures = [...onStage.map((p) => p.screen), ...onStage.map((p) => p.camera_muted ? undefined : p.camera)]
            .filter((id) => !!id);
        this.lead = this.pictures[0] ?? null;
        this.leadIsScreen = onStage.some((p) => !!p.screen);
        if (this.leadOnly !== null && this.pictures.length < 2)
            this.leadOnly = null;
        if (this.pictures.length === 0)
            this.backSince = null;
        const picture = (id, source) => {
            if (!id)
                return null;
            if (!tooSlow && (this.leadOnly === null || id === this.lead))
                return this.track('video', id, source);
            this.slowGone.add(id);
            return null;
        };
        for (const p of list) {
            if (p.role !== 'host' && p.role !== 'guest')
                continue;
            const camera = picture(p.camera_muted ? undefined : p.camera, 'camera');
            const mic = p.mic && !p.mic_muted ? this.track('audio', p.mic, 'microphone') : null;
            const screen = picture(p.screen, 'screen');
            const screenAudio = p.screen_audio ? this.track('audio', p.screen_audio, 'screen_audio') : null;
            for (const t of [camera, mic, screen, screenAudio])
                if (t)
                    keep.add(t.track);
            people.push({
                identity: p.identity,
                name: p.name || p.identity,
                role: p.role,
                avatar: p.avatar && p.avatar.startsWith('https://') ? p.avatar : null,
                camera,
                mic,
                screen,
                screenAudio,
                micMuted: !p.mic || !!p.mic_muted,
                speaking: !!p.speaking,
                encoder: p.identity === INGEST_IDENTITY,
            });
        }
        for (const [id, track] of this.tracks) {
            if (keep.has(id))
                continue;
            track.stop();
            this.tracks.delete(id);
            this.joining.delete(track.sid);
            this.joinSince.delete(track.sid);
            this.outSince.delete(track.sid);
            this.joinFrom.delete(track.sid);
            this.firstFrames.delete(track.sid);
            this.inSince.delete(track.sid);
            this.lateOnce.delete(track.sid);
            this.refused.delete(track.sid);
            this.refusedPictures.delete(track.sid);
            this.hiddenSize.delete(track.sid);
            this.suspended.delete(track.sid);
            this.device.delete(track.track);
        }
        if (![...this.tracks.values()].some((t) => isScreen(t.source))) {
            this.screenLag = 0;
            this.screenOuts = [];
            this.screenStopped = null;
        }
        people.sort((a, b) => (a.role === 'host' ? 0 : 1) - (b.role === 'host' ? 0 : 1));
        const changed = JSON.stringify(people.map(personKey)) !== JSON.stringify(this.people.map(personKey));
        this.people = people;
        if (changed)
            this.opts.people(people);
        this.report();
    }
    track(kind, id, source) {
        let track = this.tracks.get(id);
        if (!track) {
            const sid = 'chunks-' + id;
            track = new ChunkTrack(kind, id, {
                attached: () => {
                    const first = this.firstFrames.get(sid);
                    if (first)
                        first.sent = false;
                    if (this.clock.phase === 'starting')
                        return;
                    this.joining.set(sid, CLOCK.startAhead);
                    if (kind === 'video') {
                        this.joinSince.set(sid, Date.now());
                        this.joinFrom.set(sid, this.joinFrom.get(sid) ?? Date.now());
                    }
                },
                base: () => this.base,
                playhead: (ahead) => {
                    const at = this.playhead(ahead);
                    if (at === null && this.interrupted && kind === 'audio' && this.edge !== null && ahead === undefined) {
                        return this.edge - this.delay() - this.reserve - this.lagOf(source);
                    }
                    return at === null ? null : at - this.lagOf(source);
                },
                begins: () => this.edge === null ? null : this.edge - this.startBehind() - this.lagOf(source),
                behind: () => this.startBehind() + this.lagOf(source),
                returning: () => this.fromRoom !== null,
                renew: (status) => this.renewRefused(status),
                changed: () => this.soon(),
                edge: (t) => {
                    if (this.edge === null || t > this.edge)
                        this.edge = t;
                    this.sawEdge(t);
                },
                failed: (reason) => this.fail(kind + ' ' + reason),
                good: (res) => this.answered(kind, id, res),
                playing: () => this.clock.phase === 'playing' && !this.waiting && !this.failure,
                log: (line) => this.log(line),
                startSize: (variants, element) => {
                    const back = this.slowGone.delete(id);
                    if (!back && this.leadOnly === null) {
                        this.share();
                        return Math.max(this.startSize(variants, element, source), this.shared?.at.get(id) ?? 0);
                    }
                    this.abr.set(id, { ...(this.abr.get(id) ?? newAbr()), downAt: Date.now(), smallStalls: [] });
                    this.log('chunks: ' + id + (back ? ' back' : '') + ' at its smallest, ' + variants[variants.length - 1].height + 'p');
                    return variants.length - 1;
                },
            }, source);
            this.tracks.set(id, track);
        }
        return track;
    }
    scheduleRenewal() {
        const wait = Math.max(10000, this.link.expires - Date.now() - CHUNKS.renewBeforeMs);
        const timer = setTimeout(async () => {
            this.timers = this.timers.filter((t) => t !== timer);
            if (this.stopped)
                return;
            await this.renewNow();
            if (!this.stopped)
                this.scheduleRenewal();
        }, wait);
        this.timers.push(timer);
    }
    async move(origin) {
        if (this.stopped || (this.link.origin ?? 'mesh') === origin)
            return false;
        return await this.renewNow(origin) && (this.link.origin ?? 'mesh') === origin;
    }
    renewRefused(status) {
        return canRenewLink(status, this.link.origin) ? this.renewNow() : Promise.resolve(false);
    }
    renewNow(origin = this.link.origin ?? 'mesh') {
        this.renewing ?? (this.renewing = (async () => {
            try {
                const link = await this.opts.renew(origin);
                if (!link)
                    return false;
                const was = new URL(this.base);
                const next = new URL(link.url);
                const same = (link.origin ?? 'mesh') === (this.link.origin ?? 'mesh');
                this.link = link;
                this.base = same && was.host !== next.host ? was.origin + next.pathname : link.url;
                const now = new URL(this.base).host;
                if (now !== was.host)
                    this.log('chunks: now from ' + now + ' (' + (link.origin ?? 'mesh') + ')');
                return true;
            }
            catch (e) {
                return false;
            }
            finally {
                setTimeout(() => { this.renewing = null; }, 1000);
            }
        })());
        return this.renewing;
    }
    heightOf(element, most) {
        const density = Math.min(most, Math.max(1, Number(globalThis.devicePixelRatio) || 1));
        return element && element.clientHeight > 0 ? element.clientHeight * density : CHUNKS.startHeight;
    }
    fitFor(variants, element, source = 'camera') {
        return this.choiceOf(variants) ?? fitOf(variants, this.heightOf(element, densityOf(source)), source === 'screen' ? CHUNKS.screenFit : undefined);
    }
    shareOf(track) {
        return this.shared?.at.get(track.track) ?? 0;
    }
    share() {
        if (!this.opts.limit)
            return;
        const pictures = [];
        let lines = 0;
        for (const track of this.tracks.values()) {
            if (track.kind !== 'video' || track.variants.length === 0 || !track.element)
                continue;
            const most = densityOf(track.source);
            const height = this.heightOf(track.element, most);
            const wide = track.element.clientHeight > 0 ? track.element.clientWidth / track.element.clientHeight : 16 / 9;
            const sizes = track.variants.map((v) => ({ lines: v.height, kbps: v.bandwidth / 1100 }));
            pictures.push({ id: track.track, sizes, wants: this.fitFor(track.variants, track.element, track.source), width: height * wide, height });
            lines = Math.max(lines, Math.min(track.variants[0].width || Infinity, track.variants[0].height));
        }
        const before = this.shared;
        this.shared = shareOut(pictures, this.opts.limit(lines), before);
        if (this.shared.at === before?.at || pictures.length < 2)
            return;
        const less = pictures.filter((p) => (this.shared.at.get(p.id) ?? 0) > p.wants && this.shared.at.get(p.id) !== before?.at.get(p.id));
        if (less.length)
            this.log('chunks: ' + pictures.length + ' pictures share ' + this.shared.limit + ' kbit/s, ' + less.map((p) => p.id + ' at most ' + p.sizes[this.shared.at.get(p.id)].lines + 'p').join(', '));
    }
    choiceOf(variants) {
        const chosen = this.opts.choice?.(variants) ?? null;
        return chosen !== null && chosen >= 0 && chosen < variants.length ? chosen : null;
    }
    inSight(el) {
        if (typeof IntersectionObserver === 'undefined')
            return true;
        this.sight ?? (this.sight = new IntersectionObserver((entries) => {
            for (const e of entries)
                if (e.isIntersecting)
                    this.unseen.delete(e.target);
                else
                    this.unseen.add(e.target);
        }));
        if (!this.watched.has(el)) {
            this.watched.add(el);
            this.sight.observe(el);
        }
        return !this.unseen.has(el);
    }
    drawn(track, now, playing) {
        const el = track.element;
        if (!el || typeof el.getVideoPlaybackQuality !== 'function' || track.size < 0)
            return 0;
        const of = track.variants.map((v) => v.height).join();
        let watch = this.device.get(track.track);
        if (!watch || watch.of !== of)
            this.device.set(track.track, watch = new DeviceWatch(of));
        const { totalVideoFrames: total, droppedVideoFrames: dropped } = el.getVideoPlaybackQuality();
        const sentAt = el.seeking ? now : this.seeks.get(el)?.seen ?? track.sizedAt;
        const time = el.currentTime;
        const range = track.ranges().find(([a, b]) => a <= time && time < b);
        const down = watch.look({ now, total, dropped, size: track.size, smallest: track.variants.length - 1, sizedAt: track.sizedAt, sentAt,
            time, ahead: range ? range[1] - time : 0, rate: el.playbackRate, seeking: el.seeking,
            playing: playing && !el.paused && !this.hidden() && this.inSight(el) && track.size === track.target });
        if (watch.blank)
            this.fail('nothing drawn of ' + track.track);
        if (this.choiceOf(track.variants) !== null)
            return 0;
        if (down !== null)
            this.log('chunks: ' + track.track + ' drops frames on this device, at most ' + track.variants[down].height + 'p (' + watch.sign + ')');
        return Math.min(watch.floor, track.variants.length - 1);
    }
    startSize(variants, element, source = 'camera') {
        const fit = this.fitFor(variants, element, source);
        const smallest = variants.length - 1;
        let i = fit;
        while (i < smallest && variants[i].height > CHUNKS.startHeight)
            i++;
        const above = variants[smallest - 1];
        if (i !== smallest || i === fit || above.height > CHUNKS.startMostHeight)
            return i;
        if (smallest < 2 && (source !== 'screen' || above.average === null))
            return i;
        const said = globalThis.navigator?.connection?.downlink;
        const needs = needOf(above, source === 'screen' ? above.average : null);
        return typeof said === 'number' && said > 0 && said * 1000000 < needs * ABR.upMargin ? i : i - 1;
    }
    chosen() {
        this.soon();
    }
    sizes(out, now, rates, ahead, room = false) {
        let kept = true;
        if (this.returnedAt !== null) {
            if (now - this.returnedAt >= CHUNKS.returnHoldMs) {
                this.returnedAt = null;
                this.probeFails = 0;
            }
            else if (out.size > 0) {
                this.returnFailed(now);
                return false;
            }
        }
        const soundOut = [...this.tracks.values()].some((t) => t.kind === 'audio' && out.has(t.sid));
        this.share();
        for (const track of this.tracks.values()) {
            if (track.kind !== 'video' || track.variants.length === 0 || track.target < 0)
                continue;
            if (this.hiddenSize.has(track.sid))
                continue;
            this.smallestRates.set(track.track, track.variants[track.variants.length - 1].bandwidth);
            const recent = rates?.get(track.sid) ?? (this.picturesSince > 0 ? track.rateSince(this.picturesSince, 3) : track.recent);
            const since = Math.max(now - CHUNKS.comingMs, track.sizedAt, track.loadsAt, this.picturesSince);
            const coming = lowestRate(track.flowRate(since, now), track.rateSince(since, 1));
            const empty = out.has(track.sid);
            const buffered = empty ? 0 : ahead?.get(track.sid) ?? null;
            const pending = empty && track.size >= 0 && track.target !== track.size;
            const measured = this.picturesSince > 0 ? track.rateSince(this.picturesSince) : track.measured;
            const rate = recent ?? measured;
            const smallest = track.variants.length - 1;
            const tookTheLine = soundOut && (track.target >= smallest || rate === null || rate < track.needs(track.target, now) * ABR.upMargin);
            const shown = Math.max(this.fitFor(track.variants, track.element, track.source), this.shareOf(track));
            const struggles = this.device.get(track.track)?.struggles(now) ?? false;
            const drawn = this.drawn(track, now, !empty && ahead !== undefined);
            const fit = track.sent(Math.max(shown, drawn));
            if (track.target > fit)
                track.readRates(now);
            const takes = track.variants.map((_, i) => track.takesOf(i, now));
            const abr = this.abr.get(track.track) ?? newAbr();
            const from = Math.max(this.lastStallAt, abr.downAt, this.picturesSince);
            const tried = this.tried.get(track.track);
            const r = abrStep(abr, {
                now,
                variants: track.variants,
                size: pending ? track.size : track.target,
                fit,
                ranOut: empty || tookTheLine,
                soundOut: tookTheLine && !empty,
                lastStallAt: this.lastStallAt,
                room: room && !struggles,
                sinceStall: track.rateSince(from),
                tried: tried && tried.at >= from && now - tried.at < CHUNKS.triedForMs ? tried.rate : null,
                takes,
                measured,
                recent,
                coming,
                following: track.comes && buffered !== null && coming !== null && coming < track.needs(track.size, now)
                    ? track.followingRate(since, now) : null,
                ahead: buffered,
                trip: track.roundTrip(),
                sizedAt: track.sizedAt,
                rising: !pending && track.target < track.size,
                fresh: now - track.loadsAt < ABR.freshMs || now < track.triesUntil,
            });
            this.abr.set(track.track, r.state);
            if (r.kept)
                this.log('chunks: ' + track.track + ' stays at ' + track.variants[track.target].height + 'p, its connection carries it');
            else if ((empty || soundOut) && (r.why === 'down' || measured === null || measured < track.needs(track.target, now) * ABR.keeps))
                kept = false;
            if (r.wants !== undefined)
                this.tryLarger(track, r.wants, takes[r.wants], now);
            if (r.tooSlow) {
                this.tooSlowFor(now, rates);
                return false;
            }
            if (pending || r.size !== track.target) {
                let size = track.sent(pending ? Math.max(track.target, r.size) : r.size);
                if (r.why === 'up' && !pending && size >= track.target) {
                    const up = track.larger();
                    if (up === null || up < fit || !carriesUp(track.variants[up], takes[up], measured))
                        continue;
                    size = up;
                }
                if (size === track.target && !pending)
                    continue;
                track.setSize(size, r.why === 'fit' && shown >= drawn ? CHUNKS.smallerWaitsMs : 0);
                if (!r.why)
                    continue;
                const atOnce = (r.why === 'down' || r.why === 'drain') && this.switchesNow(track, empty, buffered ?? 0, lowestRate(recent, coming), now);
                this.log('chunks: ' + track.track + ' ' + r.why + ' to ' + track.variants[size].height + 'p' + (atOnce ? ', at once' : ''));
            }
        }
        this.leadOnlyEnds(now);
        return kept;
    }
    keepsReserve(s) {
        if (s === this.reserve)
            return;
        this.reserve = s;
        keepBehind(s, this.chosenBehind ?? 0);
    }
    reserveToStart() {
        return Math.min(CHUNKS.reserveKept, behindKept(this.chosenBehind ?? 0));
    }
    moves(now) {
        const to = this.opts.behind?.() ?? null;
        if (to === this.chosenBehind)
            return false;
        this.chosenBehind = to;
        this.fromRoom = null;
        this.reserve = this.reserveToStart();
        this.reserveAt = now;
        this.easedAt = null;
        this.log('chunks: to watch ' + (to === null ? 'as near live as it can' : to + ' s behind live'));
        if (this.edge === null)
            return false;
        const from = this.edge - this.delay() - this.reserve;
        const views = this.views(false);
        if (views.every((v) => v.ranges.length > 0 && v.ranges[v.ranges.length - 1][0] <= from + CLOCK.startLate)) {
            if (this.clock.phase !== 'starting')
                this.toLive = true;
            return false;
        }
        this.movingSince = now;
        this.apply([{ type: 'pause', ids: views.map((v) => v.id) }]);
        this.clock = { ...newClock(), stalls: this.clock.stalls, stalledMs: this.clock.stalledMs, startStalls: this.clock.stalls, startingSince: now };
        for (const track of this.tracks.values())
            if (!this.suspended.has(track.sid))
                track.reload();
        this.report();
        return true;
    }
    longer(now) {
        if (this.reserve >= CHUNKS.reserveMost || this.reserve > 0 && now - this.reserveAt < CHUNKS.reserveAgainMs)
            return;
        if (this.easedAt !== null && now - this.easedAt < this.reserveEase)
            this.reserveEase = Math.min(CHUNKS.reserveEaseMostMs, this.reserveEase * 2);
        this.easedAt = null;
        this.reserveBefore = this.reserve;
        this.keepsReserve(Math.min(CHUNKS.reserveMost, this.reserve + CHUNKS.reserveStep));
        this.reserveAt = now;
        this.log('chunks: ' + this.reserve.toFixed(1) + ' s more behind live, its connection falters');
    }
    keepsNone() {
        if (this.keptStall)
            this.keepsReserve(Math.min(this.reserve, this.reserveBefore));
        this.keptStall = false;
    }
    eases(now, ahead) {
        if (this.speech() && now - this.reserveAt >= CHUNKS.reserveAgainMs && this.clock.phase === 'playing' && !this.hidden()) {
            for (const [sid, left] of ahead) {
                const track = this.trackOf(sid);
                if (track?.kind !== 'video' || left >= CHUNKS.reserveLow || !track.comes || !this.carries(track, now))
                    continue;
                this.longer(now);
                return;
            }
        }
        if (this.reserve === 0 || now - Math.max(this.reserveAt, this.lastStallAt) < this.reserveEase)
            return;
        this.keepsReserve(Math.max(0, this.reserve - CHUNKS.reserveStep));
        this.reserveAt = this.easedAt = now;
        this.log('chunks: ' + this.reserve.toFixed(1) + ' s more behind live, its connection holding');
    }
    carries(track, now) {
        return track.target >= 0 && track.measured !== null && track.measured >= track.needs(track.target, now) * ABR.keeps;
    }
    tryLarger(track, size, takes, now) {
        const last = this.tried.get(track.track);
        if (last && (last.under || now - last.at < last.wait))
            return;
        const v = track.variants[size];
        if (track.sent(size) !== size)
            return;
        this.tried.set(track.track, { rate: null, at: now, wait: last?.wait ?? CHUNKS.triesAgainMs, under: true });
        void track.tries(size).then((rate) => {
            if (this.stopped)
                return;
            const carries = carriesUp(v, takes, rate);
            const wait = carries ? CHUNKS.triesAgainMs : last ? Math.min(CHUNKS.triesMostMs, last.wait * 2) : CHUNKS.triesAgainMs;
            this.tried.set(track.track, { rate, at: Date.now(), wait, under: false });
            this.log('chunks: ' + track.track + ' ' + v.height + 'p measured at ' + (rate === null ? 'nothing' : Math.round(rate / 1000) + ' kbit/s') + (carries ? '' : ', not yet'));
            if (carries)
                this.soon();
        });
    }
    switchesNow(track, empty, ahead, rate, now) {
        if (!empty) {
            if (rate === null || rate <= 0 || !track.variants[track.size])
                return false;
            if (track.bitsLeft(now) <= ahead * rate)
                return false;
        }
        const sound = leaderOf(this.views(false))?.kind === 'audio';
        if (!sound && !empty)
            return false;
        if (!track.switchNow())
            return false;
        const el = track.element;
        if (empty && el && !this.switchedInPlace.has(el)) {
            const at = el.currentTime;
            if (!sound)
                this.switchedInPlace.set(el, at);
            const range = rangeAt(track.ranges(), at);
            if (range)
                el.currentTime = Math.max(range[0], at - 0.002);
        }
        if (!sound)
            return true;
        const running = !empty && this.clock.phase === 'playing' && el && !el.paused && !this.joining.has(track.sid)
            && !isScreen(track.source) && rate !== null && rate >= track.needs(track.size, now);
        this.joining.set(track.sid, running ? Math.min(CLOCK.startAhead, ABR.switchPartS + CLOCK.lowWater) : CLOCK.startAhead);
        this.joinSince.set(track.sid, now);
        this.joinFrom.set(track.sid, this.joinFrom.get(track.sid) ?? now);
        return true;
    }
    tooSlowFor(now, rates) {
        const pictures = [...this.tracks.values()].filter((t) => t.kind === 'video');
        const lead = this.lead !== null ? this.tracks.get(this.lead) : undefined;
        const since = rates ? Math.max(this.lastStallAt, this.picturesSince) : this.picturesSince;
        const known = [];
        for (const t of pictures) {
            const rate = rates?.get(t.sid)
                ?? (rates ? t.rateSince(since, 3) ?? t.flowRate(since, now)
                    : this.picturesSince > 0 ? t.rateSince(this.picturesSince, 3) : t.recent);
            if (rate !== null)
                known.push(rate);
        }
        const carried = known.length === 0 ? null : known.reduce((sum, rate) => sum + rate, 0) * pictures.length / known.length;
        const leadFits = !lead || lead.variants.length === 0 || carried === null || carried >= lead.variants[lead.variants.length - 1].bandwidth;
        this.picturesSince = now;
        if (this.leadOnly === null && pictures.length > 1 && lead && leadFits) {
            this.leadOnly = now;
            if (lead.variants.length > 0)
                lead.setSize(lead.variants.length - 1);
            this.abr.set(lead.track, { ...newAbr(), downAt: now });
            this.log('chunks: too slow for every picture, ' + lead.track + ' alone');
            this.readIndex();
            return;
        }
        this.leadOnly = null;
        this.tooSlowUntil = now + CHUNKS.tooSlowRetryMs;
        this.backSince = null;
        this.probeAt = now + CHUNKS.probeFirstMs;
        this.probeFails = 0;
        this.log('chunks: too slow for a picture, sound alone');
        this.readIndex();
    }
    returnFailed(now) {
        const held = this.returnedAt === null ? 0 : now - this.returnedAt;
        this.returnedAt = null;
        this.leadOnly = null;
        this.picturesSince = now;
        this.tooSlowUntil = now + CHUNKS.tooSlowRetryMs;
        this.backSince = null;
        this.probeFails++;
        this.probeAt = now + Math.min(CHUNKS.probeMaxMs, CHUNKS.probeEveryMs * 2 ** (this.probeFails - 1));
        this.log('chunks: the picture did not hold, a stall ' + (held / 1000).toFixed(1) + ' s after it came back, sound alone');
        this.readIndex();
    }
    leadOnlyEnds(now) {
        if (this.leadOnly === null || this.lead === null)
            return;
        const lead = this.tracks.get(this.lead);
        const need = this.everyPictureNeeds();
        const measured = lead?.rateSince(this.picturesSince) ?? null;
        const fast = measured !== null && need > 0 && measured >= need
            && now - this.lastStallAt >= ABR.upAfterMs && now - this.leadOnly >= ABR.holdMs;
        if (!fast && now - this.leadOnly < CHUNKS.leadOnlyRetryMs)
            return;
        this.leadOnly = null;
        this.picturesSince = now;
        this.log('chunks: every picture again' + (fast ? ', ' + Math.round(measured / 1000) + ' kbit/s' : ''));
        this.readIndex();
    }
    everyPictureNeeds() {
        const lead = this.lead !== null ? this.smallestRates.get(this.lead) ?? 0 : 0;
        return this.pictures.reduce((sum, id) => sum + (this.smallestRates.get(id) ?? lead), 0) * ABR.upMargin;
    }
    stallGoesOn(now) {
        if (now - this.lastStallAt < (this.keptStall ? CHUNKS.keptCheckMs : CHUNKS.stallCheckMs))
            return false;
        if (!this.keptStall && now - this.stallCheckedAt < CHUNKS.stallCheckMs)
            return false;
        const since = Math.max(this.lastStallAt, this.picturesSince);
        const rates = new Map();
        for (const track of this.tracks.values()) {
            if (track.kind !== 'video' || track.variants.length === 0 || track.target < 0 || this.hiddenSize.has(track.sid))
                continue;
            const rate = this.keptStall ? track.freshRate(now) : track.rateSince(since) ?? track.flowRate(since, now);
            if (rate === null || rate >= track.needs(track.target, now))
                continue;
            rates.set(track.sid, this.keptStall ? Math.min(rate, track.rateSince(since) ?? rate, track.flowRate(since, now) ?? rate) : rate);
        }
        if (rates.size === 0)
            return false;
        this.stallCheckedAt = now;
        this.keepsNone();
        this.log('chunks: still stalled, ' + [...rates].map(([sid, rate]) => sid + ' at ' + Math.round(rate / 1000) + ' kbit/s').join(', '));
        this.sizes(new Set(rates.keys()), now, rates);
        return true;
    }
    joinsLate(late, now, plays) {
        const rates = new Map();
        const ranOut = new Set();
        for (const track of this.tracks.values()) {
            if (!late.has(track.sid))
                continue;
            const at = plays - this.lagOf(track.source);
            const since = this.joinSince.get(track.sid) ?? now;
            this.joinSince.set(track.sid, now);
            const rate = track.rateSince(since) ?? track.flowRate(since, now);
            const none = this.sendsNone(track, now);
            const ranges = track.ranges();
            const loaded = ranges.length > 0 ? ranges[ranges.length - 1][1] : null;
            const size = track.size >= 0 ? track.variants[track.size] : undefined;
            const carried = !none && rate !== null && size !== undefined && rate >= track.needs(track.size, now) * ABR.upMargin && !this.lateOnce.has(track.sid);
            if (rate !== null && !carried && !none)
                rates.set(track.sid, rate);
            this.log('chunks: ' + track.track + ' not joined in ' + ((now - since) / 1000).toFixed(1) + ' s, '
                + (loaded === null ? 'nothing loaded' : (at - loaded).toFixed(2) + ' s short of where it plays')
                + (rate !== null ? ', ' + Math.round(rate / 1000) + ' kbit/s' : '')
                + (none ? ', its sender sends none' : '')
                + (carried ? ', enough for ' + size.height + 'p: loaded again from where it will play' : ''));
            if (carried)
                this.lateOnce.add(track.sid);
            else if (!none && (track.source !== 'screen' || rate !== null))
                ranOut.add(track.sid);
            if (loaded !== null && loaded < at && !this.suspended.has(track.sid))
                track.restart();
        }
        this.sizes(ranOut, now, rates.size > 0 ? rates : undefined);
    }
    async probe() {
        if (this.probing || this.lead === null)
            return;
        this.probing = true;
        this.probeAt = null;
        const camera = this.lead;
        let rate = null;
        let need = 0;
        try {
            const text = async (path) => new TextDecoder().decode((await this.probeGet(path)).data ?? undefined);
            const sizes = parseMaster(await text(camera + '/master.m3u8'));
            const smallest = sizes[sizes.length - 1];
            if (smallest) {
                need = smallest.bandwidth * ABR.upMargin;
                this.smallestRates.set(camera, smallest.bandwidth);
                const dir = camera + '/' + smallest.uri.slice(0, smallest.uri.lastIndexOf('/') + 1);
                const mark = this.leadIsScreen ? '?key=0' : '';
                const playlist = parseMedia(await text(dir + 'index.m3u8' + mark));
                const newest = [...playlist.segments].reverse().filter((s) => !s.gap && s.parts.length > 0);
                const keyed = newest.filter((s) => keyPart(s) >= 0);
                const segment = keyed.find((s) => s.done) ?? keyed[0] ?? newest[0];
                const part = segment?.parts[Math.max(0, keyPart(segment))];
                const whole = this.leadIsScreen && keyed.length === 0 ? newest.find((s) => s.done) : undefined;
                if (part) {
                    const { bytes, bodyMs, slow } = await this.probeGet(dir + (whole ? 's' + whole.msn + '.m4s' : part.uri) + mark, need);
                    if (bytes >= 4000 || slow)
                        rate = bytes * 8 * 1000 / Math.max(1, bodyMs);
                    else if (this.leadIsScreen)
                        rate = need;
                }
            }
        }
        catch (e) {
        }
        finally {
            this.probing = false;
        }
        if (this.stopped || this.failure || this.tooSlowUntil === null)
            return;
        const kbps = rate === null ? null : Math.round(rate / 1000);
        if (rate !== null && need > 0 && rate >= need) {
            this.tooSlowUntil = null;
            this.returnedAt = Date.now();
            this.picturesSince = Date.now();
            this.backSince = Date.now();
            if (this.pictures.length > 1 && rate < this.everyPictureNeeds())
                this.leadOnly = Date.now();
            this.log('chunks: the picture tried again, its smallest size came at ' + kbps + ' kbit/s'
                + (this.leadOnly !== null ? ', ' + camera + ' alone' : ''));
            this.readIndex();
            return;
        }
        this.probeFails++;
        this.probeAt = Date.now() + Math.min(CHUNKS.probeMaxMs, CHUNKS.probeEveryMs * 2 ** (this.probeFails - 1));
        this.log('chunks: the picture not yet, ' + (kbps === null ? 'nothing measured' : 'its smallest size came at ' + kbps + ' kbit/s, ' + Math.round(need / 1000) + ' needed'));
    }
    async probeGet(path, need = 0) {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), CHUNKS.probeTimeoutMs);
        let watch = null;
        try {
            const ask = () => fetch(this.base + path, { cache: 'no-store', signal: abort.signal });
            let res = await ask();
            if ((res.status === 401 || res.status === 403) && await this.renewRefused(res.status))
                res = await ask();
            if (!res.ok)
                throw new Error(path + ': ' + res.status);
            const head = performance.now();
            const body = res.body;
            if (need <= 0 || !body || typeof body.getReader !== 'function') {
                const data = await res.arrayBuffer();
                return { data, bytes: data.byteLength, bodyMs: performance.now() - head, slow: false };
            }
            const reader = body.getReader();
            let bytes = 0, slow = false;
            watch = setInterval(() => {
                const ms = performance.now() - head;
                if (ms >= CHUNKS.probeGiveUpMs && bytes * 8 * 1000 / ms < need) {
                    slow = true;
                    abort.abort();
                }
            }, 100);
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    bytes += value.byteLength;
                }
            }
            catch (e) {
                if (!slow)
                    throw e;
            }
            return { data: null, bytes, bodyMs: performance.now() - head, slow };
        }
        finally {
            clearTimeout(timer);
            if (watch !== null)
                clearInterval(watch);
        }
    }
    playhead(ahead = 0) {
        if (this.clock.phase === 'starting')
            return null;
        const lead = leaderOf(this.views(false));
        if (!lead || (this.edge !== null && this.edge - lead.currentTime > CLOCK.maxBehind))
            return null;
        return lead.currentTime + (ahead > 0 && lead.kind === 'audio' ? ahead + CLOCK.startAhead : 0);
    }
    sawEdge(t, now = Date.now()) {
        const ahead = t - now / 1000;
        const seen = this.edgeSeen;
        while (seen.length > 0 && now - seen[0].at > CHUNKS.edgeWindowMs)
            seen.shift();
        while (seen.length > 0 && seen[seen.length - 1].ahead <= ahead)
            seen.pop();
        seen.push({ at: now, ahead });
    }
    liveEdge(now = Date.now()) {
        if (this.edge === null)
            return null;
        const seen = this.edgeSeen;
        while (seen.length > 0 && now - seen[0].at > CHUNKS.edgeWindowMs)
            seen.shift();
        if (seen.length === 0)
            return this.edge;
        return Math.max(this.edge, Math.min(this.edge + CHUNKS.edgeAheadMost, seen[0].ahead + now / 1000));
    }
    behindOf(lead) {
        const edge = this.liveEdge();
        return lead && edge !== null && this.clock.phase !== 'starting' ? Math.max(0, edge - lead.currentTime) : null;
    }
    soon() {
        if (this.ticking)
            return;
        this.ticking = true;
        queueMicrotask(() => {
            this.ticking = false;
            this.tick();
        });
    }
    hidden() {
        return typeof document !== 'undefined' && document.visibilityState === 'hidden';
    }
    hiddenPictures() {
        this.hiddenAt ?? (this.hiddenAt = Date.now());
        const small = Date.now() - this.hiddenAt >= CHUNKS.hiddenKeepsMs;
        const sounds = this.clock.phase === 'starting' ? [] : this.views(false).filter((v) => v.kind === 'audio');
        if (this.interrupted && sounds.some((v) => !v.paused))
            this.interrupted = false;
        if (this.clock.phase === 'playing' && sounds.length && sounds.every((v) => v.paused)
            && sounds.some((v) => {
                const el = this.trackOf(v.id)?.element;
                return el && !el.muted && el.readyState >= 2;
            })) {
            this.interrupted = true;
            this.log('chunks: sound interrupted out of sight');
        }
        const sound = sounds.length > 0 && !this.interrupted;
        for (const track of this.tracks.values()) {
            if (track.kind !== 'video' || track.variants.length === 0)
                continue;
            if (document.pictureInPictureElement === track.element) {
                this.backInSight(track);
                continue;
            }
            if (!this.hiddenSize.has(track.sid))
                this.hiddenSize.set(track.sid, track.target);
            if (sound) {
                if (small)
                    track.setSize(track.variants.length - 1, Infinity);
                if (this.suspended.delete(track.sid))
                    track.restart();
            }
            else if (!this.suspended.has(track.sid)) {
                if (this.interrupted && track.element && !track.element.paused)
                    track.element.pause();
                track.suspend();
                this.suspended.add(track.sid);
            }
        }
    }
    backInSight(track, together = false) {
        const size = this.hiddenSize.get(track.sid);
        if (size === undefined)
            return;
        this.hiddenSize.delete(track.sid);
        this.share();
        if (size >= 0)
            track.setSize(Math.max(size, this.shareOf(track)));
        const abr = this.abr.get(track.track);
        if (abr)
            this.abr.set(track.track, { ...abr, downAt: 0, hold: ABR.holdMs, upTried: null });
        if (together && this.suspended.delete(track.sid)) {
            this.joining.delete(track.sid);
            track.reload();
            return;
        }
        this.joining.set(track.sid, CLOCK.startAhead);
        this.joinSince.set(track.sid, Date.now());
        this.joinFrom.set(track.sid, this.joinFrom.get(track.sid) ?? Date.now());
        if (this.suspended.delete(track.sid))
            track.restart();
    }
    views(withJoining) {
        const out = [];
        let moving;
        for (const track of this.tracks.values()) {
            const el = track.element;
            if (!el)
                continue;
            if (track.kind === 'video' && this.hidden() && document.pictureInPictureElement !== el)
                continue;
            if (this.interrupted && track.kind === 'audio' && el.paused)
                continue;
            if (this.refused.has(track.sid))
                continue;
            if (!withJoining && this.joining.has(track.sid))
                continue;
            const lag = this.lagOf(track.source);
            const currentTime = (this.switchedInPlace.get(el) ?? el.currentTime) + lag;
            const ranges = lag === 0 ? track.ranges() : track.ranges().map(([a, b]) => [a + lag, b + lag]);
            const view = { id: track.sid, kind: track.kind, currentTime, paused: el.paused, ranges, rate: el.playbackRate, seekingMs: this.seekingFor(track) };
            if (track.kind === 'audio') {
                const sent = this.unlocking.get(el);
                const still = this.stands(el, aheadOf(view));
                if (still || sent !== undefined)
                    view.stands = true;
                if (sent !== undefined && !withJoining && !still && !el.paused && !el.seeking && el.currentTime > sent + 0.02) {
                    (moving ?? (moving = [])).push([view, el]);
                }
            }
            if (track.kind === 'video' && isScreen(track.source)) {
                view.farKeys = true;
                const key = track.nextKey(currentTime - lag);
                if (key !== undefined)
                    view.nextKey = key === null ? null : key + lag;
            }
            out.push(view);
        }
        const last = (v) => this.sourceOf(v.id) === 'screen_audio' ? 1 : 0;
        out.sort((a, b) => last(a) - last(b));
        if (moving) {
            const lead = leaderOf(out);
            for (const [view, el] of moving) {
                if (!lead || Math.abs(view.currentTime - lead.currentTime) > CLOCK.audioJump)
                    continue;
                this.unlocking.delete(el);
                delete view.stands;
            }
        }
        return out;
    }
    stands(el, ahead) {
        const now = Date.now();
        const was = this.stood.get(el);
        const sent = this.seeks.get(el)?.to;
        const moved = !was || (Math.abs(el.currentTime - was.time) > 0.02 && (sent === undefined || Math.abs(el.currentTime - sent) > 0.02));
        if (moved || el.paused || this.clock.phase !== 'playing' || ahead < CLOCK.resume || now - was.seen > 1000) {
            this.stood.set(el, { time: el.currentTime, since: now, seen: now });
            return false;
        }
        this.stood.set(el, { time: was.time, since: was.since, seen: now });
        return now - was.since >= CLOCK.standMs;
    }
    seekingFor(track) {
        const el = track.element;
        if (!el || track.kind !== 'video')
            return undefined;
        const was = this.seeks.get(el);
        const standing = was !== undefined && was.since !== null && was.to !== undefined && !el.paused && Math.abs(el.currentTime - was.to) <= 0.05;
        if (!el.seeking && !standing) {
            if (was)
                was.since = null;
            return undefined;
        }
        const now = Date.now();
        const since = was?.since ?? now;
        this.seeks.set(el, { since, seen: now, to: was?.to });
        return now - since;
    }
    sourceOf(sid) {
        for (const t of this.tracks.values())
            if (t.sid === sid)
                return t.source;
        return undefined;
    }
    screensOut(elements, now, actions) {
        const later = this.clock.phase === 'starting' ? this.startsLater(elements, now, actions) : null;
        if (later)
            return later;
        const ofScreen = (e) => isScreen(this.sourceOf(e.id));
        const all = { elements, out: [] };
        if (this.clock.phase === 'starting' && elements.some(e => this.trackOf(e.id)?.waitingForSize))
            return all;
        const held = this.screenHeldSince;
        this.screenHeldSince = null;
        if (this.clock.phase === 'starting') {
            const camera = (e) => {
                const track = e.kind === 'video' && e.ranges.length > 0 ? this.trackOf(e.id) : undefined;
                return !!track && this.sendsNone(track, now);
            };
            const late = new Set(elements.filter((e) => !e.ranges.length && this.trackOf(e.id)?.partsMissing));
            let rest = elements.filter((e) => !late.has(e));
            const screens = rest.filter((e) => ofScreen(e) || camera(e));
            if (late.size === 0 && screens.length === 0)
                return all;
            const delay = this.startBehind();
            let at = startPoint(rest, this.edge, delay);
            if (screens.length) {
                const others = rest.filter((e) => !screens.includes(e));
                const alone = others.some((e) => e.kind === 'audio') ? startPoint(others, this.edge, delay) : null;
                if (alone !== null && (at === null || alone - at > CLOCK.startLate)) {
                    for (const e of screens)
                        late.add(e);
                    rest = others;
                    at = alone;
                }
            }
            if (late.size === 0 || (rest.length && at === null))
                return all;
            this.screenHeldSince = held ?? now;
            const microphoneOnly = this.edge === null && !rest.length && elements.every(e => e.kind === 'audio');
            const wait = microphoneOnly ? CHUNKS.microphoneStartMs : CHUNKS.screenStartMs;
            if (now - this.screenHeldSince >= wait)
                return { elements: rest, out: [...late] };
            return { elements: elements.map((e) => late.has(e) ? { ...e, ranges: [] } : e), out: [] };
        }
        const lead = leaderOf(elements);
        if (!lead)
            return all;
        const need = this.clock.phase === 'playing' ? CLOCK.lowWater : CLOCK.resume;
        const at = lead.currentTime;
        const starved = elements.filter((e) => aheadOf(e, at) < need);
        const beside = lead.kind === 'audio' && !starved.includes(lead);
        const unsent = this.unsent(elements, starved, at, now);
        const waits = (e) => {
            const track = this.trackOf(e.id);
            if (this.clock.phase === 'buffering')
                return this.keptStall;
            return track?.kind === 'video' && !this.speech() && now - (this.inSince.get(e.id) ?? 0) >= CHUNKS.waitsAfterMs && track.comes && this.reserve < CHUNKS.reserveMost && this.carries(track, now);
        };
        const out = starved.filter((e) => beside && ofScreen(e) && !waits(e) || unsent.includes(e));
        return { elements: elements.filter((e) => !out.includes(e)), out };
    }
    startsLater(elements, now, actions) {
        const begins = (e) => e.ranges[e.ranges.length - 1][0];
        const delay = this.startBehind(true);
        const want = this.edge === null ? null : this.edge - delay;
        const later = want === null ? [] : elements.filter((e) => e.kind === 'video' && e.ranges.length > 0 && begins(e) - want > CLOCK.startLate);
        for (const id of this.firstFrames.keys())
            if (!later.some((e) => e.id === id))
                this.firstFrames.delete(id);
        if (later.length === 0) {
            this.nearSince = null;
            return null;
        }
        for (const e of later) {
            const first = this.firstFrames.get(e.id);
            if (first?.sent && first.at === begins(e))
                continue;
            this.firstFrames.set(e.id, { at: begins(e), sent: true });
            actions.push({ type: 'seek', id: e.id, time: begins(e) + CHUNKS.firstIn });
        }
        const rest = elements.filter((e) => !later.includes(e));
        const at = rest.some((e) => e.kind === 'audio') ? startPoint(rest, this.edge, delay) : null;
        if (at !== null && want !== null && at - want <= CLOCK.startLate && Math.min(...later.map(begins)) - at > CLOCK.startLate) {
            this.nearSince = null;
            return { elements: rest, out: later };
        }
        this.nearSince ?? (this.nearSince = now);
        return now - this.nearSince < (delay + 1) * 1000 ? { elements: [], out: [] } : null;
    }
    unsent(elements, starved, at, now) {
        if (starved.length === 0)
            return [];
        const sounds = elements.some((e) => e.kind === 'audio');
        if (!elements.some((e) => (e.kind === 'audio' || !sounds) && aheadOf(e, at) >= CLOCK.resume))
            return [];
        return starved.filter((e) => {
            const past = e.ranges.some((r) => r[0] > at + aheadOf(e, at) && r[1] - r[0] >= CLOCK.lowWater);
            if (past || e.kind !== 'video')
                return past;
            const track = this.trackOf(e.id);
            if (track && track.silent(now) !== null)
                return this.sendsNone(track, now);
            return this.clock.stalledAt !== null && now - this.clock.stalledAt >= CHUNKS.unsentMs;
        });
    }
    sendsNone(track, now) {
        const come = [...this.tracks.values()].filter((t) => t !== track && t.silent(now) === false);
        return come.length > 0 && track.silent(now, Math.min(...come.map((t) => t.backAt))) === true;
    }
    trackOf(sid) {
        return [...this.tracks.values()].find((t) => t.sid === sid);
    }
    lagOf(source) {
        return isScreen(source) ? this.screenLag : 0;
    }
    screenRanOut(at, now) {
        this.screenOuts = [...this.screenOuts.filter((t) => now - t < CHUNKS.screenOutsMs), now];
        if (this.screenOuts.length < CHUNKS.screenOutsMost || this.screenLag >= CHUNKS.screenLagMost)
            return;
        this.screenStopped = at - this.screenLag;
        for (const t of this.tracks.values()) {
            if (t.source !== 'screen_audio' || !t.element || this.refused.has(t.sid))
                continue;
            t.element.pause();
            this.joining.set(t.sid, CLOCK.startAhead);
        }
    }
    screenGoesOn(plays) {
        if (this.screenStopped === null)
            return;
        const picture = this.views(true).find((v) => this.joining.has(v.id) && this.sourceOf(v.id) === 'screen');
        if (picture) {
            const lag = Math.max(this.screenLag, Math.min(CHUNKS.screenLagMost, plays - this.screenStopped));
            if (lag < CHUNKS.screenLagMost && aheadOf(picture, plays - (lag - this.screenLag)) < CLOCK.startAhead)
                return;
            this.screenLag = lag;
            this.log('chunks: the shared screen ran out again, ' + lag.toFixed(1) + ' s behind the sound from now on');
        }
        this.screenStopped = null;
    }
    comesShort(sid, now) {
        const track = this.trackOf(sid);
        const { rate, size } = this.newestRate(sid, now);
        if (rate === null || !size)
            return false;
        return rate < track.needs(track.target, now) * ABR.upMargin;
    }
    screenShort(now) {
        const short = [];
        for (const [sid, since] of this.outSince) {
            const track = this.trackOf(sid);
            if (!track || now - since < CHUNKS.outLookMs || this.hiddenSize.has(sid))
                continue;
            if (track.target >= track.variants.length - 1 || track.takesOf(track.target, now) === null || !this.comesShort(sid, now))
                continue;
            const later = now - since >= CHUNKS.keptOutMs;
            const comes = track.freshRate(now) ?? (later ? track.rateSince(since) : null);
            if (this.carries(track, now) && (comes === null || comes >= track.needs(track.target, now) * (later ? ABR.upMargin : 1)))
                continue;
            this.outSince.set(sid, now);
            this.log('chunks: ' + sid + ' still out, its parts too slow for what it takes now');
            short.push(sid);
        }
        return short;
    }
    newestRate(sid, now) {
        const track = this.trackOf(sid);
        const size = track?.variants[track.target];
        if (!track || !size)
            return { rate: null };
        const since = Math.max(now - CHUNKS.comingMs, track.sizedAt, this.picturesSince);
        return { rate: lowestRate(track.flowRate(since, now), track.rateSince(since, 1)), size };
    }
    startBehind(nearest = false) {
        if (!this.fromRoom)
            return (nearest ? this.leastDelay() : this.delay()) + this.reserve;
        const { at, held } = this.fromRoom;
        const age = this.edge === null ? 0.2 : (at - CHUNK_EPOCH_MS) / 1000 - this.edge;
        const elapsed = (Date.now() - at) / 1000;
        const since = age >= -Math.min(elapsed, 0.6) && age <= 0.6 ? age : 0.2;
        return Math.max(CHUNKS.delay, held - since);
    }
    delay() {
        return Math.max(this.leastDelay(), this.chosenBehind ?? 0);
    }
    leastDelay() {
        if (this.opts.delay !== undefined)
            return this.opts.delay;
        const fixed = [...this.tracks.values()].some((t) => t.kind === 'audio' && (t.source === 'screen_audio' || t.channels === 2));
        return fixed ? CHUNKS.delayFixed : CHUNKS.delay;
    }
    speech() {
        const sounds = [...this.tracks.values()].filter((t) => t.kind === 'audio');
        return sounds.length > 0 && sounds.every((t) => t.channels === 1 && t.source !== 'screen_audio');
    }
    tick() {
        if (this.stopped || this.failure)
            return;
        const now = Date.now();
        if (this.tooSlowUntil !== null && now >= this.tooSlowUntil) {
            this.tooSlowUntil = null;
            this.probeAt = null;
            this.picturesSince = now;
            this.backSince = now;
            if (this.pictures.length > 1)
                this.leadOnly = now;
            this.log('chunks: the picture tried again, after ' + Math.round(CHUNKS.tooSlowRetryMs / 1000) + ' s');
            this.readIndex();
        }
        else if (this.tooSlowUntil !== null && this.probeAt !== null && now >= this.probeAt && !this.hidden()) {
            void this.probe();
        }
        this.pollIndex(true);
        if (this.hidden())
            this.hiddenPictures();
        if (this.moves(now))
            return;
        const actions = [];
        const { elements, out: without } = this.screensOut(this.views(false), now, actions);
        if (!this.hasPlayed && this.clock.phase === 'starting' && !this.hidden() && !this.refused.size
            && without.some(v => this.trackOf(v.id)?.partsMissing && !elements.some(e => e.kind === v.kind))) {
            this.fail('track not started');
            return;
        }
        const unkept = this.clock.phase === 'buffering' && this.keptStall && without.length > 0;
        if (unkept)
            this.keepsNone();
        const lead = leaderOf(elements);
        const late = new Set();
        if (this.clock.phase === 'playing' && lead) {
            this.screenGoesOn(lead.currentTime);
            const switching = new Set([...this.tracks.values()].filter((t) => t.switching).map((t) => t.sid));
            for (const v of this.views(true)) {
                const needed = this.joining.get(v.id);
                if (needed === undefined)
                    continue;
                const first = this.firstFrames.get(v.id);
                if (first !== undefined) {
                    if (lead.currentTime < first.at) {
                        if (!first.sent && aheadOf(v, first.at) > CHUNKS.firstIn) {
                            actions.push({ type: 'seek', id: v.id, time: first.at + CHUNKS.firstIn });
                            first.sent = true;
                        }
                        this.lookAt(first.at - lead.currentTime);
                        continue;
                    }
                    this.firstFrames.delete(v.id);
                    this.joinSince.set(v.id, now);
                    this.joinFrom.set(v.id, now);
                }
                const stopped = this.screenStopped !== null && isScreen(this.sourceOf(v.id));
                if (!stopped && !switching.has(v.id) && aheadOf(v, lead.currentTime) >= needed) {
                    this.joining.delete(v.id);
                    this.joinSince.delete(v.id);
                    this.outSince.delete(v.id);
                    this.joinFrom.delete(v.id);
                    this.lateOnce.delete(v.id);
                    this.inSince.set(v.id, now);
                    if (v.kind === 'video')
                        this.backSince = null;
                    const drift = Math.abs(v.currentTime - lead.currentTime);
                    const near = first !== undefined && drift <= CLOCK.videoJump;
                    if (!near && !goesOnTo(v, lead.currentTime)) {
                        const runningAhead = needed < CLOCK.startAhead && !v.paused && v.seekingMs === undefined
                            && v.currentTime > lead.currentTime && drift <= CLOCK.audioJump
                            && aheadOf(v) >= CLOCK.lowWater + CHUNKS.switchIn;
                        const time = runningAhead ? Math.min(v.currentTime + CHUNKS.switchIn, lead.currentTime + CLOCK.audioJump) : lead.currentTime;
                        actions.push({ type: 'seek', id: v.id, time });
                    }
                    actions.push({ type: 'play', ids: [v.id] });
                    continue;
                }
                const since = this.joinSince.get(v.id);
                if (since !== undefined && now - since >= CHUNKS.joinWaitMs)
                    late.add(v.id);
            }
        }
        else if (this.clock.phase === 'starting') {
            this.joining.clear();
            this.joinSince.clear();
            this.outSince.clear();
            this.joinFrom.clear();
            this.screenStopped = null;
        }
        if (this.backSince !== null && now - this.backSince > CHUNKS.joinWaitMs * 3
            && ![...this.tracks.values()].some((t) => t.kind === 'video' && this.joining.has(t.sid)))
            this.backSince = null;
        const before = this.clock.phase;
        const out = new Set(lead ? elements.filter((e) => aheadOf(e, lead.currentTime) < CLOCK.lowWater).map((e) => e.id) : []);
        const ahead = new Map(lead && before === 'playing' ? elements.map((e) => [e.id, aheadOf(e, lead.currentTime)]) : []);
        const starting = before === 'starting';
        const delay = starting ? this.startBehind(this.firstFrames.size > 0) : this.delay();
        const reserve = starting || (before === 'buffering' && !this.keptStall) ? 0 : this.reserve;
        const r = step(this.clock, { now, elements, edge: this.edge, delay, reserve, toLive: this.toLive,
            startLate: this.fromRoom ? 0 : undefined, catchUp: this.speech(), chosen: this.chosenBehind !== null });
        this.toLive = false;
        if (r.jumped !== undefined && lead && this.edge !== null) {
            this.log('chunks: ' + (this.edge - lead.currentTime).toFixed(2) + ' s behind '
                + (r.recovered ? 'after its stalls, the connection holding' : 'with no stall') + ', on ' + r.jumped.toFixed(2) + ' s');
        }
        if (r.over !== undefined && lead) {
            this.log('chunks: a hole jumped at ' + lead.currentTime.toFixed(2) + ', on ' + r.over.toFixed(2) + ' s, ranges ' + rangesOf(elements, 3));
        }
        if (!!r.state.slowing !== !!this.clock.slowing && lead && this.edge !== null) {
            this.log('chunks: ' + (r.state.slowing ? 'slower for a longer buffer' : 'at its own speed again') + ', ' + (this.edge - lead.currentTime).toFixed(2) + ' s behind');
        }
        if (!!r.state.catching !== !!this.clock.catching && lead && this.edge !== null) {
            this.log('chunks: ' + (r.state.catching ? 'catching up' : 'caught up') + ', ' + (this.edge - lead.currentTime).toFixed(2) + ' s behind');
        }
        if (before === 'starting' && r.state.phase !== 'starting') {
            this.hasPlayed = true;
            this.fromRoom = null;
            const at = r.actions.find((a) => a.type === 'seek');
            this.log('chunks: started at ' + (at && at.type === 'seek' ? at.time.toFixed(2) : '?')
                + (r.state.held ? ', held ' + r.state.held + ' times for one that lagged' : '') + ', the edge '
                + (this.edge === null ? '?' : this.edge.toFixed(2)) + ', ranges ' + rangesOf(elements));
            elements.forEach((e) => this.inSince.set(e.id, now));
            if (elements.some((e) => e.kind === 'video'))
                this.backSince = null;
        }
        const short = new Set();
        let ranOut = null;
        if (r.state.phase !== 'starting') {
            for (const v of without) {
                if (v.kind === 'video' && before === 'playing' && isScreen(this.sourceOf(v.id)) && this.comesShort(v.id, now))
                    short.add(v.id);
                actions.push({ type: 'pause', ids: [v.id] });
                this.joining.set(v.id, CLOCK.startAhead);
                const continues = v.kind === 'audio' ? ', the stream without it' : ', the sound without it';
                this.log('chunks: ' + v.id + (before === 'starting' ? (this.firstFrames.has(v.id) ? ' stands on its first frame' : ' not there yet') : ' ran out' + (short.has(v.id) ? ', its parts too slow' : '')) + continues);
                if (v.kind !== 'video')
                    continue;
                if (isScreen(this.sourceOf(v.id)) && before === 'playing' && !short.has(v.id) && lead && lead.kind === 'audio' && !isScreen(this.sourceOf(lead.id)))
                    ranOut = v.currentTime;
                this.joinSince.set(v.id, now);
                this.joinFrom.set(v.id, this.joinFrom.get(v.id) ?? now);
                if (before === 'playing' || unkept)
                    this.outSince.set(v.id, now);
            }
        }
        const still = r.state.phase !== 'starting' && before === 'playing' ? this.screenShort(now) : [];
        const room = still.length === 0 && this.reserve < CHUNKS.reserveMost;
        still.forEach((sid) => short.add(sid));
        const filling = before === 'buffering' && this.keptStall && lead && elements.every((v) => aheadOf(v, lead.currentTime) >= CLOCK.resume);
        if (before === 'playing' && r.state.phase === 'buffering') {
            this.lastStallAt = now;
            if (!this.hidden())
                this.shownStallAt = now;
            this.log('chunks: stalled, ran out: ' + [...out].join(' '));
            this.keptStall = this.sizes(new Set([...out, ...short]), now, undefined, undefined, room) && room;
            if (this.keptStall)
                this.longer(now);
        }
        else if (short.size > 0) {
            if (this.sizes(short, now, undefined, ahead, room) && room)
                this.longer(now);
        }
        else if (before === 'buffering' && r.state.phase === 'buffering' && !filling && !this.hidden() && this.stallGoesOn(now)) {
        }
        else if (late.size > 0 && r.state.phase === 'playing' && lead) {
            this.joinsLate(late, now, lead.currentTime);
        }
        else {
            this.sizes(new Set(), now, undefined, r.state.phase === 'playing' ? ahead : undefined);
        }
        this.eases(now, ahead);
        this.clock = r.state;
        if (r.state.phase !== 'starting')
            this.movingSince = null;
        if (this.neverOpens(now))
            return;
        if (r.state.phase === 'playing' || this.waiting || elements.length === 0) {
            this.stuckSince = null;
        }
        else {
            this.stuckSince ?? (this.stuckSince = now);
            if (now - this.stuckSince > CHUNKS.stuckMs) {
                this.fail('stuck ' + Math.round((now - this.stuckSince) / 1000) + ' s ' + r.state.phase);
                return;
            }
        }
        this.apply([...actions, ...r.actions]);
        if (ranOut !== null)
            this.screenRanOut(ranOut, now);
        this.report();
    }
    neverOpens(now) {
        const waits = this.clock.phase === 'starting' && !this.hidden() && [...this.tracks.values()].some((t) => t.unopened);
        if (!waits)
            this.unopenedSince = null;
        else if (this.unopenedSince === null || now - this.unopenedSeen > CHUNKS.openLookMs)
            this.unopenedSince = now;
        this.unopenedSeen = now;
        if (this.unopenedSince === null || now - this.unopenedSince <= CHUNKS.openMs)
            return false;
        this.fail('not opened ' + Math.round((now - this.unopenedSince) / 1000) + ' s');
        return true;
    }
    lookAt(inS) {
        if (this.firstTimer !== null || inS * 1000 >= CHUNKS.tickMs)
            return;
        this.firstTimer = setTimeout(() => {
            this.firstTimer = null;
            this.tick();
        }, inS * 1000 + 5);
    }
    apply(actions) {
        const byId = new Map([...this.tracks.values()].map((t) => [t.sid, t]));
        for (const a of actions) {
            if (a.type === 'play' || a.type === 'pause') {
                for (const id of a.ids) {
                    const el = byId.get(id)?.element;
                    if (!el)
                        continue;
                    if (a.type === 'pause') {
                        el.pause();
                        continue;
                    }
                    const at = this.switchedInPlace.get(el);
                    if (at !== undefined) {
                        this.switchedInPlace.delete(el);
                        el.currentTime = at;
                    }
                    el.play().then(() => {
                        if (byId.get(id)?.kind === 'video') {
                            if (byId.get(id)?.element === el)
                                this.refusedPictures.delete(id);
                            return;
                        }
                        if (!this.audioBlocked || byId.get(id)?.kind !== 'audio' || el.muted || this.refused.has(id))
                            return;
                        this.log('chunks: a sound plays, refused no more');
                        this.startAudio();
                    }).catch((e) => {
                        if (e?.name !== 'NotAllowedError' || this.stopped || byId.get(id)?.element !== el)
                            return;
                        if (byId.get(id)?.kind === 'video')
                            this.refusedPictures.add(id);
                        if (byId.get(id)?.kind !== 'audio' || this.refused.has(id))
                            return;
                        this.refused.add(id);
                        if (!this.audioBlocked) {
                            this.audioBlocked = true;
                            this.log('chunks: sound refused until a click, the picture leads');
                        }
                        this.report();
                        this.soon();
                    });
                }
                continue;
            }
            const track = byId.get(a.id);
            const el = track?.element;
            if (!el)
                continue;
            if (a.type === 'seek') {
                this.switchedInPlace.delete(el);
                const to = a.time - this.lagOf(track.source);
                el.currentTime = to;
                if (this.unlocking.has(el))
                    this.unlocking.set(el, to);
                this.seeks.set(el, { since: Date.now(), seen: Date.now(), to: el.currentTime });
            }
            else if (a.type === 'rate') {
                if (track.kind === 'video') {
                    if (a.rate >= STILL.from)
                        cover(el);
                    else if (a.rate <= STILL.until)
                        uncover(el);
                }
                if (el.playbackRate === a.rate)
                    continue;
                const p = el;
                if (p.preservesPitch === false)
                    p.preservesPitch = true;
                if (p.webkitPreservesPitch === false)
                    p.webkitPreservesPitch = true;
                el.playbackRate = a.rate;
            }
        }
    }
    look() {
        const views = this.views(false);
        const lead = leaderOf(views);
        let video = null;
        let audio = null;
        const videos = [], sounds = [];
        const owner = this.owners();
        for (const t of this.tracks.values()) {
            const el = t.element;
            if (!el)
                continue;
            const of = { track: t.track, from: owner.get(t.track) ?? '', screen: isScreen(t.source) };
            if (t.kind === 'video') {
                const v = el;
                const quality = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
                const froze = t.freezeTotals();
                const one = {
                    codec: t.codec, width: v.videoWidth, height: v.videoHeight, bytes: t.received,
                    frames: quality?.totalVideoFrames ?? 0, dropped: quality?.droppedVideoFrames ?? 0,
                    sizes: t.variants.map((s) => ({ width: s.width, height: s.height })), size: t.size,
                    freezes: froze.freezes, frozenMs: froze.freezeMs
                };
                videos.push({ ...one, ...of });
                if (!video || one.width * one.height > video.width * video.height)
                    video = one;
            }
            else {
                const one = { codec: t.codec, bytes: t.received, channels: t.channels };
                sounds.push({ ...one, ...of });
                audio ?? (audio = one);
            }
        }
        const ahead = lead ? Math.min(...views.map((v) => aheadOf(v, lead.currentTime))) : 0;
        return {
            origin: new URL(this.base).host,
            playing: !this.failure && !this.waiting && this.clock.phase === 'playing',
            behind: this.behindOf(lead),
            ahead: Math.max(0, ahead),
            rttMs: this.lastRttMs,
            video, audio, videos, sounds
        };
    }
    owners() {
        const owner = new Map();
        for (const p of this.people) {
            for (const t of [p.camera, p.mic, p.screen, p.screenAudio])
                if (t)
                    owner.set(t.track, p.identity);
        }
        return owner;
    }
    played(now = Date.now()) {
        const prev = this.reported;
        const span = Math.max(1, now - prev.at);
        const look = this.look();
        const stalledMs = this.clock.stalledMs + (this.clock.stalledAt !== null ? now - this.clock.stalledAt : 0);
        let requests = this.indexAsked, bytes = 0, speed = 0, rate = 1;
        const errors = { ...this.indexRefused };
        const tracks = [];
        const next = { at: now, stalls: this.clock.stalls, stalledMs, bytes: new Map(), dropped: new Map() };
        const owner = this.owners();
        for (const t of this.tracks.values()) {
            const took = t.taken();
            requests += took.requests;
            for (const [status, n] of Object.entries(took.errors))
                errors[status] = (errors[status] ?? 0) + n;
            const got = Math.max(0, t.received - (prev.bytes.get(t.track) ?? 0));
            next.bytes.set(t.track, t.received);
            bytes += got;
            if (t.measured)
                speed = Math.max(speed, t.measured);
            if (tracks.length >= PLAYED_TRACKS_MAX)
                continue;
            const out = {
                from: owner.get(t.track) ?? '', sid: t.track, kind: t.kind, source: t.source,
                kbps: Math.round(got * 8 / span),
            };
            if (t.codec)
                out.codec = t.codec;
            const el = t.element;
            if (el && !el.paused && el.playbackRate > rate && !this.clock.chases?.[t.sid])
                rate = el.playbackRate;
            if (t.kind === 'video') {
                const v = el;
                const height = !this.hiddenSize.has(t.sid) ? v?.videoHeight : this.suspended.has(t.sid) ? 0 : t.variants[t.size]?.height;
                if (height)
                    out.height = height;
                if (t.variants.length)
                    out.heights = t.variants.map((s) => s.height);
                const quality = v && typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
                if (quality) {
                    next.dropped.set(t.track, quality.droppedVideoFrames);
                    const dropped = quality.droppedVideoFrames - (prev.dropped.get(t.track) ?? 0);
                    if (dropped > 0)
                        out.dropped = dropped;
                }
                if (took.frames) {
                    out.fps = Math.round(took.frames.frames * 10000 / span) / 10;
                    if (took.frames.freezes) {
                        out.freezes = took.frames.freezes;
                        out.freezeMs = took.frames.freezeMs;
                    }
                    if (took.frames.hiddenMs)
                        out.hiddenMs = took.frames.hiddenMs;
                }
            }
            else if (t.channels)
                out.channels = t.channels;
            tracks.push(out);
        }
        const stalls = Math.max(0, this.clock.stalls - prev.stalls);
        const report = {
            span,
            node: look.origin,
            origin: this.link.origin ?? 'mesh',
            behindMs: look.behind === null ? null : Math.round(look.behind * 1000),
            aheadMs: Math.round(look.ahead * 1000),
            stalls,
            stalledMs: Math.max(0, Math.round(stalledMs - prev.stalledMs)),
            kbps: Math.round(bytes * 8 / span),
            requests,
            tracks,
        };
        if (speed > 0)
            report.speedKbps = Math.round(speed / 1000);
        if (this.rttMs !== null)
            report.rttMs = this.rttMs;
        if (Object.keys(errors).length)
            report.errors = errors;
        if (rate > 1)
            report.rate = Math.round(rate * 100) / 100;
        report.quality = qualityOf({ ...report, behindMs: this.pastChosen(report.behindMs) }, this.failure !== null || (this.stuckSince !== null && now - this.stuckSince >= CHUNKS.lostAfterMs), this.tooSlowUntil !== null || this.leadOnly !== null);
        this.reported = next;
        this.indexAsked = 0;
        this.indexRefused = {};
        this.rttMs = null;
        return report;
    }
    connectionOf(now, behind) {
        let kbps = 0, speedKbps;
        for (const t of this.tracks.values()) {
            const loads = t.kind === 'video' && t.size >= 0 ? t.variants[t.size] : undefined;
            if (!loads)
                continue;
            kbps += loads.bandwidth / 1100;
            if (t.measured)
                speedKbps = Math.max(speedKbps ?? 0, t.measured / 1000);
        }
        const quality = qualityOf({
            stalls: this.shownStallAt > 0 && now - this.shownStallAt < CHUNKS.poorAfterStallMs ? 1 : 0,
            behindMs: this.pastChosen(behind === null ? null : behind * 1000),
            speedKbps,
            kbps,
        }, this.failure !== null || (this.stuckSince !== null && now - this.stuckSince >= CHUNKS.lostAfterMs), this.tooSlowUntil !== null || this.leadOnly !== null);
        return quality === 'excellent' || quality === 'good' ? 'good' : quality;
    }
    pastChosen(behindMs) {
        return behindMs === null ? null : behindMs - (this.delay() - this.leastDelay()) * 1000;
    }
    reconnecting() {
        if (this.failure || this.clock.phase !== 'buffering')
            this.reconnectStall = false;
        else if (this.indexFailingSince !== null)
            this.reconnectStall = true;
        return this.reconnectStall;
    }
    joinsLong(now) {
        if (this.clock.phase !== 'playing' || this.hidden())
            return false;
        if (this.views(false).some((v) => v.kind === 'video'))
            return false;
        for (const track of this.tracks.values()) {
            if (track.kind !== 'video' || !this.joining.has(track.sid) || this.firstFrames.has(track.sid))
                continue;
            const from = this.joinFrom.get(track.sid) ?? this.joinSince.get(track.sid);
            if (from !== undefined && now - from >= CHUNKS.comingAfterMs)
                return true;
        }
        return false;
    }
    report() {
        const lead = leaderOf(this.views(false));
        const heights = {};
        for (const t of this.tracks.values())
            if (t.kind === 'video' && t.size >= 0 && t.variants[t.size])
                heights[t.track] = t.variants[t.size].height;
        const behind = this.behindOf(lead);
        const moving = this.movingSince !== null && this.clock.phase === 'starting';
        const status = {
            phase: this.failure ? 'failed' : this.waiting ? 'waiting' : moving ? 'playing' : this.clock.phase,
            nobody: !this.failure && this.waiting && this.nobodySince !== null && Date.now() - this.nobodySince >= CHUNKS.nobodyMs,
            failed: this.failure,
            behind,
            moving,
            stalls: this.clock.stalls,
            stalledMs: this.clock.stalledMs,
            audioBlocked: this.audioBlocked,
            tooSlow: this.tooSlowUntil !== null,
            pictureComing: this.tooSlowUntil === null && (this.backSince !== null || this.joinsLong(Date.now())),
            heights,
            connection: this.connectionOf(Date.now(), behind),
            reconnecting: this.reconnecting(),
        };
        const key = JSON.stringify({ ...status, behind: status.behind === null ? null : Math.round(status.behind * 10) / 10 });
        if (key === this.lastStatus)
            return;
        this.lastStatus = key;
        this.opts.status(status);
    }
}
const personKey = (p) => [p.identity, p.name, p.role, p.avatar, p.camera?.track ?? null, p.mic?.track ?? null,
    p.screen?.track ?? null, p.screenAudio?.track ?? null, p.micMuted, p.speaking];
const rangesOf = (elements, most = Infinity) => elements.map((e) => e.kind[0] + ' '
    + e.ranges.slice(-most).map(([from, to]) => from.toFixed(2) + '-' + to.toFixed(2)).join(',')).join(' | ');
const densityOf = (source) => source === 'screen' ? CHUNKS.maxScreenDensity : CHUNKS.maxDensity;
