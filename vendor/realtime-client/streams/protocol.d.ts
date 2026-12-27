export declare const GRANT_AUDIENCE = "live-stream";
export declare const GRANT_KEY_LABEL = "live-stream grant v1";
export declare const GRANT_MAX_LIFETIME_S: number;
export declare const STREAM_ID: RegExp;
export declare const USER_ID: RegExp;
export declare const LANG: RegExp;
export declare const JOIN_PATH = "/live-stream/v1/join";
export declare const WHIP_PATH = "/live-stream/v1/whip";
export declare const INGEST_IDENTITY = "ingest";
export declare const LIVE_PATH = "/live-stream/v1/live";
export declare const REACTIONS_PATH = "/live-stream/v1/reactions";
export declare const DELAY_PATH = "/live-stream/v1/delay";
export declare const CHAT_MAX = 500;
export declare const SLOW_MAX_S = 300;
export declare const REACTIONS: readonly ["❤️", "👏", "😂", "😮", "🔥"];
export declare const REACTION_EMOJI: Readonly<Record<string, string>>;
export declare const CHOSEN_MAX_SIDE = 720;
export declare const chosenMaxSide: (sides: readonly number[]) => number;
export type Role = 'host' | 'guest' | 'viewer';
export type Source = 'camera' | 'microphone' | 'screen';
export type Quality = '720p' | '1080p';
export type Resolution = Quality | '1440p' | '2160p';
export type Detail = 'standard' | 'high';
export declare const CHOICE_KBPS: Readonly<Record<Resolution, Readonly<Record<Detail, number>>>>;
export declare const ENCODER_MOST: Resolution;
export declare const INCLUDED_KBPS = 5000;
export declare const WEIGHTS: ReadonlyArray<readonly [kbps: number, weight: number]>;
export declare const WEIGHT_STEP_KBPS = 3400;
export declare const WEIGHT_MAX = 20;
export declare const weightOf: (kbps: number) => number;
export type ChatRight = 'write' | 'read';
export type Reaction = string;
export interface GrantClaims {
    iss: string;
    aud?: typeof GRANT_AUDIENCE;
    str: string;
    role: Role;
    sub?: string;
    name?: string;
    avatar?: string;
    lang?: string;
    chat?: ChatRight;
    mod?: boolean;
    src?: Source[];
    q?: Exclude<Resolution, '2160p'>;
    d?: 'standard';
    stage?: boolean;
    offline?: 'open' | 'closed';
    links?: boolean;
    fresh?: boolean;
    people?: 'all' | 'mods';
    viewers?: 'all' | 'mods';
    reactions?: boolean;
    track?: boolean;
    autostart?: boolean;
    cost?: boolean;
    org?: string[];
    iat?: number;
    exp: number;
}
export declare const CLAIM_ORDER: readonly ["iss", "aud", "str", "role", "sub", "name", "avatar", "lang", "chat", "mod", "src", "q", "d", "stage", "offline", "links", "fresh", "people", "viewers", "reactions", "track", "autostart", "cost", "org", "iat", "exp"];
export type StreamPhase = 'idle' | 'live' | 'ended';
export interface StreamState {
    id: string;
    state: StreamPhase;
    started_at: number | null;
    ended_at: number | null;
    encoder_lost_at?: number;
    encoder_over?: {
        width: number;
        height: number;
    };
    delay?: number;
    chosen?: Chosen;
}
export interface Chosen {
    quality: Resolution;
    detail: Detail;
}
export interface LiveStream {
    id: string;
    started_at: number;
    viewers: number;
}
export interface You {
    identity: string;
    role: Role;
    name: string;
    chat: ChatRight;
    mod: boolean;
    stage?: boolean;
    src?: Source[];
    quality?: Quality;
    allowed?: {
        quality: Resolution;
        detail: Detail;
    };
    chosen?: {
        quality: Resolution;
        detail: Detail;
    };
    offline?: 'open' | 'closed' | null;
    links?: boolean;
    people?: boolean;
    cost?: boolean;
}
export interface Person {
    identity: string;
    name: string;
    avatar: string | null;
    role: Role;
    timeoutUntil?: number;
    kind?: PersonKind;
}
export type PersonKind = 'member' | 'chat_guest' | 'visitor';
export interface Banned {
    identity: string;
    name: string;
    avatar: string | null;
    at: number | null;
}
export interface MediaSeat {
    url: string;
    token: string;
}
export interface JoinReply {
    ok: true;
    stream: StreamState;
    you: You;
    media: MediaSeat;
    chunks?: ChunksLink;
    audience?: number;
    chat: {
        url?: string;
        path: string;
        namespace: string;
        token: string;
        multi?: boolean;
    };
    usage?: Usage | null;
}
export interface ChunksLink {
    url: string;
    expires: number;
    origin?: ChunksOrigin;
}
export type ChunksOrigin = 'mesh' | 'overflow';
export interface Usage {
    included_left_seconds: number | null;
    credits_left: number | null;
    borrowed_seconds?: number | null;
    allowance_seconds?: number | null;
    admit: boolean;
    unmetered_viewers?: number | null;
    buy_url: string | null;
    credit_price?: CreditPrice | null;
    rtmp_per_minute?: Partial<Record<Resolution, number>> | null;
    at: number;
}
export interface CreditPrice {
    per_1000: number;
    currency: string;
}
export interface StreamCost {
    at: number;
    viewers: number;
    counted: number;
    unmetered: number | null;
    rate: number;
    beside_rate?: number;
    stream: {
        viewers: number;
        weight: number;
        counted: number;
        rate: number;
        credits: number;
        beside?: CostItem[];
    } | null;
}
export interface CostItem {
    kind: 'recording' | 'rtmp' | (string & {});
    rate: number;
    credits: number;
}
export declare const CHECK_PATH = "/live-stream/v1/check";
export type JoinError = 'bad_request' | 'bad_grant' | 'expired' | 'not_licensed' | 'not_included' | 'wrong_origin' | 'banned' | 'rate' | 'no_hours' | 'server';
export interface JoinFailure {
    ok: false;
    error: JoinError;
    retry_after?: number;
}
export interface ChatMessage {
    id: string;
    from: {
        id: string;
        name: string;
        avatar: string | null;
        role: Role;
    };
    text: string;
    at: number;
}
export interface Hand {
    identity: string;
    name: string;
    at: number;
}
export interface Layout {
    mode: 'grid' | 'speaker' | 'spotlight';
    identity: string | null;
    corner?: Corner;
}
export interface Corner {
    x: number;
    y: number;
}
export declare const LAYOUTS: readonly ["grid", "speaker", "spotlight"];
export declare const TIMEOUT_MIN_S = 60;
export declare const TIMEOUT_MAX_S: number;
export declare const TRACE_LINE_MAX = 300;
export declare const TRACE_BATCH_MAX = 50;
export declare const TRACE_EVERY_MS = 5000;
export declare const TRACE_SESSION_MAX = 1000;
export declare const PLAYED_EVERY_MS = 10000;
export declare const PLAYED_SILENT_MS = 60000;
export declare const PLAYED_MIN_MS = 3000;
export declare const PLAYED_MAX_BYTES = 6000;
export declare const PLAYED_TRACKS_MAX = 16;
export interface ChunkPlayed {
    span: number;
    node: string;
    origin: ChunksOrigin;
    behindMs: number | null;
    aheadMs: number;
    stalls: number;
    stalledMs: number;
    kbps: number;
    speedKbps?: number;
    rttMs?: number;
    requests: number;
    errors?: Record<string, number>;
    rate?: number;
    quality?: 'excellent' | 'good' | 'poor' | 'lost';
    tracks: ChunkPlayedTrack[];
    client?: ChunkClient;
    health?: ChunkHealth;
}
export interface ChunkPlayedTrack {
    from: string;
    sid: string;
    kind: 'video' | 'audio';
    source: 'camera' | 'microphone' | 'screen' | 'screen_audio';
    codec?: string;
    kbps: number;
    height?: number;
    heights?: number[];
    fps?: number;
    dropped?: number;
    freezes?: number;
    freezeMs?: number;
    hiddenMs?: number;
    channels?: number;
}
export interface ChunkClient {
    browser?: string;
    os?: string;
    device?: string;
    deviceType?: 'phone' | 'tablet' | 'desktop';
    network?: string;
    netQuality?: string;
    app?: string;
    appVersion?: string;
    realtimeClient?: string;
}
export interface ChunkHealth {
    cpu?: 'nominal' | 'fair' | 'serious' | 'critical';
    cpuMs?: number;
    hangs?: number;
    hangMs?: number;
    hiddenMs?: number;
    battery?: boolean;
    machine?: {
        cores?: number;
        memGb?: number;
        gpu?: string;
    };
}
export interface Hello {
    stream: StreamState;
    you: You;
    viewers: number;
    peak?: number;
    slow: number;
    history: ChatMessage[];
    hands: Hand[];
    pinned?: ChatMessage | null;
    layout?: Layout;
    timeout?: number | null;
    reactions?: boolean;
    hidden?: HiddenPictures;
    cost?: StreamCost;
}
export type HiddenPictures = 'low' | 'pause';
export type Ack<T extends object = {}> = ({
    ok: true;
} & T) | {
    ok: false;
    error: string;
};
export interface IngestReply {
    key: string;
    path: string;
    rtmp?: string;
    rtmp_most?: Resolution;
    refused?: EncoderRefused;
}
export interface EncoderRefused {
    reason: 'codec' | 'no_picture' | 'too_big' | 'sound_codec' | 'full' | 'no_credits';
    width?: number;
    height?: number;
    at: number;
}
export interface Watched {
    w: string;
    key: string;
    hello: Hello;
}
export interface ServerEvents {
    hello: (hello: Hello) => void;
    state: (state: StreamState) => void;
    chat: (message: ChatMessage) => void;
    chat_deleted: (p: {
        id: string;
    }) => void;
    reactions: (counts: Partial<Record<Reaction, number>>) => void;
    viewers: (p: {
        n: number;
        peak?: number;
    }) => void;
    delay: (p: {
        seconds: number;
    }) => void;
    hidden: (p: {
        pictures: HiddenPictures;
    }) => void;
    slow: (p: {
        seconds: number;
    }) => void;
    hands: (hands: Hand[]) => void;
    encoder_refused: (p: EncoderRefused) => void;
    encoder_coming: (p: object) => void;
    invited: () => void;
    unstaged: () => void;
    banned: () => void;
    pinned: (p: {
        message: ChatMessage | null;
    }) => void;
    layout: (layout: Layout) => void;
    muted: () => void;
    timeout: (p: {
        until: number;
    }) => void;
    chunks_move: (p: {
        origin: ChunksOrigin;
        share: number;
    }) => void;
}
