const major = (v) => v.split('.')[0] ?? v;
const match = (re, s) => s.match(re)?.[1] ?? '';
const clip = (s) => s ? s.slice(0, 60) : undefined;
export function browserOf(ua) {
    const tests = [
        [/edg(?:e|ios|a)?\/([\d.]+)/i, 'Edge'],
        [/opr\/([\d.]+)/i, 'Opera'],
        [/samsungbrowser\/([\d.]+)/i, 'Samsung Internet'],
        [/(?:firefox|fxios)\/([\d.]+)/i, 'Firefox'],
        [/(?:chrome|crios)\/([\d.]+)/i, 'Chrome'],
        [/version\/([\d.]+).*safari/i, 'Safari'],
    ];
    for (const [re, name] of tests) {
        const v = match(re, ua);
        if (v)
            return name + ' ' + major(v);
    }
    return /applewebkit/i.test(ua) ? 'WebKit' : '';
}
export function systemOf(ua, touch = 0) {
    const ios = match(/(?:iphone os|cpu os) ([\d_]+)/i, ua).replace(/_/g, '.');
    if (/iphone|ipod/i.test(ua))
        return { os: 'iOS ' + ios, device: 'iPhone', type: 'phone' };
    if (/ipad/i.test(ua))
        return { os: 'iPadOS ' + ios, device: 'iPad', type: 'tablet' };
    if (/macintosh/i.test(ua) && touch > 1)
        return { os: 'iPadOS', device: 'iPad', type: 'tablet' };
    const android = match(/android ([\d.]+)/i, ua);
    if (/android/i.test(ua)) {
        const model = match(/android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: build\/[^;)]*)?\)/i, ua).trim();
        return { os: ('Android ' + major(android)).trim(), device: model === 'K' ? '' : model, type: /mobile/i.test(ua) ? 'phone' : 'tablet' };
    }
    if (/windows nt/i.test(ua))
        return { os: 'Windows ' + (match(/windows nt ([\d.]+)/i, ua) === '10.0' ? '10' : match(/windows nt ([\d.]+)/i, ua)), device: '', type: 'desktop' };
    if (/cros/i.test(ua))
        return { os: 'ChromeOS', device: '', type: 'desktop' };
    if (/mac os x/i.test(ua))
        return { os: 'macOS ' + match(/mac os x ([\d_]+)/i, ua).replace(/_/g, '.'), device: 'Mac', type: 'desktop' };
    if (/linux/i.test(ua))
        return { os: 'Linux', device: '', type: 'desktop' };
    return { os: '', device: '', type: undefined };
}
export async function describeClient(app, client) {
    const nav = globalThis.navigator;
    const ua = nav?.userAgent ?? '';
    const sys = systemOf(ua, nav?.maxTouchPoints ?? 0);
    let os = sys.os, device = sys.device;
    const hints = nav?.userAgentData;
    if (hints?.getHighEntropyValues) {
        try {
            const high = await Promise.race([
                hints.getHighEntropyValues(['platformVersion', 'model']),
                new Promise((resolve) => setTimeout(() => resolve(null), 300)),
            ]);
            const v = high?.platformVersion ?? '';
            if (hints.platform === 'Windows' && v)
                os = 'Windows ' + (Number(major(v)) >= 13 ? '11' : '10');
            else if (hints.platform === 'macOS' && v)
                os = 'macOS ' + v.split('.').slice(0, 2).join('.');
            else if (hints.platform === 'Android' && v)
                os = 'Android ' + major(v);
            if (high?.model)
                device = high.model;
        }
        catch { }
    }
    const out = {
        browser: clip(browserOf(ua)),
        os: clip(os.trim()),
        device: clip(device),
        deviceType: sys.type,
    };
    const conn = nav?.connection;
    if (conn) {
        if (typeof conn.type === 'string' && conn.type !== 'unknown')
            out.network = clip(conn.type);
        if (typeof conn.effectiveType === 'string')
            out.netQuality = clip([conn.effectiveType, conn.downlink ?? '', conn.rtt ?? ''].join(','));
    }
    if (app) {
        out.app = clip(app.name);
        out.appVersion = clip(app.version);
    }
    if (client)
        out.realtimeClient = clip(client);
    for (const k of Object.keys(out))
        if (out[k] === undefined || out[k] === '')
            delete out[k];
    return out;
}
