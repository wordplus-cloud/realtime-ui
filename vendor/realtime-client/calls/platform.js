function agent() {
    return typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
}
function major(version) {
    return (version ?? '').split('.')[0];
}
function labelled(name, version) {
    const number = major(version);
    return number ? name + ' ' + number : name;
}
const BROWSERS = [
    ['Edge', /Edg(?:e|A|iOS)?\/([\d.]+)/],
    ['Opera', /(?:OPR|OPiOS)\/([\d.]+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
    ['Safari', /Version\/([\d.]+).*Safari\//],
];
function isIOS(ua) {
    return /iPhone|iPad|iPod/.test(ua);
}
export const defaultPlatform = {
    browserLabel() {
        const ua = agent();
        for (const [name, pattern] of BROWSERS) {
            const found = ua.match(pattern);
            if (found)
                return labelled(name === 'Safari' && isIOS(ua) ? 'Mobile Safari' : name, found[1]);
        }
        return 'unknown';
    },
    platformLabel() {
        const ua = agent();
        let found;
        if ((found = ua.match(/(?:iPhone|iPad|iPod).*? OS (\d+)/)))
            return labelled('iOS', found[1]);
        if ((found = ua.match(/Android (\d+)/)))
            return labelled('Android', found[1]);
        if ((found = ua.match(/Windows NT ([\d.]+)/)))
            return 'Windows' + (found[1] === '10.0' ? ' 10' : '');
        if ((found = ua.match(/Mac OS X (\d+)/)))
            return labelled('macOS', found[1]);
        if (/CrOS/.test(ua))
            return 'Chrome OS';
        if (/Linux/.test(ua))
            return 'Linux';
        return 'unknown';
    },
    isSafari() {
        const ua = agent();
        return isIOS(ua) || (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|Edg|OPR\/|Android/.test(ua));
    },
    isFirefox() {
        return /Firefox\/|FxiOS\//.test(agent());
    },
    appLabel() {
        return '';
    },
};
let platform = defaultPlatform;
export function setCallPlatform(answers) {
    platform = { ...defaultPlatform, ...answers };
}
export const browserLabel = () => platform.browserLabel();
export const platformLabel = () => platform.platformLabel();
export const isSafari = () => platform.isSafari();
export const isFirefox = () => platform.isFirefox();
export const appLabel = () => platform.appLabel();
export function deviceKind() {
    const ua = agent();
    if (!ua)
        return undefined;
    const nav = navigator;
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1))
        return 'tablet';
    if (/iPhone|iPod|Mobi/.test(ua) || nav.userAgentData?.mobile)
        return 'phone';
    if (/Android/.test(ua))
        return 'tablet';
    return 'desktop';
}
export function networkType() {
    const type = typeof navigator !== 'undefined' ? navigator.connection?.type : undefined;
    return type ? String(type).replace(/[^a-z0-9-]/gi, '').slice(0, 16) || undefined : undefined;
}
export function networkEstimate() {
    const c = typeof navigator !== 'undefined' ? navigator.connection : undefined;
    if (!c?.effectiveType)
        return undefined;
    const figure = (v) => typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
    return [String(c.effectiveType).replace(/[^a-z0-9-]/gi, '').slice(0, 10), figure(c.downlink), figure(c.rtt)].join(',');
}
