import { type Chosen } from "./protocol.js";
export interface SharedPicture {
    id: string;
    sizes: ReadonlyArray<{
        lines: number;
        kbps: number;
    }>;
    wants: number;
    width: number;
    height: number;
}
export declare const SHARE: {
    alike: number;
    over: number;
};
export declare const usualKbps: (lines: number) => number;
export declare function shareLimit(chosen: Chosen | null | undefined, lines: number): number;
export interface Shared {
    at: ReadonlyMap<string, number>;
    limit: number;
    pictures: readonly SharedPicture[];
}
export declare function shareOut(pictures: readonly SharedPicture[], limit: number, held?: Shared | null): Shared;
