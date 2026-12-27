import { visitorHeaders } from './visitor.js';
export function absoluteUrl(url) {
    return /^https?:\/\/[^/?#\s]+/i.test(url);
}
const NONCE_HEADER = 'x-wp-nonce';
const NONCE_SHAPE = /^[a-f0-9]{10}$/;
const RETRY_AFTER_MS = 60000;
const replaced = new Map();
let refreshing = null;
let failedAt = 0;
function nonceKey(headers) {
    if (!headers)
        return null;
    return Object.keys(headers).find((name) => name.toLowerCase() === NONCE_HEADER) ?? null;
}
function currentHeaders(route) {
    const key = nonceKey(route.headers);
    if (!key || !route.headers)
        return route.headers;
    let nonce = route.headers[key];
    for (let i = 0; i < 10 && replaced.has(nonce); i++)
        nonce = replaced.get(nonce);
    if (nonce !== route.headers[key])
        route.headers[key] = nonce;
    return route.headers;
}
async function refusedNonce(res) {
    if (res.status !== 403)
        return false;
    const body = (await res.clone().json().catch(() => null));
    return body?.code === 'rest_cookie_invalid_nonce';
}
async function freshNonce(url, refused) {
    if (replaced.has(refused))
        return replaced.get(refused);
    if (Date.now() - failedAt < RETRY_AFTER_MS)
        return null;
    refreshing ?? (refreshing = (async () => {
        try {
            const res = await fetch(url, { credentials: 'same-origin' });
            const text = res.ok ? (await res.text()).trim() : '';
            return NONCE_SHAPE.test(text) ? text : null;
        }
        catch {
            return null;
        }
    })().finally(() => {
        refreshing = null;
    }));
    const nonce = await refreshing;
    if (nonce === null)
        failedAt = Date.now();
    else if (nonce !== refused)
        replaced.set(refused, nonce);
    return nonce !== refused ? nonce : null;
}
export async function siteRequest(options, route, body) {
    const embedded = !!options.embedded;
    if (embedded && !absoluteUrl(route.endpoint))
        throw new Error('not_absolute');
    const send = () => fetch(route.endpoint, {
        method: 'POST',
        credentials: embedded ? 'omit' : 'same-origin',
        headers: { 'Content-Type': 'application/json', ...visitorHeaders(options.visitor), ...currentHeaders(route) },
        body: JSON.stringify(body),
    });
    const key = nonceKey(route.headers);
    const sent = key ? (currentHeaders(route)?.[key] ?? '') : '';
    const res = await send();
    if (embedded || !route.nonce || !key || !(await refusedNonce(res)))
        return res;
    const fresh = await freshNonce(route.nonce, sent);
    if (fresh === null)
        return res;
    route.headers[key] = fresh;
    return send();
}
export function resetNonces() {
    replaced.clear();
    refreshing = null;
    failedAt = 0;
}
