/**
 * The description that arrived, with the most the connection's upload may be tried for (kbit/s), which is where
 * libwebrtc takes it from: the probes that raise its estimate stop at 5 Mbit/s on a connection that names no maximum,
 * and a shared screen that mostly stands still never sends enough to raise it otherwise.
 *
 * Said on Opus alone, as one section sets the whole connection's maximum and the last one applied wins: a video codec
 * whose format line changed is a different codec to Chrome, which then drops the one a sender was given
 * (encodings[].codec) and takes the first of the list. A Mac's screen went from VP9 to H.265 that way in the middle of a
 * call, and Safari's picture of it stood still 3 to 7 seconds (25 Dec 2026). Not RED, whose format line is a list of
 * payload types.
 */
export declare function withUploadMost(sdp: string, mostKbps: number): string;
/** Avoid a local offer when nothing in the current description can take the maximum. */
export declare function canMarkUpload(sdp?: string): boolean;
/** A description the connection holds, to be applied to it again: the candidates it lists are the connection's already. */
export declare function heldAgain(sdp: string): string;
