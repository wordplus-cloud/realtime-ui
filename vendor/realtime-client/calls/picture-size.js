export const PICTURE_SIZES = [
    { lines: 180, from: 0 },
    { lines: 270, from: 170 },
    { lines: 360, from: 230 },
    { lines: 540, from: 450 },
    { lines: 720, from: 1100 },
];
export const PICTURE_FRAMES_SHARE = 0.6;
export const PICTURE_WAIT_MS = 300;
export const PICTURE_FAR = 0.5;
export const PICTURE_ROOM = 1.1;
export const PICTURE_GROW_MS = 4000;
export const PICTURE_GREW_MS = 10000;
export const PICTURE_GROW_MAX_MS = 60000;
export function framesAsked(made, rate, overMs) {
    return made === null || rate === null ? made : Math.min(made, rate * overMs / 1000);
}
export function pictureDrops(r) {
    return r.produced !== null && r.produced > 0 && r.encoded < r.produced * PICTURE_FRAMES_SHARE;
}
export function pictureSuffers(r) {
    return pictureDrops(r) || (r.waitMs !== null && r.waitMs >= PICTURE_WAIT_MS);
}
export function shrinkFor(most, scale, lines) {
    return most > 0 && lines > 0 ? Math.max(1, scale * lines / most) : 1;
}
export class PictureSize {
    constructor() {
        this.at = 0;
        this.roomSince = null;
        this.grewAt = null;
        this.wait = PICTURE_GROW_MS;
    }
    get lines() {
        return this.at;
    }
    review(now, r) {
        if (r.estimate === null || !Number.isFinite(r.estimate) || r.estimate < 0) {
            this.interrupt();
            return false;
        }
        const estimate = r.estimate;
        if (this.at === 0 && this.grewAt !== null && now - this.grewAt > PICTURE_GREW_MS) {
            this.wait = PICTURE_GROW_MS;
            this.grewAt = null;
        }
        const takes = PICTURE_SIZES.filter((size) => size.lines <= r.lines).pop()?.from ?? 0;
        const suffers = pictureDrops(r) || (pictureSuffers(r) && estimate < takes * PICTURE_FAR);
        const fits = PICTURE_SIZES.filter((size) => size.from <= estimate).pop();
        const sent = r.lines > 0 && this.at > 0 ? Math.min(r.lines, this.at) : r.lines || this.at;
        if (suffers) {
            this.roomSince = null;
            if (sent > 0 && fits.lines < sent) {
                if (this.grewAt !== null && now - this.grewAt <= PICTURE_GREW_MS)
                    this.wait = Math.min(this.wait * 2, PICTURE_GROW_MAX_MS);
                this.grewAt = null;
                this.at = fits.lines;
                return true;
            }
            return false;
        }
        if (this.at === 0)
            return false;
        const next = PICTURE_SIZES.find((size) => size.lines > this.at);
        if (next && estimate < next.from * PICTURE_ROOM) {
            this.roomSince = null;
            return false;
        }
        if (this.roomSince === null)
            this.roomSince = now;
        if (now - this.roomSince < this.wait)
            return false;
        const last = PICTURE_SIZES[PICTURE_SIZES.length - 1];
        this.at = next && next.lines < last.lines ? next.lines : 0;
        this.grewAt = now;
        this.roomSince = null;
        return true;
    }
    interrupt() {
        this.roomSince = null;
    }
    reset() {
        this.at = 0;
        this.roomSince = null;
        this.grewAt = null;
        this.wait = PICTURE_GROW_MS;
    }
}
