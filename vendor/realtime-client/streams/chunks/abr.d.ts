import type { Variant } from "./m3u8.js";
export declare const ABR: {
    burst: number;
    burstWithinMs: number;
    upAfterMs: number;
    upCarriedMs: number;
    upMargin: number;
    upReserveMargin: number;
    upReserveS: number;
    switchPartS: number;
    holdMs: number;
    holdMaxMs: number;
    holdCarried: number;
    holdCarriedMost: number;
    holdKeptMs: number;
    keeps: number;
    shortMs: number;
    shortRecentMs: number;
    shortS: number;
    freshMs: number;
    triesFrom: number;
    tooSlowWithinMs: number;
    tooSlowCarriedStalls: number;
    tooSlowSoundWithinMs: number;
    settleMs: number;
    drainSoonS: number;
};
export interface AbrState {
    downAt: number;
    hold: number;
    smallStalls: number[];
    upTried: number | null;
    shortFrom: number | null;
}
export declare const newAbr: () => AbrState;
export interface AbrInput {
    now: number;
    variants: Variant[];
    size: number;
    fit: number;
    ranOut: boolean;
    soundOut?: boolean;
    room?: boolean;
    lastStallAt: number;
    sinceStall?: number | null;
    tried?: number | null;
    takes?: Array<number | null>;
    measured: number | null;
    recent?: number | null;
    coming?: number | null;
    following?: number | null;
    ahead?: number | null;
    trip?: number | null;
    sizedAt?: number;
    rising?: boolean;
    fresh?: boolean;
}
export interface AbrResult {
    state: AbrState;
    size: number;
    tooSlow: boolean;
    why: 'down' | 'drain' | 'up' | 'fit' | 'too slow' | null;
    kept?: boolean;
    wants?: number;
}
export declare const lowestRate: (a: number | null | undefined, b: number | null | undefined) => number | null;
export declare function fitOf(variants: ReadonlyArray<{
    height: number;
}>, height: number, enough?: number): number;
export declare const needOf: (size: Variant, takes: number | null | undefined) => number;
export declare const carriesUp: (size: Variant, takes: number | null | undefined, rate: number | null, margin?: number) => boolean;
export declare function abrStep(state: AbrState, input: AbrInput): AbrResult;
