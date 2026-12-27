const KEY = 'wordplus-stream:behind';
const KEPT_MS = 6 * 3600000;
const store = () => {
    try {
        return globalThis.localStorage ?? null;
    }
    catch (e) {
        return null;
    }
};
export function behindKept(of = 0, now = Date.now()) {
    try {
        const kept = JSON.parse(store()?.getItem(KEY) ?? 'null');
        const s = Number(kept?.s) + Number(kept?.of ?? 0) - of, at = Number(kept?.at);
        return s > 0 && Number.isFinite(s) && at <= now && now - at < KEPT_MS ? s : 0;
    }
    catch (e) {
        return 0;
    }
}
export function keepBehind(s, of = 0, now = Date.now()) {
    try {
        if (s > 0)
            store()?.setItem(KEY, JSON.stringify({ s, of, at: now }));
        else
            store()?.removeItem(KEY);
    }
    catch (e) {
    }
}
