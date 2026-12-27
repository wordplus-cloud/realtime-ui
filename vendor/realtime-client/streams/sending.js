import { num, pairOf, transportOf } from "./playback.js";
const RIDS = ['f', 'h', 'q'];
const limitOf = (reason) => reason === 'bandwidth' || reason === 'cpu' || reason === 'other' ? reason : null;
const codecOf = (stats, id) => {
    const codec = typeof id === 'string' ? stats.get(id) : undefined;
    return typeof codec?.mimeType === 'string' ? codec.mimeType.replace(/^(video|audio)\//, '') : null;
};
const percentOf = (fraction) => Math.round(num(fraction) * 1000) / 10;
const msOf = (seconds) => {
    const s = Number(seconds);
    return Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : null;
};
export class SendingReader {
    constructor(now = Date.now) {
        this.now = now;
        this.before = new Map();
    }
    async read(room) {
        const at = this.now();
        const video = [];
        const sounds = [];
        let transport = null;
        const seen = new Set();
        for (const publication of room.localParticipant.trackPublications.values()) {
            const local = publication;
            const track = local.track;
            if (!track?.getRTCStatsReport)
                continue;
            const report = await track.getRTCStatsReport().catch(() => undefined);
            if (!report)
                continue;
            const stats = new Map();
            report.forEach((s) => { if (s.id)
                stats.set(s.id, s); });
            const outbound = [...stats.values()].filter((s) => s.type === 'outbound-rtp');
            if (outbound.length === 0)
                continue;
            transport ?? (transport = this.transportOut(stats));
            if (publication.kind === 'video') {
                if (local.isMuted)
                    continue;
                video.push(this.picture(publication, track, stats, outbound, at, seen));
            }
            else if (publication.kind === 'audio') {
                sounds.push(this.sound(local, stats, outbound[0], at, seen));
            }
        }
        for (const key of this.before.keys())
            if (!seen.has(key))
                this.before.delete(key);
        if (video.length === 0 && sounds.length === 0)
            return null;
        video.sort((a, b) => (a.source === 'screen' ? 0 : 1) - (b.source === 'screen' ? 0 : 1));
        sounds.sort((a, b) => (a.source === 'microphone' ? 0 : 1) - (b.source === 'microphone' ? 0 : 1));
        return { at, video, audio: sounds[0] ?? null, sounds, transport };
    }
    picture(publication, track, stats, outbound, at, seen) {
        const encodings = (track.sender?.getParameters?.().encodings) ?? [];
        const on = new Map(encodings.filter((e) => e.rid).map((e) => [e.rid, e.active !== false]));
        const scale = new Map(encodings.filter((e) => e.rid && num(e.scaleResolutionDownBy) >= 1).map((e) => [e.rid, num(e.scaleResolutionDownBy)]));
        const first = outbound[0];
        const source = typeof first.mediaSourceId === 'string' ? stats.get(first.mediaSourceId) : [...stats.values()].find((s) => s.type === 'media-source');
        const captured = source && num(source.width) > 0 ? { width: num(source.width), height: num(source.height), fps: Math.round(num(source.framesPerSecond)) } : null;
        const layers = outbound.map((out) => {
            const rid = typeof out.rid === 'string' ? out.rid : null;
            const remote = typeof out.remoteId === 'string' ? stats.get(out.remoteId) : undefined;
            const { kbps, resentKbps } = this.rates(track.sid + ':' + (rid ?? out.ssrc), out, at, seen);
            const target = num(out.targetBitrate);
            const down = rid !== null ? scale.get(rid) : undefined;
            const scaled = num(out.frameHeight) === 0 && captured && down ? { width: Math.round(captured.width / down), height: Math.round(captured.height / down) } : null;
            return {
                rid,
                active: typeof out.active === 'boolean' ? out.active : rid !== null ? on.get(rid) ?? true : true,
                width: scaled?.width ?? num(out.frameWidth),
                height: scaled?.height ?? num(out.frameHeight),
                fps: Math.round(num(out.framesPerSecond)),
                kbps,
                targetKbps: target > 0 ? Math.round(target / 1000) : null,
                resentKbps,
                limited: limitOf(out.qualityLimitationReason),
                encoder: typeof out.encoderImplementation === 'string' ? out.encoderImplementation : null,
                hardware: typeof out.powerEfficientEncoder === 'boolean' ? out.powerEfficientEncoder : null,
                lossPct: percentOf(remote?.fractionLost),
                rttMs: msOf(remote?.roundTripTime),
                nacks: num(out.nackCount),
                plis: num(out.pliCount),
                firs: num(out.firCount)
            };
        }).sort((a, b) => b.height - a.height || RIDS.indexOf(a.rid ?? '') - RIDS.indexOf(b.rid ?? ''));
        const durations = (outbound.find((o) => o.qualityLimitationDurations)?.qualityLimitationDurations ?? {});
        return {
            source: String(publication.source) === 'screen_share' ? 'screen' : 'camera',
            codec: codecOf(stats, first.codecId),
            capture: captured,
            layers,
            kbps: layers.reduce((sum, l) => sum + l.kbps, 0),
            limitedMs: { bandwidth: Math.round(num(durations.bandwidth) * 1000), cpu: Math.round(num(durations.cpu) * 1000), other: Math.round(num(durations.other) * 1000) }
        };
    }
    sound(publication, stats, out, at, seen) {
        const remote = typeof out.remoteId === 'string' ? stats.get(out.remoteId) : undefined;
        const source = typeof out.mediaSourceId === 'string' ? stats.get(out.mediaSourceId) : [...stats.values()].find((s) => s.type === 'media-source');
        const level = Number(source?.audioLevel);
        const parameters = (publication.track?.sender)?.getParameters?.();
        const first = parameters?.codecs?.[0]?.mimeType;
        const cap = Number(parameters?.encodings?.[0]?.maxBitrate);
        const stereo = publication.trackInfo?.stereo;
        return {
            source: String(publication.source).startsWith('screen') ? 'screen' : 'microphone',
            codec: codecOf(stats, out.codecId),
            red: typeof first === 'string' ? first.toLowerCase() === 'audio/red' : null,
            maxKbps: Number.isFinite(cap) && cap > 0 ? Math.round(cap / 1000) : null,
            stereo: typeof stereo === 'boolean' ? stereo : null,
            kbps: this.rates((publication.trackSid ?? 'audio') + ':' + out.ssrc, out, at, seen).kbps,
            lossPct: percentOf(remote?.fractionLost),
            jitterMs: Math.round(num(remote?.jitter) * 1000),
            rttMs: msOf(remote?.roundTripTime),
            level: Number.isFinite(level) ? Math.round(level * 100) / 100 : null,
            muted: publication.isMuted === true
        };
    }
    rates(key, out, at, seen) {
        seen.add(key);
        const now = { at, bytes: num(out.bytesSent), resent: num(out.retransmittedBytesSent) };
        const before = this.before.get(key);
        this.before.set(key, now);
        const seconds = before ? (at - before.at) / 1000 : 0;
        if (!before || seconds <= 0)
            return { kbps: 0, resentKbps: 0 };
        const rate = (bytes) => Math.max(0, Math.round(bytes * 8 / seconds / 1000));
        return { kbps: rate(now.bytes - before.bytes), resentKbps: rate(now.resent - before.resent) };
    }
    transportOut(stats) {
        const transport = transportOf(stats);
        if (!transport)
            return null;
        const available = num(pairOf(stats)?.availableOutgoingBitrate);
        return { ...transport, availableKbps: available > 0 ? Math.round(available / 1000) : null };
    }
}
