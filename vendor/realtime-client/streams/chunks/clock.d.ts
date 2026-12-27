export interface ElementView {
    id: string;
    kind: 'video' | 'audio';
    currentTime: number;
    paused: boolean;
    ranges: Array<[number, number]>;
    rate?: number;
    seekingMs?: number;
    stands?: true;
    farKeys?: true;
    nextKey?: number | null;
}
export type ClockPhase = 'starting' | 'playing' | 'buffering';
export interface ClockState {
    phase: ClockPhase;
    stalledAt: number | null;
    stalls: number;
    stalledMs: number;
    startingSince?: number | null;
    startingUntil?: number | null;
    startingGrewAt?: number | null;
    held?: number;
    steadySince?: number | null;
    startStalls?: number;
    catching?: boolean;
    slowing?: boolean;
    recoveredAt?: number | null;
    recoverWait?: number;
    jumps?: Record<string, {
        at: number;
        ahead: number;
        near?: true;
    }>;
    chases?: Record<string, number>;
}
export type ClockAction = {
    type: 'play';
    ids: string[];
} | {
    type: 'pause';
    ids: string[];
} | {
    type: 'seek';
    id: string;
    time: number;
} | {
    type: 'rate';
    id: string;
    rate: number;
};
export interface ClockInput {
    now: number;
    elements: ElementView[];
    edge: number | null;
    delay: number;
    toLive?: boolean;
    catchUp?: boolean;
    reserve?: number;
    chosen?: boolean;
    startLate?: number;
}
export declare const CLOCK: {
    lowWater: number;
    resume: number;
    reserveWait: number;
    reserveRate: number;
    reserveShort: number;
    startAhead: number;
    startLate: number;
    startWait: number;
    startGrowing: number;
    maxGap: number;
    holeWait: number;
    videoJump: number;
    videoNudge: number;
    videoRate: number;
    videoLand: number;
    videoAheadMost: number;
    videoWait: number;
    chaseWithin: number;
    chaseFar: number;
    chaseAbove: number;
    chaseFor: number;
    chaseRate: number;
    chaseMs: number;
    audioJump: number;
    audioLand: number;
    audioLandWithin: number;
    audioAheadMost: number;
    standMs: number;
    maxBehind: number;
    catchUpRate: number;
    catchUpSteady: number;
    catchUpAbove: number;
    catchUpTo: number;
    catchUpPerStall: number;
    catchUpStallsMost: number;
    jumpAbove: number;
    jumpSteady: number;
    recoverAbove: number;
    recoverSteady: number;
    recoverSteadyMost: number;
};
export declare function newClock(): ClockState;
export declare function rangeAt(ranges: Array<[number, number]>, t: number): [number, number] | null;
export declare function aheadOf(el: ElementView, t?: number): number;
export declare function leaderOf(elements: ElementView[]): ElementView | null;
export declare function startPoint(elements: ElementView[], edge: number | null, delay: number, patient?: boolean, late?: number): number | null;
export declare function step(state: ClockState, input: ClockInput): {
    state: ClockState;
    actions: ClockAction[];
    jumped?: number;
    recovered?: boolean;
    over?: number;
};
export declare function goesOnTo(e: ElementView, t: number): boolean;
export declare function catchUpTarget(state: ClockState, delay: number, reserve?: number): number;
