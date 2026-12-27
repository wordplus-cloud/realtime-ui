import type { Link, MemberSpec, Sink } from './channel.js';
/** How a shared namespace gets its one link on a connection: the hub's attach. */
export type LinkMaker = (spec: MemberSpec, sink: Sink) => Link;
export declare class SharedNamespace {
    private readonly onEmpty;
    private readonly sharers;
    private readonly link;
    private connected;
    private sid;
    private refusal;
    /** A move's readies under way: the new socket, and each sharer's `ready`. */
    private preparing;
    private closed;
    private readonly clock;
    /** Whether the socket's server was told nobody uses the tabs; a new socket's takes it that somebody does. */
    private told;
    /** The same of a move's new socket, until it takes over. */
    private toldNext;
    constructor(make: LinkMaker, first: MemberSpec, onEmpty: () => void);
    /** A sharer's attach: its own link, on the one socket. */
    join(spec: MemberSpec, sink: Sink): Link;
    /** The server told whether nobody uses the tabs, if it doesn't know already. */
    private tell;
    private leave;
    /** What the hub tells the one link, told to each sharer. */
    private sink;
    /** Every sharer's `ready` on the move's new socket (one without a ready answers at once), those that join meanwhile too. */
    private prepare;
}
