export declare class PictureBuffer {
    private times;
    private timescale;
    known: boolean;
    private rest;
    private skip;
    private parts;
    init(data: ArrayBuffer): void;
    begin(): void;
    push(data: ArrayBuffer | Uint8Array): void;
    private fragment;
    private add;
    sized(): void;
    takes(): number | null;
    before(t: number): number | null;
    after(t: number): number | null;
    from(t: number): void;
    clear(): void;
}
export declare const upTo: (key: number) => number;
