export declare const WEAK: {
    everyMs: number;
    looks: number;
    looksMs: number;
    dropped: number;
    shownFps: number;
    fewFps: number;
    played: number;
    settleMs: number;
    sentMs: number;
    hurries: number;
    stoodMs: number;
    blankMs: number;
    stoodOfMs: number;
    loaded: number;
    apartMs: number;
    landMs: number;
    holdMs: number;
    holdMaxMs: number;
    keptMs: number;
};
export interface WeakLook {
    now: number;
    total: number;
    dropped: number;
    size: number;
    smallest: number;
    sizedAt: number;
    sentAt: number;
    playing: boolean;
    time: number;
    ahead: number;
    rate: number;
    seeking?: boolean;
}
export declare class DeviceWatch {
    readonly of: string;
    /** The largest size this device draws, an index of sizes largest first: 0, any of them. */
    floor: number;
    /** Its browser drew not one frame of it, at whatever size, in as long as tells a device too weak for its size. */
    blank: boolean;
    /** What it went down by, for the log. */
    sign: string;
    private was;
    private bad;
    private badAt;
    private seen;
    private last;
    private late;
    private sent;
    private again;
    private landed;
    private until;
    private hold;
    private lifted;
    /** @param of the sizes it judges, by name */
    constructor(of?: string);
    /** Answers the size it went down from here, or null. */
    look(l: WeakLook): number | null;
    /** It dropped frames just now, too few times yet for a smaller size: a stall by then is the device's, whatever its
     * connection carries. */
    struggles(now: number): boolean;
    private forget;
    private stood;
    private drops;
}
