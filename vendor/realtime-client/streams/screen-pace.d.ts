export declare const SCREEN_ROOM_FPS = 120;
export declare const SCREEN_MOST_FPS = 66;
export declare const SCREEN_LEAST_FPS = 30;
export declare const SCREEN_STILL_FPS = 15;
export declare const MOVED_FPS: number;
/**
 * A look at the sender: frames captured so far, and encoded so far by each size that is being sent, and whether the
 * browser holds one back for the processor's sake. It then captures fewer by itself, so the two counts agree. And the
 * largest size being sent, where the browser says so: its bytes so far, and the bits a second it may take.
 */
export interface PaceLook {
    captured: number;
    encoded: Record<string, number>;
    cpu: boolean;
    largest?: {
        rid: string;
        bytes: number;
        target: number;
    };
}
export declare function paceLook(report: RTCStatsReport): PaceLook | null;
export declare class ScreenPace {
    limit: number;
    /** How many a second to capture at least. */
    least: number;
    private until;
    private caught;
    private fresh;
    private since;
    private was;
    private short;
    private soft;
    private crowded;
    private calm;
    private hold;
    private fell;
    private rose;
    /** One look, about a second after the one before. Answers the limit to go by from here. */
    look(now: number, look: PaceLook): number;
    private catchUp;
    private owing;
    private to;
}
