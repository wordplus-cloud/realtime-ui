/**
 * Whether anybody is using this browser's pages of the site, for Away without picking it:
 * the realtime server shows a user Away once every connection of theirs says nobody is, and online again the moment one
 * is used. It never learns after how long: the clock is here.
 *
 * - **`Activity`** is a page's part: it notices the page used and says so in marks (`ActivityMark`), a few a minute at
 *   most. Nothing listens until a product gives it a time with `set()`, as `rooms().activity` does.
 * - **`ActivityClock`** joins the marks of every tab on one connection, where the connection is: in the connector's
 *   SharedWorker, whose timers a hidden tab's throttling doesn't reach, or in the page. share.ts has one for each
 *   namespace tabs share, and Better Messages' own worker one for its socket.
 *
 * A tab that never sent a mark (an older copy of this package, a product that doesn't turn it on) keeps the connection
 * in use, as nobody can tell whether it is.
 */
/** What a page says of its use. Crosses between copies of this package: its fields only grow. */
export interface ActivityMark {
    /** When the page was last used, ms; 0 for not at all, as an app put away. */
    at: number;
    /** How long after the last use of any page nobody is using them, ms; 0 for never. */
    after: number;
    /** In use until then whatever `at` says, ms: a call, or a video watched with the hands off the mouse. */
    until?: number;
}
/** A page says again that it is used at most this often, or four times in the time Away takes, if that is sooner. */
export declare const ACTIVITY_WINDOW_MS = 10000;
/** How long a page's hold lasts unless said again, and how often it is: a hidden page's timers run once a minute. */
export declare const HOLD_MS = 150000;
export declare class ActivityClock {
    private readonly onChange;
    /** Each tab on the connection with its last mark; null for one that hasn't sent any. */
    private readonly tabs;
    /** When a tab since closed was last used. */
    private past;
    /** The time as the last tab to bring a new one has it, so an old page doesn't bring back what the user changed. */
    private after;
    private last;
    private timer;
    /** `onChange` hears whether the pages are unused each time that changes. */
    constructor(onChange: (idle: boolean) => void);
    /** A tab on the connection, in use until its first mark says. */
    here(tab: unknown): void;
    mark(tab: unknown, mark: ActivityMark): void;
    gone(tab: unknown): void;
    /** Whether nobody is using any of the pages, as of now. */
    get idle(): boolean;
    stop(): void;
    /** How long until nobody is using them if nothing more is said, ms: 0 already, null never. */
    private idleIn;
    /** Looks at it now, and again when it would turn. */
    private look;
}
export interface ActivitySettings {
    /** How long without use until the user shows as Away, ms; 0 for never. */
    after: number;
    /** The page is an app's: put away (hidden), it is out of use at once, not after `after`. */
    app?: boolean;
}
interface Listened {
    addEventListener(event: string, fn: (event: any) => void, options?: unknown): void;
    removeEventListener(event: string, fn: (event: any) => void, options?: unknown): void;
}
/** As much of a page's window as `Activity` uses. */
export interface PageLike extends Listened {
    document?: Listened & {
        readonly visibilityState?: string;
    };
}
export declare class Activity {
    private readonly send;
    private readonly page;
    private settings;
    /** When the last mark went out that said the page is used. */
    private saidAt;
    private holds;
    private holdTimer;
    private pointer;
    /** `send` gets each mark, for the clock of the page's connection. */
    constructor(send: (mark: ActivityMark) => void, page?: PageLike | null);
    /**
     * Turns it on, or changes it: the site's setting or the user's own. The page counts as used now, as somebody just
     * opened it or changed the setting. With `after` 0 the user never shows as Away from here.
     */
    set(settings: ActivitySettings): this;
    /** The page is used in a way its events don't show: in a frame, or on a device an app hears. */
    used(): void;
    /**
     * In use until the function it returns is called, with nobody touching the page: a call, a video. A page that is
     * gone without calling it lets go by itself.
     */
    hold(): () => void;
    /** Out of use now, as an app put away, until it is used again. Nothing while held. */
    leave(): void;
    /** Stops listening. The last mark stands. */
    stop(): void;
    private get hidden();
    private letGo;
    /** Says the page is used now. */
    private say;
    private listen;
    private readonly onUse;
    private readonly onVisible;
}
export {};
