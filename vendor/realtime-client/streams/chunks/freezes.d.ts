export declare const SCREEN_GAP_MS = 600;
export interface FrameReading {
    frames: number;
    freezes: number;
    freezeMs: number;
    hiddenMs: number;
}
export declare class FreezeWatch {
    private readonly now;
    private readonly least;
    private el;
    private handle;
    private playing;
    private last;
    private lastPresented;
    private gaps;
    private interrupted;
    private hiddenAt;
    private r;
    private all;
    constructor(now?: () => number, least?: number);
    totals(): {
        freezes: number;
        freezeMs: number;
    };
    static supported(el: HTMLMediaElement): boolean;
    start(el: HTMLMediaElement, playing: () => boolean): void;
    stop(): void;
    take(): FrameReading;
    frame(at: number, presented?: number): void;
    visibilityChanged(hidden: boolean, at?: number): void;
    interrupt: () => void;
    private visibility;
    private tick;
}
