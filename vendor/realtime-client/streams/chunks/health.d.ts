import type { ChunkHealth } from "../protocol.js";
type Pressure = NonNullable<ChunkHealth['cpu']>;
export declare const HANG_MS = 200;
export declare class ChunkHealthWatch {
    private readonly now;
    private c;
    private battery?;
    private stops;
    private machineSaid;
    private static gpu?;
    constructor(now?: () => number);
    start(): void;
    stop(): void;
    longTask(ms: number): void;
    pressureChanged(state: Pressure, now?: number): void;
    visibilityChanged(hidden: boolean, now?: number): void;
    troubled(): boolean;
    reading(now?: number): Promise<ChunkHealth>;
    private fresh;
    private accountPressure;
    private static machine;
    private static gpuName;
}
export {};
