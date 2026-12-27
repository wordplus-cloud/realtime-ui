import { uncover } from "./still.js";
import { aheadOfThis, edgeOf, parseMaster, parseMedia } from "./m3u8.js";
import { FreezeWatch, SCREEN_GAP_MS } from "./freezes.js";
import { rangeAt } from "./clock.js";
import { ABR, needOf } from "./abr.js";
import { PictureBuffer, upTo } from "./buffer.js";
export function mediaSourceCtor() {
    const w = globalThis;
    return w.ManagedMediaSource ?? w.MediaSource ?? null;
}
export const SOUND_TYPE = 'audio/mp4; codecs="opus"';
export const SOUND_WEBM = 'audio/webm; codecs="opus"';
export const pictureType = (codec) => 'video/mp4; codecs="' + codec + '"';
export function soundType() {
    if (plays(SOUND_TYPE))
        return SOUND_TYPE;
    return plays(SOUND_WEBM) ? SOUND_WEBM : null;
}
const LAST_HEADER = 'Live-Last-Part';
const INIT_HEADER = 'Live-Init';
const NEWEST_HEADER = 'Live-Newest';
export function keyPart(segment) {
    if (segment.parts.length === 0)
        return 0;
    return segment.parts.findIndex((p) => p.independent);
}
const SCREEN_KEYS_WITHIN = 4;
const SCREEN_BACK_S = 6;
export function keyedFor(segments, seg, at, within = SCREEN_KEYS_WITHIN) {
    const from = segments.indexOf(seg);
    for (let i = from; i >= 0 && i > from - within && !segments[i].gap; i--) {
        const key = keyPart(segments[i]);
        if (key < 0)
            continue;
        const starts = segments[i].parts.slice(0, key).reduce((t, p) => t + p.duration, segments[i].start);
        if (starts <= at + 0.001)
            return segments[i];
    }
    return seg;
}
export function opusChannels(init) {
    const b = new Uint8Array(init);
    for (let i = 4; i + 5 < b.length; i++) {
        if (b[i] === 0x64 && b[i + 1] === 0x4f && b[i + 2] === 0x70 && b[i + 3] === 0x73)
            return b[i + 5] || null;
    }
    const head = [0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64];
    for (let i = 0; i + 9 < b.length; i++) {
        if (head.every((x, j) => b[i + j] === x))
            return b[i + 9] || null;
    }
    return null;
}
export function plays(type) {
    const ctor = mediaSourceCtor();
    try {
        return !!ctor && ctor.isTypeSupported(type);
    }
    catch (e) {
        return false;
    }
}
export function playable(sizes) {
    const some = sizes.filter((v) => v.codec === '' || plays(pictureType(v.codec)));
    return some.length > 0 ? some : sizes;
}
export async function hasMedia(base, id, camera, signal) {
    const read = async (path) => {
        const res = await fetch(base + encodeURIComponent(id) + '/' + path, { cache: 'no-store', signal });
        if (res.ok)
            return res.text();
        await res.body?.cancel();
        return '';
    };
    const paths = camera ? playable(parseMaster(await read('master.m3u8'))).map(v => v.uri) : ['0/index.m3u8'];
    for (const path of paths) {
        if (!/^\d+\/index\.m3u8$/.test(path))
            continue;
        const list = parseMedia(await read(path));
        if (list.segments.some(s => !s.gap && s.map && s.duration > 0))
            return true;
    }
    return false;
}
export function mediaOpens(ms) {
    const ctor = mediaSourceCtor();
    if (typeof document === 'undefined' || typeof document.createElement !== 'function')
        return Promise.resolve(true);
    if (!ctor)
        return Promise.resolve(false);
    return new Promise((resolve) => {
        let url = '';
        let element = null;
        const done = (opened) => {
            clearTimeout(timer);
            if (element) {
                element.removeAttribute('src');
                try {
                    element.load();
                }
                catch (e) { }
            }
            if (url)
                URL.revokeObjectURL(url);
            resolve(opened);
        };
        const timer = setTimeout(() => done(false), ms);
        try {
            element = document.createElement('video');
            element.muted = true;
            element.autoplay = false;
            element.disableRemotePlayback = true;
            const source = new ctor();
            source.addEventListener('sourceopen', () => done(true), { once: true });
            url = URL.createObjectURL(source);
            element.src = url;
        }
        catch (e) {
            done(false);
        }
    });
}
class Refused extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const STOPPED_S = 2.5;
const STOPPED_MS = 15000;
const SEGMENT_S = 2;
const SWITCH_LEFT_S = 0.3;
const STILL_MS = 2000;
const STILL_MOST_MS = 8000;
const SILENT_MS = 500;
const HELD_MS = 4000;
const BACK_PARTS = 2;
const SIZES_AGAIN_MS = 5000;
const REFUSED_PAUSE_MS = 300;
const ASK_AGAIN_MS = [0, 150, 350, 500, 500, 500, 500, 500];
const PART_IDLE_MS = 1200;
const PART_HOLD_MS = 12000;
const GIVE_UP_MS = 15000;
const KEEP_BEHIND = 20;
const TAKES_KEPT_MS = 30000;
const RATES_AGAIN_MS = 8000;
const MEDIA_ERRORS_MOST = 3;
const MEDIA_ERRORS_WITHIN_MS = 60000;
export const FLOW = { minMs: 500, minBytes: 4000, quietMs: 1000, freshMs: 600, gapMs: 250, confirmMs: 100 };
export const SCREEN_QUICK_MS = 200;
const TRIES = { segments: 3, leastMs: 300, mostMs: 800, leastBytes: 50000, answerMs: 3000 };
const AHEAD = 5;
export const REUSE_LISTED_MS = 4000;
export const FIRST_CUT_MS = 400;
const STREAM_PIECE = 8000;
function quiet(p) {
    p.catch(() => { });
    return p;
}
function join(pieces, bytes) {
    if (pieces.length === 1 && pieces[0].byteOffset === 0 && pieces[0].byteLength === pieces[0].buffer.byteLength)
        return pieces[0].buffer;
    const out = new Uint8Array(bytes);
    let at = 0;
    for (const p of pieces) {
        out.set(p, at);
        at += p.byteLength;
    }
    return out.buffer;
}
function medianOf(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}
export class ChunkTrack {
    constructor(kind, track, host, source = kind === 'video' ? 'camera' : 'microphone') {
        this.kind = kind;
        this.track = track;
        this.host = host;
        this.source = source;
        this.element = null;
        this.variants = [];
        this.size = -1;
        this.measured = null;
        this.recent = null;
        this.channels = null;
        this.received = 0;
        this.ms = null;
        this.open = false;
        this.sb = null;
        this.url = null;
        this.run = 0;
        this.abort = null;
        this.type = '';
        this.init = null;
        this.samples = [];
        this.held = new PictureBuffer();
        this.took = new Map();
        this.ratesAskedAt = 0;
        this.ratesAt = 0;
        this.wantSize = null;
        this.patientUntil = 0;
        this.unsure = null;
        this.trying = null;
        this.tardy = null;
        this.keyAwaited = null;
        this.stoppedSizes = new Map();
        this.emptySizes = new Map();
        this.setup = null;
        this.newSizes = null;
        this.sizesTimer = null;
        this.stillTimer = null;
        this.stillAt = 0;
        this.looking = false;
        this.noPartUntil = 0;
        this.newest = -Infinity;
        this.newestAt = 0;
        this.backAt = 0;
        this.sizedAt = 0;
        this.loadsAt = 0;
        this.triesUntil = 0;
        this.switching = false;
        this.loadingMsn = null;
        this.segEnd = null;
        this.from = null;
        this.segDuration = 2;
        this.stopped = false;
        this.era = 0;
        this.emptying = false;
        this.failingSince = null;
        this.emptyLists = 0;
        this.waitingForSize = false;
        this.mediaErrors = [];
        this.inflight = 0;
        this.early = new Map();
        this.trips = [];
        this.aheadUntil = 0;
        this.segParts = 5;
        this.segCounts = [];
        this.partLength = 0.4;
        this.flow = null;
        this.runFrom = 0;
        this.arrived = [];
        this.partial = false;
        this.first = null;
        this.onData = () => this.host.changed();
        this.onError = () => {
            const el = this.element;
            if (!el || !el.error)
                return;
            const why = 'media error ' + el.error.code + (el.error.message ? ' ' + el.error.message : '');
            const now = Date.now();
            this.mediaErrors = [...this.mediaErrors.filter((t) => now - t < MEDIA_ERRORS_WITHIN_MS), now];
            this.host.log('chunks: ' + this.kind + ' ' + this.track + ' ' + why);
            if (this.mediaErrors.length > MEDIA_ERRORS_MOST) {
                this.host.failed(why);
                return;
            }
            this.detach(el);
            this.attach(el);
        };
        this.asked = 0;
        this.requests = 0;
        this.refused = {};
        this.sid = 'chunks-' + track;
        this.mediaStreamTrack = { id: this.sid };
        this.frames = new FreezeWatch(undefined, source === 'screen' ? SCREEN_GAP_MS : 0);
    }
    async prepare(element, signal) {
        if (!/^[\w-]+$/.test(this.track) || signal.aborted)
            return;
        const base = this.host.base();
        const read = async (path) => {
            this.asked++;
            this.requests++;
            const res = await fetch(base + path, { cache: 'no-store', signal });
            if (!res.ok) {
                await res.body?.cancel();
                throw new Error('cut unavailable');
            }
            return res;
        };
        if (this.kind === 'video') {
            this.variants = playable(parseMaster(await (await read(this.track + '/master.m3u8')).text()));
            if (!this.variants.length)
                throw new Error('no sizes');
            this.ratesAt = this.ratesAskedAt = Date.now();
        }
        let size = this.kind === 'video' ? this.host.startSize(this.variants, element) : this.size;
        let dir, playlist;
        for (let tried = 0;; tried++) {
            dir = this.dir(size);
            if (!/^[\w-]+\/\d+\/$/.test(dir))
                return;
            playlist = parseMedia(await (await read(dir + 'index.m3u8')).text());
            if (this.kind !== 'video' || !this.sizeNotSent(playlist, size))
                break;
            const other = this.sent(size);
            if (other === size || tried + 1 >= this.variants.length)
                throw new Error('no picture');
            size = other;
        }
        const at = Date.now();
        const last = [...playlist.segments].reverse().find(s => s.done);
        if (!last || last.gap || !(last.duration > 0) || !last.map || !/^init[\w.-]*\.mp4$/.test(last.map)
            || (this.kind === 'video' && keyPart(last) !== 0))
            return;
        const webm = this.kind === 'audio' && soundType() === SOUND_WEBM;
        const suffix = webm ? '.webm' : '.m4s';
        const paths = [webm ? last.map.replace(/\.mp4$/, '.webm') : last.map, 's' + last.msn + suffix];
        const next = playlist.segments[playlist.segments.length - 1];
        if (next.msn === last.msn + 1 && !next.gap && next.map === last.map && next.parts.length >= 3
            && (this.kind !== 'video' || keyPart(next) === 0)) {
            paths.push('p' + next.msn + '.0' + suffix, 'p' + next.msn + '.1' + suffix);
        }
        const [init, media, ...parts] = await Promise.all(paths.map(async (path) => (await read(dir + path)).arrayBuffer()));
        if (signal.aborted || !init.byteLength || !media.byteLength || parts.some(p => !p.byteLength) || Date.now() - at > FIRST_CUT_MS)
            throw new Error('late cut');
        this.first = { base, size, at, playlist, msn: last.msn, map: last.map, init, media, parts };
    }
    attach(element) {
        if (this.element === element)
            return element;
        if (this.element)
            this.detach(this.element);
        const ctor = mediaSourceCtor();
        if (!ctor) {
            this.host.failed('unsupported');
            return element;
        }
        this.element = element;
        element.autoplay = false;
        element.disableRemotePlayback = true;
        const ms = new ctor();
        this.ms = ms;
        this.held.clear();
        this.open = false;
        this.url = URL.createObjectURL(ms);
        element.src = this.url;
        ms.addEventListener('sourceopen', () => {
            if (this.ms !== ms)
                return;
            this.open = true;
            this.load();
        }, { once: true });
        element.addEventListener('loadeddata', this.onData);
        element.addEventListener('error', this.onError);
        if (this.kind === 'video')
            this.frames.start(element, () => this.host.playing?.() ?? true);
        this.host.attached();
        this.host.changed();
        return element;
    }
    detach(element) {
        const el = this.element;
        if (!el || (element && element !== el))
            return [];
        this.halt();
        if (this.sizesTimer !== null)
            clearTimeout(this.sizesTimer);
        this.sizesTimer = null;
        this.frames.stop();
        el.removeEventListener('loadeddata', this.onData);
        el.removeEventListener('error', this.onError);
        if (this.kind === 'video')
            uncover(el);
        el.pause();
        el.removeAttribute('src');
        try {
            el.load();
        }
        catch (e) { }
        if (this.url)
            URL.revokeObjectURL(this.url);
        this.url = null;
        this.ms = null;
        this.sb = null;
        this.init = null;
        this.newest = -Infinity;
        this.newestAt = 0;
        this.switching = false;
        this.from = null;
        this.element = null;
        this.host.changed();
        return [el];
    }
    stop() {
        this.stopped = true;
        if (this.element)
            this.detach(this.element);
    }
    get unopened() {
        return this.element !== null && !this.open;
    }
    get partsMissing() {
        return this.emptyLists >= 2 && !this.waitingForSize;
    }
    how() {
        const ranges = this.ranges().slice(-4);
        return this.kind + ' ' + this.track + ' '
            + (!this.element ? 'on no element' : this.open ? 'buffer ' + (this.ms?.readyState ?? 'gone') : 'buffer never opened')
            + ', ' + this.requests + ' requests, ' + Math.round(this.received / 1000) + ' kB, '
            + (this.element && ranges.length > 0 ? 'at ' + this.element.currentTime.toFixed(2) + ', holds '
                + ranges.map(([from, to]) => from.toFixed(2) + '-' + to.toFixed(2)).join(' ') : 'holds nothing');
    }
    get codec() {
        return this.type.match(/codecs="([^"]+)"/)?.[1] ?? null;
    }
    get target() {
        return this.wantSize ?? this.size;
    }
    setSize(size, patience = 0) {
        if (this.kind !== 'video')
            return;
        this.patientUntil = patience > 0 ? Date.now() + patience : 0;
        if (this.variants.length > 0)
            size = Math.min(size, this.variants.length - 1);
        const before = this.target;
        this.wantSize = size === this.size ? null : size;
        if (this.target !== before) {
            this.sizedAt = Date.now();
            const loading = this.loadingMsn;
            if (loading !== null)
                this.drop((m) => m > loading);
            this.unsure = null;
            if (this.wantSize !== null && this.wantSize < this.size)
                void this.checkUp(this.wantSize);
            else if (this.wantSize !== null && patience <= 0)
                this.askKey(this.wantSize);
        }
    }
    askKey(size) {
        if (this.source !== 'screen' || this.kind !== 'video' || this.loadingMsn === null)
            return;
        const path = this.dir(size) + 'index.m3u8?_HLS_msn=' + (this.loadingMsn + 1) + '&_HLS_part=0&_HLS_skip=YES';
        this.get(this.keyed(path, true), this.run, [503, 400]).then((r) => r.text()).catch(() => { });
    }
    mayTrySize(size, now) {
        return (this.stoppedSizes.get(size) ?? 0) <= now && (this.emptySizes.get(size) ?? 0) <= now;
    }
    sent(size) {
        const now = Date.now();
        for (let i = size; i < this.variants.length; i++)
            if (this.mayTrySize(i, now))
                return i;
        for (let i = size - 1; i >= 0; i--)
            if (this.mayTrySize(i, now))
                return i;
        return size;
    }
    larger() {
        const now = Date.now();
        for (let i = this.target - 1; i >= 0; i--)
            if (this.mayTrySize(i, now))
                return i;
        return null;
    }
    sizeNotSent(playlist, size) {
        if (this.source === 'camera' && !playlist.hint && !playlist.segments.length) {
            this.emptySizes.set(size, Date.now() + STOPPED_MS);
            return true;
        }
        return this.behindOthers(playlist, size) > STOPPED_S;
    }
    async checkUp(size) {
        this.unsure = size;
        let stopped = false;
        try {
            stopped = this.sizeNotSent(parseMedia(await this.text(this.keyed(this.dir(size) + 'index.m3u8?_HLS_skip=YES'), this.run)), size);
        }
        catch (e) { }
        if (this.unsure !== size)
            return;
        this.unsure = null;
        if (stopped && this.wantSize === size) {
            this.wantSize = null;
            this.host.log('chunks: ' + this.track + ' stays at ' + this.variants[this.size].height + 'p, ' + this.variants[size].height + 'p is no longer sent');
        }
        else if (this.wantSize === size && this.patientUntil === 0)
            this.askKey(size);
    }
    behindOthers(playlist, size) {
        const ahead = aheadOfThis(playlist, SEGMENT_S);
        const newest = Math.max(0, ...ahead.values());
        const note = (i, behind) => {
            if (behind > STOPPED_S)
                this.stoppedSizes.set(i, Date.now() + STOPPED_MS);
            else
                this.stoppedSizes.delete(i);
        };
        note(size, newest);
        for (const [uri, s] of ahead) {
            const i = this.variants.findIndex((v) => v.uri === uri);
            if (i >= 0)
                note(i, newest - s);
        }
        return newest;
    }
    stays() {
        this.host.log('chunks: ' + this.track + ' stays at ' + this.variants[this.size].height + 'p, ' + this.variants[this.trying].height + 'p is no longer sent');
        this.wantSize = null;
        return true;
    }
    leaveSize() {
        const before = this.size;
        const to = this.sent(before);
        this.wantSize = null;
        this.unsure = null;
        if (to === before)
            return false;
        this.leaves();
        this.size = to;
        this.sizedAt = this.loadsAt = Date.now();
        this.init = null;
        this.host.log('chunks: ' + this.track + ' ' + this.variants[before].height + 'p is no longer sent, ' + this.variants[this.size].height + 'p instead');
        return true;
    }
    watchStill(run, after = STILL_MS, before = 0) {
        if (this.stillTimer !== null)
            clearTimeout(this.stillTimer);
        this.stillTimer = null;
        if (this.kind !== 'video' || this.variants.length < 2 || !this.ms)
            return;
        this.stillAt = Date.now() + after;
        this.stillTimer = setTimeout(() => {
            this.stillTimer = null;
            if (run === this.run)
                void this.lookStill(run, after, before);
        }, after);
    }
    cameNew(run) {
        if (run !== this.run)
            return;
        this.noPartUntil = 0;
        if (this.out() && (this.looking || (this.stillTimer !== null && this.stillAt <= Date.now() + STILL_MS)))
            return;
        this.watchStill(run);
    }
    out() {
        const at = this.host.playhead(0);
        const has = at === null ? null : rangeAt(this.ranges(), at);
        return has === null || has[1] - at < 0.1;
    }
    async lookStill(run, after, before) {
        const asked = () => this.trying ?? this.size;
        const size = asked();
        let behind = 0;
        if (!this.flow || Date.now() - this.flow.last > FLOW.quietMs || this.out()) {
            this.looking = true;
            try {
                const list = parseMedia(await this.text(this.keyed(this.dir(size) + 'index.m3u8?_HLS_skip=YES'), run));
                behind = this.behindOthers(list, size);
                const edge = edgeOf(list);
                if (run === this.run && size === this.size && this.stillTimer === null) {
                    this.noPartUntil = edge !== null && edge <= this.newest + 0.01 ? Date.now() + STILL_MOST_MS + STILL_MS : 0;
                }
            }
            catch (e) { }
            this.looking = false;
        }
        if (run !== this.run || this.stillTimer !== null)
            return;
        if (behind > STOPPED_S && size === asked() && (this.trying !== null ? this.stays() : this.leaveSize())) {
            this.halt();
            void this.load(true);
            return;
        }
        this.watchStill(run, behind > before && behind <= STOPPED_S ? Math.max(250, (STOPPED_S - behind) * 1000) : Math.min(STILL_MOST_MS, after * 2), behind);
    }
    switchNow() {
        if (this.wantSize === null || this.wantSize === this.size || !this.ms || this.ms.readyState !== 'open' || this.loadingMsn === null)
            return false;
        this.switching = true;
        this.from = this.loadingMsn;
        this.leaves();
        this.size = this.wantSize;
        this.loadsAt = Date.now();
        this.wantSize = null;
        this.init = null;
        this.halt();
        this.load();
        return true;
    }
    left() {
        if (this.segEnd === null)
            return 0;
        const r = this.ranges();
        return Math.max(0, this.segEnd - (r.length > 0 ? r[r.length - 1][1] : 0));
    }
    bitsLeft(now) {
        const left = this.left();
        const need = this.needs(this.size, now);
        const f = this.flow;
        if (!f || this.partial || f.from < this.loadsAt || now - f.last > FLOW.gapMs || left >= this.segDuration)
            return left * need;
        const rate = Math.min(need, this.held.takes() ?? need);
        const bits = Math.min(this.partLength * rate, (f.bytes - (f.atClose ?? 0)) * 8);
        return Math.max(0, left * rate - bits);
    }
    restart() {
        if (!this.ms || this.ms.readyState !== 'open')
            return;
        this.halt();
        this.load();
    }
    reload() {
        if (!this.ms || this.ms.readyState !== 'open')
            return;
        this.halt();
        const run = this.run;
        const emptied = this.sb ? this.empty() : Promise.resolve();
        const era = ++this.era;
        this.emptying = true;
        void emptied.then(() => {
            if (era !== this.era)
                return;
            this.emptying = false;
            if (run === this.run && !this.stopped)
                void this.load();
        });
    }
    ranges() {
        const el = this.element;
        if (!el || !this.sb || this.emptying)
            return [];
        const out = [];
        try {
            const b = this.sb.buffered;
            for (let i = 0; i < b.length; i++)
                out.push([b.start(i), b.end(i)]);
        }
        catch (e) { }
        return out;
    }
    halt() {
        this.run++;
        this.emptyLists = 0;
        this.waitingForSize = false;
        this.noPartUntil = 0;
        this.aheadUntil = 0;
        this.trying = null;
        if (this.stillTimer !== null)
            clearTimeout(this.stillTimer);
        this.stillTimer = null;
        this.abort?.abort();
        this.abort = null;
        if (this.partial)
            this.resetParser();
    }
    resetParser() {
        this.partial = false;
        const sb = this.sb;
        if (!sb || this.ms?.readyState !== 'open')
            return;
        try {
            sb.abort();
        }
        catch (e) { }
    }
    dir(size = this.size) {
        if (this.kind === 'audio')
            return this.track + '/0/';
        const uri = this.variants[size].uri;
        return this.track + '/' + uri.slice(0, uri.lastIndexOf('/') + 1);
    }
    keyed(path, need = false) {
        if (this.source !== 'screen' || this.kind !== 'video')
            return path;
        return path + (path.includes('?') ? '&' : '?') + 'key=' + (need ? 1 : 0);
    }
    takesOf(i, now = Date.now()) {
        const v = this.variants[i];
        if (!v || this.source !== 'screen')
            return null;
        const loads = i === this.size ? this.held.takes() : null;
        if (loads !== null)
            return loads;
        if (v.average != null && now - this.ratesAt < TAKES_KEPT_MS)
            return v.average;
        const took = this.took.get(v.uri);
        return took && now - took.at < TAKES_KEPT_MS ? took.rate : null;
    }
    leaves() {
        const takes = this.held.takes();
        if (takes !== null)
            this.took.set(this.variants[this.size].uri, { rate: takes, at: Date.now() });
        this.held.sized();
    }
    needs(i, now = Date.now()) {
        const v = this.variants[i];
        return v ? needOf(v, this.takesOf(i, now)) : 0;
    }
    async tries(size) {
        const v = this.variants[size];
        if (!v || this.kind !== 'video')
            return null;
        const ms = Math.min(TRIES.mostMs, Math.max(TRIES.leastMs, 4000 * (this.roundTrip() ?? 0)));
        const stop = new AbortController();
        const run = this.run;
        this.triesUntil = Date.now() + 10000;
        let timer = setTimeout(() => stop.abort(), TRIES.answerMs);
        try {
            const playlist = parseMedia(await this.text(this.keyed(this.dir(size) + 'index.m3u8'), run, false, stop.signal));
            const whole = playlist.segments.filter((s) => s.done && !s.gap).slice(-TRIES.segments).reverse();
            if (whole.length === 0)
                return null;
            let from = 0, half = 0, bytes = 0, late = 0, ended = 0;
            await Promise.all(whole.map(async (s) => {
                const res = await this.get(this.keyed(this.dir(size) + 's' + s.msn + (this.webm() ? '.webm' : '.m4s')), run, [404], stop.signal);
                const reader = res.ok ? res.body?.getReader?.() : undefined;
                if (!reader)
                    return;
                if (from === 0) {
                    from = performance.now();
                    half = from + ms / 2;
                    clearTimeout(timer);
                    timer = setTimeout(() => stop.abort(), ms);
                }
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    const at = performance.now();
                    bytes += value.byteLength;
                    if (at > half)
                        late += value.byteLength;
                    ended = at;
                }
            }).map((p) => p.catch(() => { })));
            if (from === 0 || run !== this.run)
                return null;
            const all = !stop.signal.aborted;
            if (all && bytes < TRIES.leastBytes)
                return v.bandwidth * ABR.burst;
            const rate = (b, over) => b * 8 * 1000 / Math.max(1, over);
            return Math.max(rate(bytes, all ? ended - from : ms), all ? 0 : rate(late, ms / 2));
        }
        catch (e) {
            return null;
        }
        finally {
            clearTimeout(timer);
            stop.abort();
            this.triesUntil = Date.now() + ABR.shortMs;
        }
    }
    readRates(now = Date.now()) {
        if (this.source !== 'screen' || now - this.ratesAskedAt < RATES_AGAIN_MS || this.size < 0)
            return;
        this.ratesAskedAt = now;
        void this.readSizes(this.run);
    }
    async load(again = false) {
        const run = ++this.run;
        const live = () => run === this.run && !this.stopped && this.ms !== null;
        this.drop();
        let ready = this.first;
        this.first = null;
        if (ready && (ready.base !== this.host.base() || Date.now() - ready.at > FIRST_CUT_MS)) {
            ready = null;
            this.variants = [];
            this.emptySizes.clear();
            this.stoppedSizes.clear();
        }
        try {
            if (this.kind === 'video' && this.variants.length === 0) {
                this.variants = playable(parseMaster(await this.text(this.track + '/master.m3u8', run, true)));
                this.ratesAt = this.ratesAskedAt = Date.now();
                if (this.variants.length === 0)
                    throw new Error('no sizes');
            }
            if (this.kind === 'video' && (this.size < 0 || this.size >= this.variants.length)) {
                this.size = Math.max(0, Math.min(this.variants.length - 1, this.host.startSize(this.variants, this.element)));
                if (ready)
                    this.size = this.sent(this.size);
            }
            if (!live())
                return;
            const type = this.kind === 'video' ? pictureType(this.variants[this.size].codec) : soundType();
            if (!type || !plays(type)) {
                this.host.failed('codec ' + (type ?? SOUND_TYPE));
                return;
            }
            if (!this.sb)
                this.sb = this.ms.addSourceBuffer(type);
            else if (type !== this.type && typeof this.sb.changeType === 'function') {
                await this.whenIdle();
                if (!live())
                    return;
                this.sb.changeType(type);
            }
            this.type = type;
            const asked = performance.now();
            const back = (this.host.behind?.() ?? 0) >= SCREEN_BACK_S;
            if (ready && ready.size !== this.size)
                ready = null;
            let playlist = ready?.playlist ?? parseMedia(await this.text(this.keyed(this.dir() + 'index.m3u8', !back), run));
            if (!live())
                return;
            this.waitingForSize = false;
            this.emptyLists = !this.received && this.source !== 'screen' && !playlist.hint && !playlist.segments.length
                ? this.emptyLists + 1 : 0;
            const waited = this.partsMissing && this.failingSince !== null && Date.now() - this.failingSince >= 1000;
            if (this.emptyLists && this.kind === 'video' && this.variants.length > 1 && (waited || this.host.returning?.())) {
                this.emptySizes.set(this.size, Date.now() + STOPPED_MS);
                if (this.leaveSize()) {
                    this.waitingForSize = true;
                    void this.load(again);
                    return;
                }
            }
            const behind = this.variants.length > 1 ? this.behindOthers(playlist, this.size) : 0;
            if (behind > STOPPED_S && this.leaveSize()) {
                void this.load(again);
                return;
            }
            if (behind > 0 && behind <= STOPPED_S)
                this.watchStill(run, Math.max(250, (STOPPED_S - behind) * 1000), behind);
            else
                this.watchStill(run);
            let listedAt = Date.now();
            let listing = null;
            this.seen(playlist);
            const switched = this.from;
            this.from = null;
            const ranges = again || switched !== null ? this.ranges() : [];
            const playing = ranges.length > 0 ? this.host.playhead(0) : null;
            const has = playing === null ? null : rangeAt(ranges, playing);
            const at = has ? has[1] : this.host.playhead(this.kind === 'video' ? 3 * (performance.now() - asked) / 1000 : 0)
                ?? (switched === null ? this.host.begins?.() : null) ?? null;
            const cut = (s) => !s.gap && (s.done || s.parts.length > 0);
            let seg = switched === null ? undefined : playlist.segments.find((s) => s.msn === switched && cut(s));
            if (seg && has && seg.start > has[1] + 0.001)
                seg = undefined;
            seg ?? (seg = (at === null ? undefined : playlist.segments.find((s) => !s.gap && s.start <= at && at < s.start + s.duration + 0.001))
                ?? (at === null ? undefined : playlist.segments.find((s) => cut(s) && s.start > at))
                ?? [...playlist.segments].reverse().find(cut));
            if (!seg) {
                const hint = playlist.hint;
                if (!hint)
                    throw new Error('nothing cut');
                playlist = await this.playlist(hint.msn, 0, run, undefined, this.size, true);
                listedAt = Date.now();
                seg = playlist.segments.find((s) => s.msn === hint.msn);
                if (!seg)
                    throw new Error('nothing cut');
            }
            if (this.source === 'screen')
                seg = keyedFor(playlist.segments, seg, Math.max(at ?? 0, seg.start), back ? Infinity : undefined);
            let msn = seg.msn;
            let segment = seg;
            let fresh = this.kind === 'video';
            let edge = false;
            let filled = 0;
            while (live()) {
                let smaller = this.switching;
                this.loadingMsn = msn;
                this.takeSizes();
                if (this.kind === 'video' && this.received > filled && filled > 0 && !fresh && this.ranges().length === 0) {
                    this.host.log('chunks: ' + this.track + ' has nothing left in its buffer, from its next key frame');
                    this.held.clear();
                    fresh = true;
                    edge = false;
                    listing = null;
                    this.drop();
                }
                filled = this.received;
                const was = this.tardy;
                this.tardy = null;
                if (was !== null && was === this.wantSize && this.unsure === null) {
                    await this.checkUp(was);
                    if (!live())
                        return;
                }
                if (this.wantSize !== null && this.wantSize !== this.size && this.unsure === null) {
                    edge = false;
                    const to = this.wantSize;
                    this.trying = to;
                    const awaited = this.keyAwaited === to;
                    this.keyAwaited = null;
                    const p = await this.within(msn, run, to, to < this.size && to !== was && !awaited ? this.spare() : null, Date.now() >= this.patientUntil);
                    if (!live())
                        return;
                    this.trying = null;
                    const next = p?.segments.find((s) => s.msn === msn);
                    if (this.wantSize !== null && this.wantSize !== to && this.wantSize !== this.size) {
                        continue;
                    }
                    else if (this.wantSize !== to) {
                    }
                    else if (p === null) {
                        this.tardy = to;
                        this.host.log('chunks: ' + this.track + ' size ' + this.variants[to].height + 'p is not there yet');
                    }
                    else if (this.sizeNotSent(p, to)) {
                        this.wantSize = null;
                    }
                    else if (next && !next.gap && keyPart(next) !== 0) {
                        if (!awaited)
                            this.host.log('chunks: ' + this.track + ' size ' + this.variants[to].height + 'p waits for a key frame');
                        if (this.source === 'screen')
                            this.keyAwaited = to;
                    }
                    else {
                        this.leaves();
                        smaller = to > this.size;
                        if (smaller)
                            this.aheadUntil = 0;
                        this.size = to;
                        this.loadsAt = Date.now();
                        this.wantSize = null;
                        this.drop();
                        listing = null;
                        const type = pictureType(this.variants[this.size].codec);
                        if (type !== this.type && typeof this.sb.changeType === 'function') {
                            await this.whenIdle();
                            this.sb.changeType(type);
                            this.type = type;
                        }
                        this.init = null;
                        segment = next;
                        fresh = true;
                        playlist = p;
                        listedAt = Date.now();
                    }
                }
                if (!segment && edge && !fresh) {
                    edge = false;
                    const ranges = this.ranges();
                    this.segEnd = (ranges.length > 0 ? ranges[ranges.length - 1][1] : 0) + this.segDuration;
                    const first = await this.next(msn, 0, run);
                    if (!live())
                        return;
                    if (first !== null && first.init !== null) {
                        if (first.init !== this.init) {
                            if (!await this.loadInit(first.init, run, live))
                                return;
                        }
                        await this.loaded(first.data);
                        let part = first;
                        let next = 1;
                        while (!part.last) {
                            part = await this.next(msn, next++, run);
                            if (!live())
                                return;
                            if (part === null)
                                break;
                            await this.loaded(part.data);
                        }
                        if (part !== null && part.last)
                            this.segEnded(next);
                        edge = part !== null && part.last && (part.newest || this.askedEarly(msn + 1));
                        msn++;
                        continue;
                    }
                }
                if (!segment && Date.now() - listedAt < REUSE_LISTED_MS) {
                    segment = playlist.segments.find((s) => s.msn === msn && (s.done || s.gap));
                }
                if (!segment) {
                    const early = listing !== null && listing.msn === msn ? listing.list : null;
                    listing = null;
                    playlist = await (early ?? this.playlist(msn, 0, run, undefined, this.size, fresh));
                    listedAt = Date.now();
                    if (!live())
                        return;
                    segment = playlist.segments.find((s) => s.msn === msn);
                    if (!segment && this.kind === 'video' && this.behindOthers(playlist, this.size) > STOPPED_S && this.leaveSize()) {
                        void this.load(true);
                        return;
                    }
                    if (!segment) {
                        const newest = [...playlist.segments].reverse().find((s) => !s.gap);
                        if (!newest) {
                            await sleep(REFUSED_PAUSE_MS);
                            continue;
                        }
                        msn = newest.msn;
                        segment = newest;
                        fresh = this.kind === 'video';
                    }
                }
                if (segment.gap) {
                    msn++;
                    segment = undefined;
                    fresh = this.kind === 'video';
                    continue;
                }
                if (segment.done)
                    this.segDuration = segment.duration;
                this.segEnd = segment.start + (segment.done ? segment.duration : Math.max(segment.duration, this.segDuration));
                let from = 0;
                if (fresh) {
                    from = keyPart(segment);
                    if (from < 0 && !segment.done) {
                        const had = segment.parts.length;
                        const p = await this.playlist(msn, had, run);
                        if (!live())
                            return;
                        const now = p.segments.find((s) => s.msn === msn);
                        if (now && (now.done || now.gap || now.parts.length > had)) {
                            playlist = p;
                            listedAt = Date.now();
                            segment = now;
                            continue;
                        }
                    }
                    if (from < 0) {
                        msn++;
                        segment = undefined;
                        continue;
                    }
                    fresh = false;
                }
                const prepared = ready?.size === this.size && ready.map === segment.map && ready.base === this.host.base() ? ready : null;
                ready = null;
                if (prepared && (prepared.msn === msn || prepared.msn + 1 === msn)) {
                    prepared.parts.forEach((data, i) => {
                        const part = Promise.resolve({ data, init: prepared.map, last: false, newest: false });
                        this.early.set((prepared.msn + 1) + '.' + i, { part, stop: new AbortController() });
                    });
                }
                let key;
                if (segment.map && segment.map !== this.init) {
                    const init = this.loadInit(segment.map, run, live, prepared?.init);
                    if (smaller && !segment.done && from < segment.parts.length)
                        key = this.take(msn, from, run);
                    if (!await init)
                        return;
                }
                edge = false;
                if (segment.done && from === 0) {
                    const listed = playlist.segments.some((s) => s.msn === msn + 1 && (s.done || s.gap));
                    if (this.depth() > 1 && !listed)
                        listing = { msn: msn + 1, list: quiet(this.playlist(msn + 1, 0, run)) };
                    if (prepared?.msn === msn) {
                        await this.loaded(prepared.media);
                        edge = prepared.parts.length > 0;
                    }
                    else
                        await this.whole(msn, run);
                    if (!live())
                        return;
                }
                else {
                    const queue = [];
                    const parts = segment.parts.length - from;
                    const spare = this.kind === 'video' && parts > 1 ? this.spare() : null;
                    const one = smaller || (spare !== null && spare < parts * this.partLength * 1000);
                    const together = one && this.depth() === 1 ? 1 : AHEAD;
                    if (key)
                        queue.push(key);
                    let next = key ? from + 1 : from;
                    let at = from;
                    for (;;) {
                        while (queue.length < together && next < segment.parts.length)
                            queue.push(this.take(msn, next++, run));
                        if (queue.length === 0) {
                            if (segment.done)
                                break;
                            queue.push(this.next(msn, next++, run));
                        }
                        const part = await queue.shift();
                        const index = at++;
                        if (!live())
                            return;
                        if (part === null)
                            break;
                        await this.loaded(part.data);
                        if (part.last) {
                            this.segEnded(index + 1);
                            edge = part.newest || this.askedEarly(msn + 1);
                            break;
                        }
                    }
                }
                msn++;
                segment = undefined;
            }
        }
        catch (e) {
            if (!live() || this.element?.error)
                return;
            if (e instanceof Refused && e.status !== 404 && e.status < 500) {
                this.host.failed('refused ' + e.status);
                return;
            }
            this.trying = null;
            const now = Date.now();
            this.failingSince ?? (this.failingSince = now);
            if (now - this.failingSince > GIVE_UP_MS) {
                this.host.failed('trouble ' + e.message);
                return;
            }
            this.host.log('chunks: ' + this.kind + ' ' + this.track + ' again after ' + e.message);
            await sleep(Math.min(2000, 250 * 2 ** Math.min(3, Math.floor((now - this.failingSince) / 2000))));
            if (live())
                this.load(true);
        }
    }
    suspend() {
        this.halt();
    }
    seen(playlist) {
        const edge = edgeOf(playlist);
        if (edge !== null)
            this.host.edge(edge);
        if (playlist.partTarget > 0)
            this.partLength = playlist.partTarget;
    }
    depth() {
        const least = performance.now() < this.aheadUntil ? 2 : 1;
        if (this.trips.length < 2)
            return least;
        const parts = medianOf(this.trips) / (this.partLength * 1000);
        return parts <= 0.25 ? least : Math.min(AHEAD, Math.ceil(parts) + 1);
    }
    roundTrip() {
        return this.trips.length < 2 ? null : medianOf(this.trips) / 1000;
    }
    trip(ms) {
        this.trips.push(ms);
        if (this.trips.length > 6)
            this.trips.shift();
    }
    take(msn, i, run) {
        const key = msn + '.' + i;
        const early = this.early.get(key);
        if (early) {
            this.early.delete(key);
            return early.part;
        }
        return quiet(this.part(msn, i, run));
    }
    askedEarly(msn) {
        for (const key of this.early.keys()) {
            if (key.startsWith(msn + '.'))
                return true;
        }
        return false;
    }
    drop(which = () => true) {
        for (const [key, early] of this.early) {
            if (!which(Number(key.slice(0, key.indexOf('.')))))
                continue;
            early.stop.abort();
            this.early.delete(key);
        }
    }
    async next(msn, i, run) {
        const depth = this.depth();
        const asked = performance.now();
        const part = this.take(msn, i, run);
        this.drop((m) => m < msn);
        for (let n = 1; n < depth; n++) {
            let m = msn, k = i + n;
            if (k >= this.segParts && i < this.segParts) {
                k -= this.segParts;
                m++;
            }
            if (m > msn && (this.wantSize !== null || k >= this.segParts))
                break;
            const key = m + '.' + k;
            if (this.early.has(key))
                continue;
            const { stop, over } = this.stoppable();
            const early = quiet(this.part(m, k, run, stop.signal, n));
            early.finally(over).catch(() => { });
            this.early.set(key, { part: early, stop });
        }
        const got = await part;
        if (got && run === this.run && depth === 1 && this.host.playing?.() && performance.now() - asked > this.partLength * 1250) {
            const rate = this.kind === 'video' ? this.rateSince(this.loadsAt, 1) : null;
            if (rate === null || rate >= this.needs(this.size))
                this.aheadUntil = performance.now() + 6000;
        }
        return got;
    }
    segEnded(parts) {
        this.segCounts.push(parts);
        if (this.segCounts.length > 3)
            this.segCounts.shift();
        this.segParts = Math.max(...this.segCounts);
    }
    async loaded(data) {
        const run = this.run;
        await this.append(data);
        if (run !== this.run)
            return;
        this.keep(data, true);
        this.switching = false;
        this.progress();
        this.cameNew(run);
        this.trim();
        this.host.changed();
        this.reached();
    }
    reached() {
        const ranges = this.ranges();
        if (ranges.length === 0)
            return;
        const end = ranges[ranges.length - 1][1];
        if (end > this.newest + 0.01) {
            this.newest = end;
            if (this.newestAt > 0 && Date.now() - this.newestAt >= BACK_PARTS * 1000 * this.partLength)
                this.backAt = Date.now();
            this.newestAt = Date.now();
        }
        this.host.edge(end);
    }
    silent(now = Date.now(), since = 0) {
        if (this.newestAt === 0)
            return null;
        if (this.flow && now - this.flow.last <= HELD_MS)
            return false;
        const trip = this.trips.length > 0 ? medianOf(this.trips) : 0;
        return now - Math.max(this.newestAt, since) > SILENT_MS + 1000 * this.partLength + 2 * trip;
    }
    async playlist(msn, part, run, own, size = this.size, key = false) {
        const base = this.dir(size) + 'index.m3u8';
        const whole = this.keyed(base, key);
        for (;;) {
            const asked = performance.now();
            const path = this.keyed(base + '?_HLS_msn=' + msn + '&_HLS_part=' + part + '&_HLS_skip=YES', key);
            const blocked = await this.readList(path, run, [503, 400], own, true);
            let p;
            if (blocked !== null) {
                p = parseMedia(blocked);
                if (p.skipped > 0 && msn < p.mediaSequence + p.skipped)
                    p = parseMedia(await this.text(whole, run, false, own));
            }
            else {
                p = parseMedia(await this.text(whole, run, false, own));
                const newest = p.segments.length > 0 ? p.segments[p.segments.length - 1].msn : -1;
                const stopped = this.kind === 'video' && this.behindOthers(p, size) > STOPPED_S;
                if (newest < msn && newest >= msn - 2 && !stopped) {
                    this.seen(p);
                    if (performance.now() - asked < REFUSED_PAUSE_MS)
                        await sleep(REFUSED_PAUSE_MS);
                    continue;
                }
            }
            this.seen(p);
            return p;
        }
    }
    async within(msn, run, size, ms, key = true) {
        if (ms === null)
            return this.playlist(msn, 0, run, undefined, size, key);
        const { stop, over } = this.stoppable();
        let late = false;
        const timer = setTimeout(() => {
            late = true;
            stop.abort();
        }, ms);
        try {
            return await this.playlist(msn, 0, run, stop.signal, size, key);
        }
        catch (e) {
            if (late)
                return null;
            throw e;
        }
        finally {
            clearTimeout(timer);
            over();
        }
    }
    spare() {
        const at = this.host.playhead(0);
        const has = at === null ? null : rangeAt(this.ranges(), at);
        if (has === null)
            return null;
        return 1000 * Math.max(this.partLength, has[1] - at - SWITCH_LEFT_S - 2 * (this.roundTrip() ?? 0));
    }
    stoppable(parent) {
        const stop = new AbortController();
        this.abort ?? (this.abort = new AbortController());
        const runs = parent ?? this.abort.signal;
        const halt = () => stop.abort();
        if (runs.aborted)
            halt();
        else
            runs.addEventListener('abort', halt);
        return { stop, over: () => runs.removeEventListener('abort', halt) };
    }
    webm() {
        return this.type === SOUND_WEBM;
    }
    async part(msn, i, run, own, ahead = 0) {
        try {
            let last = false, newest = false;
            let init = null;
            const data = await this.bytes(this.keyed(this.dir() + 'p' + msn + '.' + i + (this.webm() ? '.webm' : '.m4s')), run, (res, ms) => {
                last = res.headers.get(LAST_HEADER) === '1';
                init = res.headers.get(INIT_HEADER);
                newest = res.headers.get(NEWEST_HEADER) === '1';
                if (!newest)
                    this.trip(ms);
            }, own, ahead);
            return { data, last, init, newest };
        }
        catch (e) {
            if (e instanceof Refused && e.status === 404)
                return null;
            throw e;
        }
    }
    async loadInit(map, run, live, prepared) {
        const data = prepared ?? await this.bytes(this.dir() + (this.webm() ? map.replace(/\.mp4$/, '.webm') : map), run, (_, ms) => this.trip(ms));
        if (!live())
            return false;
        if (this.kind === 'audio')
            this.channels = opusChannels(data);
        await this.append(data);
        if (!live())
            return false;
        this.init = map;
        if (this.kind === 'video') {
            this.held.init(data);
            const before = this.setup;
            this.setup = map;
            if (before !== null && before !== map)
                this.sizesChanged(run);
        }
        return true;
    }
    sizesChanged(run) {
        if (this.sizesTimer !== null)
            clearTimeout(this.sizesTimer);
        this.sizesTimer = setTimeout(() => {
            this.sizesTimer = null;
            void this.readSizes(this.run);
        }, SIZES_AGAIN_MS);
        void this.readSizes(run);
    }
    async readSizes(run) {
        if (this.stopped || this.variants.length === 0)
            return;
        let sizes;
        try {
            sizes = playable(parseMaster(await this.text(this.track + '/master.m3u8', run, true)));
        }
        catch (e) {
            return;
        }
        if (run !== this.run || sizes.length === 0)
            return;
        this.ratesAt = Date.now();
        const same = sizes.length === this.variants.length && sizes.every((v, i) => v.uri === this.variants[i].uri);
        if (same)
            this.variants = sizes;
        else
            this.newSizes = sizes;
    }
    takeSizes() {
        const sizes = this.newSizes;
        this.newSizes = null;
        if (!sizes || this.size < 0)
            return;
        const size = sizes.findIndex((v) => v.uri === this.variants[this.size].uri);
        if (size < 0)
            return;
        this.variants = sizes;
        this.size = size;
        this.wantSize = null;
        this.unsure = null;
        this.stoppedSizes.clear();
        this.emptySizes.clear();
        this.host.log('chunks: ' + this.track + ' sizes now ' + sizes.map((v) => v.height + 'p').join(' '));
    }
    async whole(msn, run) {
        return this.reading(run, undefined, undefined, (signal, progress, retry) => this.wholeOnce(msn, run, signal, progress, retry));
    }
    async wholeOnce(msn, run, signal, progress, retry) {
        const asked = performance.now();
        let res;
        try {
            res = await this.get(this.keyed(this.dir() + 's' + msn + (this.webm() ? '.webm' : '.m4s')), run, [], signal, retry);
        }
        catch (e) {
            if (e instanceof Refused && e.status === 404)
                return false;
            throw e;
        }
        this.opened();
        try {
            this.trip(performance.now() - asked);
            progress();
            const reader = res.body?.getReader();
            if (!reader) {
                const data = await res.arrayBuffer();
                this.came(data.byteLength);
                if (run !== this.run)
                    return false;
                progress(true);
                await this.loaded(data);
                return true;
            }
            let pending = [];
            let pendingBytes = 0;
            let first = true;
            const bufferedEnd = () => this.ranges().pop()?.[1];
            const before = this.switching ? bufferedEnd() : undefined;
            for (;;) {
                const { done, value } = await reader.read();
                if (value?.byteLength) {
                    this.came(value.byteLength);
                    progress();
                }
                if (run !== this.run) {
                    await reader.cancel().catch(() => { });
                    return false;
                }
                if (value) {
                    pending.push(value);
                    pendingBytes += value.byteLength;
                }
                if (pendingBytes > 0 && (done || pendingBytes >= STREAM_PIECE)) {
                    const piece = join(pending, pendingBytes);
                    pending = [];
                    pendingBytes = 0;
                    progress(true);
                    this.partial = true;
                    await this.append(piece);
                    if (run !== this.run) {
                        await reader.cancel().catch(() => { });
                        return false;
                    }
                    this.keep(piece, first);
                    first = false;
                    if (this.switching && bufferedEnd() !== before)
                        this.switching = false;
                    this.progress();
                    this.cameNew(run);
                    this.host.changed();
                    this.reached();
                }
                if (done)
                    break;
            }
            if (!first)
                this.switching = false;
            this.partial = false;
            this.trim();
            return true;
        }
        finally {
            this.closed();
            if (this.partial && run === this.run)
                this.resetParser();
        }
    }
    async text(path, run, waits = false, own) {
        for (;;) {
            const text = await this.readList(path, run, waits ? [503] : [], own);
            if (text !== null)
                return text;
            await sleep(300);
        }
    }
    readList(path, run, pass, own, blocking = false) {
        return this.reading(run, own, blocking ? 0 : undefined, async (signal, progress, retry) => {
            const res = await this.get(path, run, pass, signal, retry);
            if (!res.ok) {
                await res.body?.cancel();
                return null;
            }
            progress();
            const reader = res.body?.getReader?.();
            return reader ? new TextDecoder().decode(await this.flowing(reader, progress, false)) : res.text();
        });
    }
    taken() {
        const out = { requests: this.asked, errors: this.refused, frames: this.element && this.kind === 'video' ? this.frames.take() : null };
        this.asked = 0;
        this.refused = {};
        return out;
    }
    freezeTotals() {
        return this.frames.totals();
    }
    async reading(run, own, ahead, read) {
        const trips = 3000 * (this.roundTrip() ?? 0);
        const idle = Math.max(PART_IDLE_MS, 1000 * this.partLength + trips);
        for (let attempt = 0;; attempt++) {
            const { stop, over } = this.stoppable(own);
            const wait = attempt === 0 ? idle + (ahead ?? 0) * this.partLength * 1000
                : attempt === 1 ? Math.max(700, trips)
                    : attempt === 2 ? (ahead !== undefined ? idle : Math.max(HELD_MS, idle * 2))
                        : Math.max(PART_HOLD_MS, idle * 2);
            let came = false, late = false, committed = false;
            let due = performance.now() + wait;
            const retry = () => { due = performance.now() + Math.max(idle, wait); };
            const watch = () => {
                const left = due - performance.now();
                if (left > 0)
                    timer = setTimeout(watch, Math.ceil(left));
                else if (ahead !== undefined && !came && this.noPartUntil > Date.now())
                    timer = setTimeout(watch, idle);
                else {
                    late = true;
                    stop.abort();
                }
            };
            let timer = setTimeout(watch, wait);
            const progress = (appended) => {
                came = true;
                if (appended)
                    committed = true;
                const ms = attempt < 2 ? idle : wait;
                due = performance.now() + ms;
            };
            try {
                return await read(stop.signal, progress, retry);
            }
            catch (e) {
                if (run !== this.run || (own ?? this.abort?.signal)?.aborted)
                    throw e;
                if (committed)
                    throw e;
                if (!late && !came)
                    throw e;
                this.refused['0'] = (this.refused['0'] ?? 0) + 1;
                const last = late ? (ahead !== undefined && !came ? 3 : 2) : 1;
                if (attempt >= last)
                    throw e;
            }
            finally {
                clearTimeout(timer);
                over();
            }
        }
    }
    async bytes(path, run, onHead, own, ahead) {
        return this.reading(run, own, ahead, async (signal, progress, retry) => {
            const asked = performance.now();
            const res = await this.get(path, run, [], signal, retry);
            this.opened();
            try {
                progress();
                onHead?.(res, performance.now() - asked);
                const reader = res.body?.getReader?.();
                return reader ? await this.flowing(reader, progress) : await res.arrayBuffer();
            }
            finally {
                this.closed();
            }
        });
    }
    async flowing(reader, progress, picture = this.kind === 'video') {
        const pieces = [];
        let size = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (value) {
                pieces.push(value);
                size += value.byteLength;
                if (value.byteLength)
                    progress?.();
                if (picture && value.byteLength)
                    this.came(value.byteLength, size === value.byteLength);
            }
            if (done)
                break;
        }
        return join(pieces, size);
    }
    opened() {
        if (this.inflight++ === 0)
            this.flow = { from: Date.now(), bytes: 0, last: Date.now() };
    }
    came(bytes, first = false) {
        const f = this.flow;
        if (!f)
            return;
        f.last = Date.now();
        if (first && this.inflight > 1 && f.bytes >= FLOW.minBytes && !f.parallel) {
            f.parallel = { at: f.last, bytes: f.bytes };
            f.checked = false;
        }
        f.bytes += bytes;
        const before = this.arrived[this.arrived.length - 1];
        if (!before || f.last - before.at > FLOW.gapMs)
            this.runFrom = f.last;
        this.arrived.push({ at: f.last, bytes });
        while (this.arrived[0].at < f.last - FLOW.freshMs)
            this.arrived.shift();
        if (!f.checked && f.last - this.runFrom >= (f.parallel ? FLOW.minMs : FLOW.freshMs) && f.last - (f.parallel?.at ?? f.from) >= FLOW.confirmMs
            && this.size >= 0 && this.size < this.variants.length - 1 && this.size === this.target && this.host.playing?.()) {
            f.checked = true;
            const rate = this.followingRate(Math.max(this.sizedAt, this.loadsAt), f.last);
            if (rate !== null && rate < this.needs(this.size, f.last))
                this.host.changed();
        }
    }
    closed() {
        this.inflight--;
        const f = this.flow;
        if (!f)
            return;
        if (f.bytes >= FLOW.minBytes && (this.inflight === 0 || f.last - f.from >= FLOW.minMs)) {
            this.sample(f.bytes, f.last - f.from);
            this.flow = this.inflight > 0 ? { from: f.last, bytes: 0, last: f.last } : null;
        }
        else if (this.inflight === 0)
            this.flow = null;
        else
            f.atClose = f.bytes;
    }
    get comes() {
        return this.inflight > 0;
    }
    freshRate(now = Date.now(), ms = FLOW.freshMs) {
        const last = this.arrived[this.arrived.length - 1];
        if (this.inflight === 0 || !last || now - last.at > FLOW.gapMs || now - this.runFrom < ms)
            return null;
        return this.arrived.reduce((sum, a) => now - a.at < ms ? sum + a.bytes : sum, 0) * 8 * 1000 / ms;
    }
    followingRate(since, now) {
        const f = this.flow;
        if (!f || f.from < since || f.bytes < FLOW.minBytes || f.last - f.from < FLOW.confirmMs)
            return null;
        const next = f.parallel;
        const rate = this.freshRate(now, next ? FLOW.minMs : FLOW.freshMs);
        if (rate === null)
            return null;
        if (next && this.inflight > 1 && next.at - f.from >= FLOW.confirmMs && f.last - next.at >= FLOW.confirmMs
            && f.bytes - next.bytes >= FLOW.minBytes) {
            return Math.max(rate, next.bytes * 8000 / (next.at - f.from), (f.bytes - next.bytes) * 8000 / (f.last - next.at));
        }
        const last = this.samples[this.samples.length - 1];
        if (!last || last.at < since || f.from < last.at)
            return null;
        return Math.max(last.rate, rate, f.bytes * 8000 / (f.last - f.from));
    }
    flowRate(since, now = Date.now()) {
        const f = this.flow;
        if (!f || f.from < since || now - f.from < FLOW.minMs || f.bytes < FLOW.minBytes || now - f.last > FLOW.quietMs)
            return null;
        return f.bytes * 8 * 1000 / (now - f.from);
    }
    sample(bytes, ms) {
        if (this.kind !== 'video' || bytes < FLOW.minBytes)
            return;
        const at = Date.now();
        const rate = bytes * 8 * 1000 / Math.max(1, ms);
        const own = this.variants[this.size];
        const next = this.variants[this.size - 1];
        let carries = this.source === 'screen' && ms <= SCREEN_QUICK_MS && own ? own.bandwidth * ABR.upMargin : 0;
        if (carries > 0 && next && this.takesOf(this.size - 1) !== null)
            carries = Math.min(carries, Math.max(next.bandwidth * ABR.burst * 0.99, this.needs(this.size)));
        this.samples.push({ rate: Math.max(rate, carries), at });
        if (this.samples.length > 12)
            this.samples.shift();
        this.measured = medianOf(this.samples.map((s) => s.rate));
        this.recent = medianOf(this.samples.slice(-3).map((s) => s.rate));
    }
    rateSince(since, last = Infinity) {
        const rates = this.samples.filter((s) => s.at >= since).map((s) => s.rate).slice(-last);
        return rates.length > 0 ? medianOf(rates) : null;
    }
    async get(path, run, pass = [], own, retry) {
        let renewed = false;
        for (let tries = 0;;) {
            if (run !== this.run)
                throw new Error('stopped');
            this.abort ?? (this.abort = new AbortController());
            const signal = own ?? this.abort.signal;
            this.asked++;
            this.requests++;
            let res;
            try {
                res = await fetch(this.host.base() + path, { signal, cache: 'no-store' });
            }
            catch (e) {
                if (signal.aborted)
                    throw e;
                this.refused['0'] = (this.refused['0'] ?? 0) + 1;
                if (tries >= ASK_AGAIN_MS.length)
                    throw e;
                retry?.();
                await sleep(ASK_AGAIN_MS[tries++]);
                if (signal.aborted)
                    throw e;
                continue;
            }
            if (!res.ok)
                this.refused[String(res.status)] = (this.refused[String(res.status)] ?? 0) + 1;
            if (res.ok) {
                this.host.good?.(res);
                return res;
            }
            if (pass.includes(res.status))
                return res;
            await res.body?.cancel();
            if ((res.status === 401 || res.status === 403) && !renewed && await this.host.renew(res.status)) {
                renewed = true;
                continue;
            }
            throw new Refused(res.status, path + ': ' + res.status);
        }
    }
    progress() {
        this.failingSince = null;
    }
    whenIdle() {
        const sb = this.sb;
        if (!sb || !sb.updating)
            return Promise.resolve();
        return new Promise((resolve) => sb.addEventListener('updateend', () => resolve(), { once: true }));
    }
    async append(data) {
        const sb = this.sb;
        if (!sb)
            return;
        const era = this.era;
        const goes = () => { if (era !== this.era)
            throw new Error('let go'); };
        await this.whenIdle();
        goes();
        try {
            sb.appendBuffer(data);
        }
        catch (e) {
            if (e.name !== 'QuotaExceededError')
                throw e;
            if (!await this.removeBefore(this.playhead() - 5))
                await this.empty();
            sb.appendBuffer(data);
        }
        this.received += data.byteLength;
        await this.whenIdle();
        goes();
    }
    keep(data, first) {
        if (this.kind !== 'video')
            return;
        if (first)
            this.held.begin();
        this.held.push(data);
    }
    trim() {
        const el = this.element;
        const sb = this.sb;
        if (!el || !sb || sb.updating)
            return;
        const ranges = this.ranges();
        const at = this.playhead();
        if (ranges.length > 0 && at - ranges[0][0] > KEEP_BEHIND + 10)
            void this.removeBefore(at - KEEP_BEHIND);
    }
    playhead() {
        return this.host.playhead() ?? this.element?.currentTime ?? 0;
    }
    nextKey(t) {
        return this.held.known ? this.held.after(t) : undefined;
    }
    async removeBefore(t) {
        const sb = this.sb;
        const first = this.ranges()[0];
        if (!sb || !first)
            return false;
        if (this.held.known) {
            const key = this.held.before(t);
            if (key === null)
                return false;
            t = upTo(key);
        }
        if (t <= first[0])
            return false;
        await this.whenIdle();
        try {
            sb.remove(first[0], t);
        }
        catch (e) {
            return false;
        }
        await this.whenIdle();
        this.held.from(t);
        return true;
    }
    async empty() {
        const sb = this.sb;
        const ranges = this.ranges();
        if (!sb || ranges.length === 0)
            return;
        await this.whenIdle();
        try {
            sb.remove(ranges[0][0], Infinity);
        }
        catch (e) {
            return;
        }
        await this.whenIdle();
        this.held.clear();
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
