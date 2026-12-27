export interface Variant {
    uri: string;
    width: number;
    height: number;
    codec: string;
    bandwidth: number;
    average: number | null;
}
export declare function parseMaster(text: string): Variant[];
export interface Part {
    msn: number;
    index: number;
    uri: string;
    duration: number;
    independent: boolean;
}
export interface Segment {
    msn: number;
    map: string | null;
    start: number;
    parts: Part[];
    done: boolean;
    duration: number;
    gap: boolean;
}
export interface MediaPlaylist {
    mediaSequence: number;
    partTarget: number;
    segments: Segment[];
    hint: {
        msn: number;
        index: number;
    } | null;
    skipped: number;
    others: Array<{
        uri: string;
        msn: number;
        part: number;
    }>;
}
export declare const CHUNK_EPOCH_MS: number;
export declare function parseMedia(text: string): MediaPlaylist;
export declare function edgeOf(playlist: MediaPlaylist): number | null;
export declare function aheadOfThis(playlist: MediaPlaylist, segment: number): Map<string, number>;
