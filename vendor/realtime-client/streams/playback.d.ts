import type { Room, Track, TrackPublication } from "@wordplus/rtc-client";
import type { AudioIn, ChunksIn, LayerQuality, MediaServer, PictureLayer, PlaybackEvent, PlaybackEventKind, PlaybackSession, PlaybackStats, PictureIn, SoundIn, TransportIn, VideoIn } from "./playback-types.js";
import type { HoldLook } from "./hold.js";
import type { ChunkLook } from "./chunks/session.js";
export type { AudioIn, ChunksIn, LayerQuality, MediaServer, PictureLayer, PlaybackEvent, PlaybackEventKind, PlaybackSession, PlaybackStats, PictureIn, SoundIn, TransportIn, VideoIn };
export type Stat = Record<string, unknown> & {
    type?: string;
    id?: string;
};
export type StatsTrack = Track & {
    getRTCStatsReport?: () => Promise<RTCStatsReport | undefined>;
};
export interface PlayLook extends HoldLook {
    got: number;
    height: number;
    sizeFreezes: number;
    sizeFrozenMs: number;
    sound: {
        samples: number;
        madeUp: number;
        stretched: number;
    };
    chunks?: boolean;
}
export declare const num: (v: unknown) => number;
export declare function codecName(codec: string | null): string | null;
export declare function chunkLayers(sizes: ReadonlyArray<{
    width: number;
    height: number;
}>): PictureLayer[];
export declare function chunkLayerAt(size: number, sizes: ReadonlyArray<unknown>): number;
export declare function chunkChoice(choice: LayerQuality, sizes: ReadonlyArray<{
    width: number;
    height: number;
}>): number;
export declare function layersOf(publication: TrackPublication | undefined): PictureLayer[];
export declare function choosableLayers(layers: PictureLayer[]): PictureLayer[];
export declare function chosenLayer(choice: LayerQuality, layers: PictureLayer[]): LayerQuality;
export declare class PlaybackMonitor {
    private readonly onStalled;
    private readonly now;
    private events;
    private session;
    private room;
    private server;
    private timer;
    private sampling;
    private before;
    private motion;
    private video;
    private audio;
    private videos;
    private sounds;
    private transport;
    private chunkSource;
    private chunkBefore;
    private chunkFrozen;
    private chunks;
    private joiningAt;
    private joinedAt;
    private initialHold;
    private lastFrames;
    private progressAt;
    private stalledSince;
    private slow;
    onTooSlow: (() => void) | null;
    onLook: ((look: PlayLook) => void) | null;
    onNote: ((event: PlaybackEvent) => void) | null;
    constructor(onStalled: (stalled: boolean) => void, now?: () => number);
    note(kind: PlaybackEventKind, detail?: string): void;
    joining(): void;
    begin(room: Room, url: string, holdMs?: number): void;
    beginChunks(look: () => ChunkLook): void;
    stalled(stalled: boolean): void;
    end(): void;
    snapshot(): PlaybackStats;
    sampleChunks(look: ChunkLook): void;
    private schedule;
    sample(room: Room): Promise<void>;
    private resized;
    private moving;
    private follow;
    private followSlow;
    private resume;
    private read;
}
export declare function pairOf(stats: Map<string, Stat>): Stat | undefined;
export declare function transportOf(stats: Map<string, Stat>): TransportIn | null;
