/** The sizes, by their shorter side, and the estimate from which each is sent, kbps. */
export declare const PICTURE_SIZES: ReadonlyArray<{
    lines: number;
    from: number;
}>;
/** Of the frames that were to go out, the share encoded under which the picture suffers. */
export declare const PICTURE_FRAMES_SHARE = 0.6;
/** How long its packets wait before they go out, ms, from which it suffers. */
export declare const PICTURE_WAIT_MS = 300;
/** Under this share of what the size takes, packets waiting are enough to give it up. */
export declare const PICTURE_FAR = 0.5;
/** How much over what the next size takes the estimate has to be, and for how long, before the picture grows. */
export declare const PICTURE_ROOM = 1.1;
export declare const PICTURE_GROW_MS = 4000;
/** Trouble within this of having grown was the growing's, and doubles the wait, up to PICTURE_GROW_MAX_MS. */
export declare const PICTURE_GREW_MS = 10000;
export declare const PICTURE_GROW_MAX_MS = 60000;
export interface PictureFlow {
    /** Frames that were to go out since the last reading (framesAsked), and those encoded of them; null not known. */
    produced: number | null;
    encoded: number;
    /** How long a packet waited since the last reading before it went out, ms, on average; null not known. */
    waitMs: number | null;
}
export interface PictureReading extends PictureFlow {
    /** The sender's estimate, kbps; null where the browser gives none: then nothing is done. */
    estimate: number | null;
    /** The shorter side of what is encoded now, lines; 0 not known. */
    lines: number;
}
/**
 * Of the frames the camera made, those that were to go out: a small tile asks for 15 a second, and half of a camera's 30
 * left out for it are not dropped. `rate` is the most a second that may go out: null no limit, 0 a paused picture.
 */
export declare function framesAsked(made: number | null, rate: number | null, overMs: number): number | null;
/** Whether the picture's frames are dropped before the encoder. */
export declare function pictureDrops(r: PictureFlow): boolean;
/** Whether the picture suffers: its frames dropped, or its packets waiting to go out. */
export declare function pictureSuffers(r: PictureFlow): boolean;
/**
 * How much smaller than its capture the camera has to be sent for `most` lines, from the scale it is sent at now and the
 * lines that come out of it. Measured from there, as the other side may have asked for a smaller picture already and the
 * browser makes it smaller by itself on top: 540 lines by a third and by a half were 90.
 */
export declare function shrinkFor(most: number, scale: number, lines: number): number;
export declare class PictureSize {
    private at;
    private roomSince;
    private grewAt;
    private wait;
    /** The most lines the shorter side may have; 0 no limit. */
    get lines(): number;
    /** One reading. Answers whether `lines` changed. */
    review(now: number, r: PictureReading): boolean;
    /** A missing or ineligible reading breaks the run of good ones. */
    interrupt(): void;
    /** The camera was turned off, or another took its place. */
    reset(): void;
}
