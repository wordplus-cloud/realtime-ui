/** A sender's frames captured so far, and those encoded so far in each size that is on and has bits to send. */
export interface SizeLook {
    captured: number;
    encoded: Record<string, number>;
}
export declare function sizeLook(report: RTCStatsReport, rids?: string[]): SizeLook | null;
export declare class HungSizes {
    private sizes;
    private tried;
    /** One look, about a second after the one before. Answers the sizes to turn off and on again. */
    look(now: number, look: SizeLook): string[];
}
/**
 * A size turned off and on again, the rest of what it goes out with untouched. The RTC client writes the same parameters
 * as the node turns sizes on and off, and a write is refused where another came since the parameters were read. Refused
 * before it is off, it is left for another look. Once it is off, on again is tried until it is. Answers whether it was.
 */
export declare function putOnAgain(sender: RTCRtpSender, rid: string): Promise<boolean>;
/** The sizes of each picture that goes out (senders), looked at each second until the answer is called. */
export declare function watchSizes(senders: () => RTCRtpSender[], onHung?: (sender: RTCRtpSender, rid: string) => void): () => void;
