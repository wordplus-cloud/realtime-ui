import type { ChunkClient } from "../protocol.js";
export declare function browserOf(ua: string): string;
export declare function systemOf(ua: string, touch?: number): {
    os: string;
    device: string;
    type: ChunkClient['deviceType'];
};
export declare function describeClient(app?: {
    name: string;
    version: string;
}, client?: string): Promise<ChunkClient>;
