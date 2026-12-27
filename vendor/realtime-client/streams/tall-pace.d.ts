/**
 * Whether this computer keeps up with a picture of more than Full HD while it goes out:
 * 1440p and Ultra HD, a camera's or a shared screen's. An encoder that cannot gives a few frames a second and says
 * nothing of it: Chrome on an M1 Max sending three sizes of a 3840 by 2160 picture in H.264, all in VideoToolbox, gave its
 * largest 5 to 13 frames a second of 30 with no limit named, and a page of text scrolled at 1440p in software came at
 * about one. Every viewer of that size then watches a slide show, where the size below plays. So the picture that keeps
 * falling short is brought down a size, Ultra HD to 1440p and 1440p to Full HD, and never up again while it is out: each
 * step is a change every viewer sees. Its viewers then count as that size does, as the cloud goes by what is sent.
 *
 * Full HD and under stay with the browser's own adaptation and the screen's pace (screen-pace.ts).
 */
import type { PaceLook } from "./screen-pace.js";
/** How often a picture above Full HD is looked at. */
export declare const TALL_LOOK_MS = 2000;
/** From its first frames, or a step down, until its frames count: the encoder starts, and the bandwidth estimate climbs. */
export declare const TALL_SETTLE_MS = 8000;
/** The lines a picture is brought down to from `lines`, its shorter side, or null at Full HD and under. */
export declare function lowerLines(lines: number): number | null;
export declare class TallPace {
    private since;
    private was;
    private short;
    /** One look at its sender. Answers whether to bring it down a size now. */
    look(now: number, look: PaceLook | null): boolean;
    private restart;
}
