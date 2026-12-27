export const GRANT_AUDIENCE = 'live-stream';
export const GRANT_KEY_LABEL = 'live-stream grant v1';
export const GRANT_MAX_LIFETIME_S = 7 * 24 * 3600;
export const STREAM_ID = /^[A-Za-z0-9-]{1,64}$/;
export const USER_ID = /^[\w.@-]{1,64}$/;
export const LANG = /^(?=.{2,16}$)[A-Za-z]{2,3}(?:[_-][A-Za-z0-9]{1,8}){0,3}$/;
export const JOIN_PATH = '/live-stream/v1/join';
export const WHIP_PATH = '/live-stream/v1/whip';
export const INGEST_IDENTITY = 'ingest';
export const LIVE_PATH = '/live-stream/v1/live';
export const REACTIONS_PATH = '/live-stream/v1/reactions';
export const DELAY_PATH = '/live-stream/v1/delay';
export const CHAT_MAX = 500;
export const SLOW_MAX_S = 300;
export const REACTIONS = ['❤️', '👏', '😂', '😮', '🔥'];
export const REACTION_EMOJI = { heart: '❤️', clap: '👏', laugh: '😂', wow: '😮', fire: '🔥' };
export const CHOSEN_MAX_SIDE = 720;
export const chosenMaxSide = (sides) => sides.some((side) => side > 1080) ? 1080 : CHOSEN_MAX_SIDE;
export const CHOICE_KBPS = {
    '720p': { standard: 2500, high: 4500 },
    '1080p': { standard: 4500, high: 7500 },
    '1440p': { standard: 7500, high: 10000 },
    '2160p': { standard: 12000, high: 17000 }
};
export const ENCODER_MOST = '1080p';
export const INCLUDED_KBPS = 5000;
export const WEIGHTS = [[2500, 1 / 2], [INCLUDED_KBPS, 1], [7500, 5 / 3], [10000, 5 / 2], [12000, 10 / 3], [17000, 5]];
export const WEIGHT_STEP_KBPS = 3400;
export const WEIGHT_MAX = 20;
export const weightOf = (kbps) => WEIGHTS.find(([most]) => kbps <= most)?.[1] ?? Math.min(WEIGHT_MAX, Math.ceil(kbps / WEIGHT_STEP_KBPS));
export const CLAIM_ORDER = ['iss', 'aud', 'str', 'role', 'sub', 'name', 'avatar', 'lang', 'chat', 'mod', 'src', 'q', 'd', 'stage', 'offline', 'links', 'fresh', 'people', 'viewers', 'reactions', 'track', 'autostart', 'cost', 'org', 'iat', 'exp'];
export const CHECK_PATH = '/live-stream/v1/check';
export const LAYOUTS = ['grid', 'speaker', 'spotlight'];
export const TIMEOUT_MIN_S = 60;
export const TIMEOUT_MAX_S = 24 * 3600;
export const TRACE_LINE_MAX = 300;
export const TRACE_BATCH_MAX = 50;
export const TRACE_EVERY_MS = 5000;
export const TRACE_SESSION_MAX = 1000;
export const PLAYED_EVERY_MS = 10000;
export const PLAYED_SILENT_MS = 60000;
export const PLAYED_MIN_MS = 3000;
export const PLAYED_MAX_BYTES = 6000;
export const PLAYED_TRACKS_MAX = 16;
