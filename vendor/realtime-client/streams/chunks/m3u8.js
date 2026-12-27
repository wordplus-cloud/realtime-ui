export function parseMaster(text) {
    const out = [];
    const lines = text.split('\n').map((l) => l.trim());
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.startsWith('#EXT-X-STREAM-INF:'))
            continue;
        const attrs = attributes(line.slice('#EXT-X-STREAM-INF:'.length));
        const uri = lines.slice(i + 1).find((l) => l !== '' && !l.startsWith('#'));
        if (!uri)
            continue;
        const [width, height] = (attrs.RESOLUTION ?? '').split('x').map((n) => parseInt(n, 10) || 0);
        const codec = (attrs.CODECS ?? '').split(',').map((c) => c.trim()).find((c) => c !== '' && c !== 'opus' && !c.startsWith('mp4a')) ?? '';
        out.push({ uri, width, height, codec, bandwidth: parseInt(attrs.BANDWIDTH ?? '', 10) || 0,
            average: parseInt(attrs['AVERAGE-BANDWIDTH'] ?? '', 10) || null });
    }
    return out;
}
export const CHUNK_EPOCH_MS = Date.UTC(2026, 0, 1);
export function parseMedia(text) {
    const out = { mediaSequence: 0, partTarget: 0, segments: [], hint: null, skipped: 0, others: [] };
    let map = null;
    let open = null;
    const push = (msn, done) => {
        if (!open)
            return;
        const duration = open.duration ?? open.parts.reduce((s, p) => s + p.duration, 0);
        out.segments.push({ msn, map, start: open.start, parts: open.parts, done, duration, gap: open.gap });
        open = null;
    };
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
            out.mediaSequence = parseInt(line.slice(22), 10) || 0;
        }
        else if (line.startsWith('#EXT-X-SKIP:')) {
            out.skipped = parseInt(attributes(line.slice(12))['SKIPPED-SEGMENTS'] ?? '', 10) || 0;
        }
        else if (line.startsWith('#EXT-X-PART-INF:')) {
            out.partTarget = parseFloat(attributes(line.slice(16))['PART-TARGET'] ?? '') || 0;
        }
        else if (line.startsWith('#EXT-X-MAP:')) {
            map = attributes(line.slice(11)).URI ?? null;
        }
        else if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) {
            open = { start: (Date.parse(line.slice(25)) - CHUNK_EPOCH_MS) / 1000, gap: false, parts: [], duration: null };
        }
        else if (line === '#EXT-X-GAP') {
            if (open)
                open.gap = true;
        }
        else if (line.startsWith('#EXT-X-PART:')) {
            const a = attributes(line.slice(12));
            const m = /^p(\d+)\.(\d+)\.m4s$/.exec(a.URI ?? '');
            if (m && open)
                open.parts.push({ msn: Number(m[1]), index: Number(m[2]), uri: a.URI, duration: parseFloat(a.DURATION ?? '') || 0, independent: a.INDEPENDENT === 'YES' });
        }
        else if (line.startsWith('#EXTINF:')) {
            if (open)
                open.duration = parseFloat(line.slice(8)) || 0;
        }
        else if (line.startsWith('#EXT-X-PRELOAD-HINT:')) {
            const m = /p(\d+)\.(\d+)\.m4s/.exec(attributes(line.slice(20)).URI ?? '');
            if (m)
                out.hint = { msn: Number(m[1]), index: Number(m[2]) };
        }
        else if (line.startsWith('#EXT-X-RENDITION-REPORT:')) {
            const a = attributes(line.slice(24));
            const m = /^\.\.\/(\d+\/index\.m3u8)$/.exec(a.URI ?? '');
            if (m)
                out.others.push({ uri: m[1], msn: parseInt(a['LAST-MSN'] ?? '', 10) || 0, part: parseInt(a['LAST-PART'] ?? '', 10) || 0 });
        }
        else if (!line.startsWith('#')) {
            const m = /^s(\d+)\.m4s$/.exec(line);
            if (m)
                push(Number(m[1]), true);
        }
    }
    const last = open;
    if (last && last.parts.length > 0)
        push(last.parts[0].msn, false);
    return out;
}
export function edgeOf(playlist) {
    const last = playlist.segments[playlist.segments.length - 1];
    if (!last)
        return null;
    return last.start + (last.done ? last.duration : last.parts.reduce((s, p) => s + p.duration, 0));
}
export function aheadOfThis(playlist, segment) {
    const out = new Map();
    const own = [...playlist.segments].reverse().find((s) => !s.gap);
    const msn = own?.msn ?? playlist.hint?.msn;
    if (msn === undefined)
        return out;
    const had = !own ? playlist.hint.index * playlist.partTarget : own.done ? own.duration : own.parts.reduce((s, p) => s + p.duration, 0);
    for (const o of playlist.others) {
        out.set(o.uri, (o.msn - msn) * segment + Math.min(segment, (o.part + 1) * playlist.partTarget) - had);
    }
    return out;
}
function attributes(list) {
    const out = {};
    const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
    let m;
    while ((m = re.exec(list))) {
        out[m[1]] = m[2].startsWith('"') ? m[2].slice(1, -1) : m[2];
    }
    return out;
}
