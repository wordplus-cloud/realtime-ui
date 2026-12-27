export declare const ROOM_VIDEO_MS = 2000;
export declare const ROOM_MIN_MS = 300;
export declare function cleanDelay(s: unknown): number | null;
export declare const webrtcHoldMs: (delay: number | null) => number;
export declare function fillSound(receiver: RTCRtpReceiver, hold: number, play: () => void, picture: (ms: number | null) => boolean): () => void;
