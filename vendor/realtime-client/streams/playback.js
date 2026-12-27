import { chosenMaxSide } from "./protocol.js";
import { ROOM_VIDEO_MS } from "./viewer-delay.js";
import { selectedPair } from "../calls/pair.js";
const STALL_MS = 1000;
const TOO_SLOW_MS = 5000;
const TOO_SLOW_LOSS = 0.2;
const TOO_SLOW_PACKETS = 30;
const TOO_SLOW_SOUND = 0.05;
const SAMPLE_MS = 1000;
const FIRST_FRAME_SAMPLE_MS = 250;
const EVENTS_KEPT = 30;
const MOVING_SPAN_MS = 10000;
const MOVING_FPS = 5;
const MOVING_SCREEN_FPS = 20;
const ACTIVE_MS = 5000;
const SIZE_CHANGE_MS = 1500;
const CHUNK_RATE_MS = 3000;
export const num = (v) => Number(v) || 0;
const QUALITIES = ['low', 'medium', 'high'];
export function codecName(codec) {
    if (!codec)
        return null;
    if (/^(avc1|avc3)/.test(codec))
        return 'H264';
    if (/^vp09/.test(codec))
        return 'VP9';
    if (/^vp8/.test(codec))
        return 'VP8';
    if (/^av01/.test(codec))
        return 'AV1';
    return codec;
}
export function chunkLayers(sizes) {
    const named = Math.min(sizes.length, QUALITIES.length);
    const out = [];
    for (let k = 0; k < named; k++) {
        const size = sizes[sizes.length - named + k];
        out.push({ quality: QUALITIES[named - 1 - k], width: size.width, height: size.height });
    }
    return out;
}
export function chunkLayerAt(size, sizes) {
    return size - (sizes.length - Math.min(sizes.length, QUALITIES.length));
}
export function chunkChoice(choice, sizes) {
    const layers = chunkLayers(sizes);
    const at = layers.findIndex((l) => l.quality === chosenLayer(choice, layers));
    return sizes.length - layers.length + Math.max(0, at);
}
export function layersOf(publication) {
    const layers = publication?.trackInfo?.layers ?? [];
    const out = [];
    for (const layer of layers) {
        const quality = QUALITIES[num(layer.quality)];
        if (!quality || out.some((l) => l.quality === quality))
            continue;
        const kbps = Math.round(num(layer.bitrate) / 1000);
        out.push({ quality, width: num(layer.width), height: num(layer.height), ...(kbps > 0 ? { kbps } : {}) });
    }
    return out.sort((a, b) => QUALITIES.indexOf(b.quality) - QUALITIES.indexOf(a.quality));
}
export function choosableLayers(layers) {
    const side = (l) => Math.min(l.width, l.height);
    const most = chosenMaxSide(layers.map(side));
    return layers.filter((l) => l.height === 0 || side(l) <= most);
}
export function chosenLayer(choice, layers) {
    const asked = layers.find((l) => l.quality === choice);
    const allowed = choosableLayers(layers);
    if (!asked || allowed.includes(asked))
        return choice;
    return allowed[0]?.quality ?? choice;
}
function layerAt(height, layers) {
    const sized = layers.filter((l) => l.height > 0);
    if (height <= 0 || sized.length === 0)
        return null;
    return sized.reduce((best, l) => Math.abs(l.height - height) < Math.abs(best.height - height) ? l : best).quality;
}
const screenFirst = (videos) => videos.sort((a, b) => Number(b.source === 'screen') - Number(a.source === 'screen'));
const screenLast = (sounds) => sounds.sort((a, b) => Number(a.source === 'screen') - Number(b.source === 'screen'));
export class PlaybackMonitor {
    constructor(onStalled, now = Date.now) {
        this.onStalled = onStalled;
        this.now = now;
        this.events = [];
        this.session = { startupMs: null, watchedMs: 0, stalls: 0, stalledMs: 0, reconnects: 0, rejoins: 0, errors: 0 };
        this.room = null;
        this.server = null;
        this.timer = null;
        this.sampling = false;
        this.before = new WeakMap();
        this.motion = new WeakMap();
        this.video = null;
        this.audio = null;
        this.videos = [];
        this.sounds = [];
        this.transport = null;
        this.chunkSource = null;
        this.chunkBefore = [];
        this.chunkFrozen = { freezes: 0, frozenMs: 0 };
        this.chunks = null;
        this.joiningAt = null;
        this.joinedAt = null;
        this.initialHold = 0;
        this.lastFrames = -1;
        this.progressAt = null;
        this.stalledSince = null;
        this.slow = null;
        this.onTooSlow = null;
        this.onLook = null;
        this.onNote = null;
    }
    note(kind, detail) {
        const event = { at: this.now(), kind, ...(detail ? { detail } : {}) };
        this.events.push(event);
        if (this.events.length > EVENTS_KEPT)
            this.events.splice(0, this.events.length - EVENTS_KEPT);
        if (kind === 'error')
            this.session.errors++;
        if (kind === 'reconnecting')
            this.session.reconnects++;
        if (kind === 'rejoined')
            this.session.rejoins++;
        this.onNote?.(event);
    }
    joining() {
        if (this.joiningAt === null && this.session.startupMs === null)
            this.joiningAt = this.now();
        this.note('joining');
    }
    begin(room, url, holdMs = 0) {
        this.end();
        this.room = room;
        const info = room.engine?.latestJoinResponse?.serverInfo;
        const text = (v) => typeof v === 'string' && v !== '' ? v : null;
        this.server = { url, node: text(info?.nodeId), region: text(info?.region), version: text(info?.version) };
        this.joinedAt = this.now();
        this.initialHold = Math.min(ROOM_VIDEO_MS, holdMs);
        this.progressAt = null;
        this.lastFrames = -1;
        this.slow = null;
        this.chunks = null;
        this.note('joined', url);
        this.schedule();
    }
    beginChunks(look) {
        this.end();
        this.chunkSource = look;
        this.chunkBefore = [];
        this.chunkFrozen = { freezes: 0, frozenMs: 0 };
        this.video = null;
        this.audio = null;
        this.videos = [];
        this.sounds = [];
        const origin = look().origin;
        this.server = { url: 'https://' + origin, node: origin, region: null, version: null };
        this.transport = { protocol: 'https', relayed: false, relayProtocol: null, rttMs: null };
        this.chunks = { origin, behindMs: null, aheadMs: 0 };
        this.joinedAt = this.now();
        this.note('joined', 'chunks ' + origin);
        this.schedule();
    }
    stalled(stalled) {
        if (!stalled) {
            this.resume();
            return;
        }
        if (this.stalledSince !== null)
            return;
        this.stalledSince = this.now();
        this.note('stalled');
        this.onStalled(true);
    }
    end() {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        if (this.joinedAt !== null)
            this.session.watchedMs += this.now() - this.joinedAt;
        this.joinedAt = null;
        this.room = null;
        this.chunkSource = null;
        this.resume();
        this.progressAt = null;
        this.slow = null;
    }
    snapshot() {
        const watching = this.joinedAt !== null ? this.now() - this.joinedAt : 0;
        const stalling = this.stalledSince !== null ? this.now() - this.stalledSince : 0;
        return {
            at: this.now(),
            server: this.server,
            video: this.video,
            audio: this.audio,
            videos: this.videos,
            sounds: this.sounds,
            transport: this.transport,
            chunks: this.chunks,
            session: { ...this.session, watchedMs: this.session.watchedMs + watching, stalledMs: this.session.stalledMs + stalling },
            events: [...this.events]
        };
    }
    sampleChunks(look) {
        const at = this.now();
        const v = look.video, a = look.audio;
        const tracks = new Map([['video', { bytes: v?.bytes ?? 0, frames: v?.frames ?? 0 }], ['audio', { bytes: a?.bytes ?? 0, frames: 0 }]]);
        for (const t of look.videos ?? [])
            tracks.set(t.track, { bytes: t.bytes, frames: t.frames });
        for (const t of look.sounds ?? [])
            tracks.set(t.track, { bytes: t.bytes, frames: 0 });
        this.chunkBefore.push({ at, tracks });
        while (this.chunkBefore.length > 2 && at - this.chunkBefore[1].at >= CHUNK_RATE_MS)
            this.chunkBefore.shift();
        const rates = (track, bytes, frames = 0) => {
            const first = this.chunkBefore.find((b) => b.tracks.has(track));
            const then = first?.tracks.get(track), seconds = first ? (at - first.at) / 1000 : 0;
            const each = (now, was, unit) => seconds > 0 ? Math.max(0, Math.round((now - was) / seconds / unit)) : 0;
            return { kbps: each(bytes * 8, (then?.bytes ?? 0) * 8, 1000), fps: each(frames, then?.frames ?? 0, 1) };
        };
        const aheadMs = Math.round(look.ahead * 1000);
        const picture = (p, track) => {
            const layers = chunkLayers(p.sizes), { kbps, fps } = rates(track, p.bytes, p.frames);
            return {
                codec: codecName(p.codec), width: p.width, height: p.height, fps, kbps,
                layer: layers[chunkLayerAt(p.size, p.sizes)]?.quality ?? null, layers,
                lossPct: 0, jitterMs: 0, bufferMs: aheadMs,
                dropped: p.dropped, freezes: p.freezes, frozenMs: p.frozenMs, nacks: 0, plis: 0, decoder: null, hardware: null
            };
        };
        const sound = (s, track) => ({ codec: codecName(s.codec), kbps: rates(track, s.bytes).kbps, lossPct: 0, jitterMs: 0, bufferMs: aheadMs, concealedPct: 0 });
        this.video = v ? picture(v, 'video') : null;
        this.audio = a ? sound(a, 'audio') : null;
        this.videos = screenFirst((look.videos ?? []).map((p) => ({ ...picture(p, p.track), from: p.from, source: p.screen ? 'screen' : 'camera' })));
        this.sounds = screenLast((look.sounds ?? []).map((s) => ({ ...sound(s, s.track), from: s.from, source: s.screen ? 'screen' : 'microphone' })));
        this.server = { url: 'https://' + look.origin, node: look.origin, region: null, version: null };
        if (this.transport)
            this.transport = { ...this.transport, rttMs: look.rttMs };
        this.chunks = { origin: look.origin, behindMs: look.behind === null ? null : Math.round(look.behind * 1000), aheadMs };
        const shows = v ? v.frames > 0 : look.playing;
        if (shows && this.session.startupMs === null && this.joiningAt !== null) {
            this.session.startupMs = at - this.joiningAt;
            this.joiningAt = null;
            this.note('first-frame', String(this.session.startupMs));
        }
        const froze = v ? { freezes: Math.max(0, v.freezes - this.chunkFrozen.freezes), frozenMs: Math.max(0, v.frozenMs - this.chunkFrozen.frozenMs) } : { freezes: 0, frozenMs: 0 };
        this.chunkFrozen = v ? { freezes: v.freezes, frozenMs: v.frozenMs } : { freezes: 0, frozenMs: 0 };
        this.onLook?.({
            at, chunks: true, watching: look.playing, freezes: froze.freezes, frozenMs: froze.frozenMs, sizeFreezes: 0, sizeFrozenMs: 0, lost: 0, got: 0, nacks: 0,
            height: v?.height ?? 0, sound: { samples: 0, madeUp: 0, stretched: 0 }
        });
    }
    schedule() {
        if (this.timer)
            clearTimeout(this.timer);
        const delay = this.session.startupMs === null && this.joiningAt !== null ? FIRST_FRAME_SAMPLE_MS : SAMPLE_MS;
        this.timer = setTimeout(() => {
            this.timer = null;
            const source = this.chunkSource;
            if (source) {
                try {
                    this.sampleChunks(source());
                }
                catch { }
                if (this.chunkSource === source)
                    this.schedule();
                return;
            }
            const room = this.room;
            if (!room || this.sampling)
                return;
            this.sampling = true;
            void this.sample(room).catch(() => { }).finally(() => {
                this.sampling = false;
                if (this.room === room)
                    this.schedule();
            });
        }, delay);
    }
    async sample(room) {
        const at = this.now();
        let main = null;
        let sound = null;
        const videos = [], sounds = [];
        let transport = null;
        const local = room.localParticipant;
        const around = { concealed: 0, samples: 0, mine: String(local?.connectionQuality ?? '') };
        const sight = globalThis.document?.visibilityState !== 'hidden';
        const look = { watching: false, freezes: 0, frozenMs: 0, sizeFreezes: 0, sizeFrozenMs: 0, lost: 0, got: 0, nacks: 0 };
        const heard = { samples: 0, madeUp: 0, stretched: 0 };
        for (const [from, participant] of room.remoteParticipants) {
            const sender = String(participant.connectionQuality ?? '');
            for (const publication of participant.trackPublications.values()) {
                const remote = publication;
                const track = remote.track;
                if (!track?.getRTCStatsReport || remote.isSubscribed === false)
                    continue;
                const report = await track.getRTCStatsReport().catch(() => undefined);
                if (!report || this.room !== room)
                    continue;
                const stats = new Map();
                report.forEach((s) => { if (s.id)
                    stats.set(s.id, s); });
                const inbound = [...stats.values()].find((s) => s.type === 'inbound-rtp');
                if (!inbound)
                    continue;
                transport ?? (transport = transportOf(stats));
                const before = this.before.get(track);
                const now = this.read(inbound, at);
                this.before.set(track, now);
                const seconds = before ? (at - before.at) / 1000 : 0;
                const delta = (key) => before ? now[key] - before[key] : 0;
                const kbps = seconds > 0 ? Math.max(0, Math.round(delta('bytes') * 8 / seconds / 1000)) : 0;
                const lost = delta('lost'), got = delta('received');
                look.lost += Math.max(0, lost);
                look.got += Math.max(0, got);
                const lossPct = lost > 0 && lost + got > 0 ? Math.round(lost / (lost + got) * 1000) / 10 : 0;
                const emitted = delta('emitted');
                const bufferMs = emitted > 0 ? Math.round(delta('bufferDelay') / emitted * 1000) : 0;
                const codec = typeof inbound.codecId === 'string' ? stats.get(inbound.codecId) : undefined;
                const codecName = typeof codec?.mimeType === 'string' ? codec.mimeType.replace(/^(video|audio)\//, '') : null;
                if (publication.kind === 'video') {
                    const width = num(inbound.frameWidth), height = num(inbound.frameHeight);
                    const layers = layersOf(publication);
                    const fps = num(inbound.framesPerSecond) || (seconds > 0 ? Math.round(delta('frames') / seconds) : 0);
                    const video = {
                        codec: codecName, width, height, fps, kbps,
                        layer: layerAt(height, layers), layers,
                        lossPct, jitterMs: Math.round(num(inbound.jitter) * 1000), bufferMs,
                        dropped: num(inbound.framesDropped), freezes: num(inbound.freezeCount), frozenMs: Math.round(num(inbound.totalFreezesDuration) * 1000),
                        nacks: num(inbound.nackCount), plis: num(inbound.pliCount),
                        decoder: typeof inbound.decoderImplementation === 'string' ? inbound.decoderImplementation : null,
                        hardware: typeof inbound.powerEfficientDecoder === 'boolean' ? inbound.powerEfficientDecoder : null
                    };
                    if (!publication.isMuted)
                        videos.push({ ...video, from, source: String(publication.source) === 'screen_share' ? 'screen' : 'camera' });
                    const should = !publication.isMuted && remote.isEnabled !== false && String(publication.source) !== 'screen_share';
                    const paused = track.streamState === 'paused';
                    if (!main || width * height > main.video.width * main.video.height)
                        main = { video, frames: now.frames, should, lost, got, paused, sender };
                    look.nacks += Math.max(0, delta('nacks'));
                    const active = sight && !publication.isMuted && remote.isEnabled !== false && !paused;
                    const counts = this.moving(track, at, now.frames, active, String(publication.source) === 'screen_share');
                    const resized = this.resized(track, at, height);
                    if (counts) {
                        look.watching = true;
                        const freezes = Math.max(0, delta('freezes')), frozenMs = Math.max(0, Math.round(delta('frozen') * 1000));
                        if (resized) {
                            look.sizeFreezes += freezes;
                            look.sizeFrozenMs += frozenMs;
                        }
                        else {
                            look.freezes += freezes;
                            look.frozenMs += frozenMs;
                        }
                    }
                }
                else if (publication.kind === 'audio') {
                    const samples = delta('samples');
                    around.concealed += delta('concealed');
                    around.samples += samples;
                    const stretched = Math.max(0, delta('stretched'));
                    heard.samples += Math.max(0, samples);
                    heard.madeUp += Math.max(0, delta('concealed') - delta('silent'));
                    heard.stretched += stretched;
                    sound = {
                        codec: codecName, kbps, lossPct, jitterMs: Math.round(num(inbound.jitter) * 1000), bufferMs,
                        concealedPct: samples > 0 ? Math.round(delta('concealed') / samples * 1000) / 10 : 0,
                        stretchedPct: samples > 0 ? Math.round(stretched / samples * 1000) / 10 : 0
                    };
                    sounds.push({ ...sound, from, source: String(publication.source) === 'screen_share_audio' ? 'screen' : 'microphone' });
                }
            }
        }
        if (this.room !== room)
            return;
        this.video = main?.video ?? null;
        this.audio = sound;
        this.videos = screenFirst(videos);
        this.sounds = screenLast(sounds);
        this.transport = transport;
        this.follow(main, at, around);
        this.onLook?.({ at, ...look, height: main?.video.height ?? 0, sound: heard });
    }
    resized(track, at, height) {
        const motion = this.motion.get(track);
        if (!motion)
            return false;
        if (height > 0) {
            if (motion.height > 0 && height !== motion.height)
                motion.resizedAt = at;
            motion.height = height;
        }
        return motion.resizedAt !== null && at - motion.resizedAt < SIZE_CHANGE_MS;
    }
    moving(track, at, frames, active, screen) {
        const motion = this.motion.get(track) ?? { frames: [], activeSince: null, height: 0, resizedAt: null };
        this.motion.set(track, motion);
        motion.activeSince = active ? motion.activeSince ?? at : null;
        motion.frames.push({ at, frames });
        while (motion.frames.length > 2 && at - motion.frames[1].at >= MOVING_SPAN_MS)
            motion.frames.shift();
        if (motion.activeSince === null || at - motion.activeSince < ACTIVE_MS)
            return false;
        const first = motion.frames[0];
        if (at - first.at < MOVING_SPAN_MS / 2)
            return false;
        return (frames - first.frames) / (at - first.at) * 1000 >= (screen ? MOVING_SCREEN_FPS : MOVING_FPS);
    }
    follow(main, at, around = { concealed: 0, samples: 0, mine: '' }) {
        if (!main) {
            this.progressAt = null;
            this.slow = null;
            this.resume();
            return;
        }
        this.followSlow(main, at, around);
        if (main.frames === 0)
            return;
        if (this.lastFrames < 0 && main.should && main.frames <= 2 && this.initialHold >= STALL_MS) {
            this.progressAt ?? (this.progressAt = at);
            if (at - this.progressAt < this.initialHold)
                return;
        }
        if (this.session.startupMs === null && this.joiningAt !== null) {
            this.session.startupMs = at - this.joiningAt;
            this.joiningAt = null;
            this.note('first-frame', String(this.session.startupMs));
        }
        const sight = globalThis.document?.visibilityState !== 'hidden';
        const last = this.lastFrames;
        this.lastFrames = main.frames;
        if (main.frames !== last || !main.should || !sight) {
            this.progressAt = at;
            this.resume();
            return;
        }
        this.progressAt ?? (this.progressAt = at);
        if (this.stalledSince === null && at - this.progressAt >= STALL_MS) {
            this.stalledSince = this.progressAt;
            this.note('stalled');
            this.onStalled(true);
        }
    }
    followSlow(main, at, around) {
        const sight = globalThis.document?.visibilityState !== 'hidden';
        const moving = main.frames > 0 && main.frames !== this.lastFrames;
        if (moving || !main.should || !sight) {
            this.slow = null;
            return;
        }
        const slow = this.slow ?? (this.slow = { since: at, lost: 0, got: 0, concealed: 0, samples: 0, said: false });
        slow.lost += main.lost;
        slow.got += main.got;
        slow.concealed += around.concealed;
        slow.samples += around.samples;
        if (slow.said || at - slow.since < TOO_SLOW_MS)
            return;
        const packets = slow.lost + slow.got;
        const weak = (rating) => rating === 'poor' || rating === 'lost';
        const lossy = packets >= TOO_SLOW_PACKETS && slow.lost / packets >= TOO_SLOW_LOSS
            && slow.samples > 0 && slow.concealed / slow.samples >= TOO_SLOW_SOUND
            && weak(around.mine) && !weak(main.sender);
        if (!lossy && !main.paused)
            return;
        slow.said = true;
        this.note('too-slow', main.paused ? 'paused' : Math.round(slow.lost / packets * 100) + '%');
        this.onTooSlow?.();
    }
    resume() {
        if (this.stalledSince === null)
            return;
        const ms = this.now() - this.stalledSince;
        this.stalledSince = null;
        this.session.stalls++;
        this.session.stalledMs += ms;
        this.note('resumed', String(ms));
        this.onStalled(false);
    }
    read(inbound, at) {
        return {
            at,
            bytes: num(inbound.bytesReceived),
            frames: num(inbound.framesDecoded),
            lost: num(inbound.packetsLost),
            received: num(inbound.packetsReceived),
            bufferDelay: num(inbound.jitterBufferDelay),
            emitted: num(inbound.jitterBufferEmittedCount),
            concealed: num(inbound.concealedSamples),
            silent: num(inbound.silentConcealedSamples),
            stretched: num(inbound.insertedSamplesForDeceleration) + num(inbound.removedSamplesForAcceleration),
            samples: num(inbound.totalSamplesReceived),
            freezes: num(inbound.freezeCount),
            frozen: num(inbound.totalFreezesDuration),
            nacks: num(inbound.nackCount)
        };
    }
}
export function pairOf(stats) {
    return selectedPair(stats);
}
export function transportOf(stats) {
    const pair = pairOf(stats);
    if (!pair)
        return null;
    const local = typeof pair.localCandidateId === 'string' ? stats.get(pair.localCandidateId) : undefined;
    const rtt = Number(pair.currentRoundTripTime);
    return {
        protocol: typeof local?.protocol === 'string' ? local.protocol : null,
        relayed: typeof local?.candidateType === 'string' ? local.candidateType === 'relay' : null,
        relayProtocol: typeof local?.relayProtocol === 'string' ? local.relayProtocol : null,
        rttMs: Number.isFinite(rtt) && rtt > 0 ? Math.round(rtt * 1000) : null
    };
}
