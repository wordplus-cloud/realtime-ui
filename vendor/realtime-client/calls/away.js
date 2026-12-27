export const AWAY_MS = 20000;
export const AWAY_LEFT_MS = 6000;
export const BYE_KEEP_MS = 30000;
export const BYE_TOPIC = 'realtime-bye';
export function awayFor(reason, options) {
    const now = options.now ?? Date.now();
    if (options.byeAt !== undefined && now - options.byeAt < BYE_KEEP_MS)
        return 0;
    if (!reason)
        return AWAY_MS;
    if (reason === 1)
        return options.onMesh ? 0 : AWAY_LEFT_MS;
    if (reason === 2 || reason === 3 || reason === 8 || reason === 9)
        return AWAY_MS;
    return 0;
}
