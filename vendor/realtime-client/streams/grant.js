function claimsOf(jwt) {
    try {
        const body = jwt.split('.')[1] ?? '';
        const claims = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/')));
        return claims && typeof claims === 'object' ? claims : {};
    }
    catch (e) {
        return {};
    }
}
export function expiresAt(jwt) {
    const exp = claimsOf(jwt).exp;
    return typeof exp === 'number' ? exp : 0;
}
export function issuerOf(jwt) {
    const iss = claimsOf(jwt).iss;
    return typeof iss === 'string' ? iss : '';
}
export function capsIn(jwt) {
    const { q, d } = claimsOf(jwt);
    return { ...(q === '720p' || q === '1080p' || q === '1440p' ? { q } : {}), ...(d === 'standard' ? { d } : {}) };
}
export function avatarIn(jwt) {
    const avatar = claimsOf(jwt).avatar;
    return typeof avatar === 'string' && avatar.startsWith('https://') ? avatar : null;
}
