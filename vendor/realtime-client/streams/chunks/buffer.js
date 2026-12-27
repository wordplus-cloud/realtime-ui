const TAKES_S = 2;
const TAKES_PARTS = 2;
const SAME = 0.005;
const text = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const u32 = (b, at) => b[at] * 0x1000000 + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
function* boxes(b, from, to) {
    for (let at = from; at + 8 <= to;) {
        const size = u32(b, at);
        if (size < 8 || at + size > to)
            return;
        yield [text(b, at + 4), at + 8, at + size];
        at += size;
    }
}
export class PictureBuffer {
    constructor() {
        this.times = [];
        this.timescale = 0;
        this.known = false;
        this.rest = new Uint8Array(0);
        this.skip = 0;
        this.parts = [];
    }
    init(data) {
        const b = new Uint8Array(data);
        this.begin();
        for (let i = 0; i + 24 < b.length; i++) {
            if (text(b, i) !== 'mdhd')
                continue;
            this.timescale = u32(b, i + 4 + (b[i + 4] === 1 ? 20 : 12));
            return;
        }
        this.timescale = 0;
    }
    begin() {
        this.rest = new Uint8Array(0);
        this.skip = 0;
    }
    push(data) {
        let b = data instanceof Uint8Array ? data : new Uint8Array(data);
        if (this.rest.length > 0) {
            const whole = new Uint8Array(this.rest.length + b.length);
            whole.set(this.rest);
            whole.set(b, this.rest.length);
            b = whole;
        }
        let at = 0;
        for (;;) {
            const over = Math.min(this.skip, b.length - at);
            at += over;
            this.skip -= over;
            if (b.length - at < 8)
                break;
            const size = u32(b, at);
            if (size < 8) {
                this.skip = Infinity;
                at = b.length;
                break;
            }
            if (text(b, at + 4) === 'moof') {
                if (b.length - at < size)
                    break;
                this.fragment(b, at + 8, at + size);
                at += size;
                continue;
            }
            const last = this.parts[this.parts.length - 1];
            if (last && text(b, at + 4) === 'mdat')
                last.bytes += size;
            this.skip = size;
        }
        this.rest = b.slice(at);
    }
    fragment(b, from, to) {
        if (this.timescale === 0)
            return;
        for (const [traf, start, end] of boxes(b, from, to)) {
            if (traf !== 'traf')
                continue;
            let time = null;
            for (const [type, at, over] of boxes(b, start, end)) {
                if (type === 'tfdt')
                    time = b[at] === 1 ? u32(b, at + 4) * 0x100000000 + u32(b, at + 8) : u32(b, at + 4);
                if (type !== 'trun' || time === null)
                    continue;
                const flags = u32(b, at) & 0xffffff;
                if ((flags & 0x700) !== 0x700)
                    return;
                const count = u32(b, at + 4);
                let p = at + 8 + (flags & 0x1 ? 4 : 0) + (flags & 0x4 ? 4 : 0);
                const each = 12 + (flags & 0x800 ? 4 : 0);
                if (p + count * each > over)
                    return;
                const first = time;
                const keys = [];
                for (let i = 0; i < count; i++, p += each) {
                    if ((u32(b, p + 8) & 0x10000) === 0)
                        keys.push(time / this.timescale);
                    time += u32(b, p);
                }
                this.add(first / this.timescale, time / this.timescale, keys);
            }
        }
    }
    add(start, end, keys) {
        this.known = true;
        this.parts.push({ s: end - start, bytes: 0 });
        if (this.parts.length > 12)
            this.parts.shift();
        this.times = [...this.times.filter((t) => t < start - SAME), ...keys, ...this.times.filter((t) => t >= end - SAME)];
    }
    sized() {
        this.parts = [];
    }
    takes() {
        if (this.parts.length < TAKES_PARTS)
            return null;
        const over = (parts) => parts.reduce((n, p) => n + p.bytes, 0) * 8 / Math.max(0.001, parts.reduce((n, p) => n + p.s, 0));
        let from = this.parts.length;
        for (let s = 0; from > 0 && s < TAKES_S;)
            s += this.parts[--from].s;
        return Math.max(over(this.parts.slice(from)), over(this.parts.slice(-TAKES_PARTS)));
    }
    before(t) {
        let newest = null;
        for (const k of this.times)
            if (k <= t)
                newest = k;
        return newest;
    }
    after(t) {
        return this.times.find((k) => k > t + SAME) ?? null;
    }
    from(t) {
        this.times = this.times.filter((k) => k >= t - SAME);
    }
    clear() {
        this.times = [];
        this.parts = [];
        this.begin();
    }
}
export const upTo = (key) => key - SAME;
