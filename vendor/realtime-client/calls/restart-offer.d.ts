/** Whether Firefox wrote this description. */
export declare function fromFirefox(sdp: string | null | undefined): boolean;
/** An offer that names the DTLS role this side has by the two descriptions in force, or the offer as it was when they do not say. */
export declare function inItsRole(offer: string, local: string | null | undefined, remote: string | null | undefined): string;
