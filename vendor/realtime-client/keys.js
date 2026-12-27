import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
export const KEYRING_GLOBAL = 'wordplusRealtimeKeyring';
const LABEL = '[a-z][a-z0-9]{0,15}:[A-Za-z0-9_\\-=@,.;:]{1,240}';
const SEALED = new RegExp('^(' + LABEL + '):1\\.([A-Za-z0-9_-]+)$');
const ENTRY = new RegExp('^(' + LABEL + '):([0-9a-f]{64})$');
const LABEL_ONLY = new RegExp('^' + LABEL + '$');
const NONCE = 24;
const TAG = 16;
const REFUSED_MS = 60000;
const DEPTH = 8;
export function validLabel(label) {
    return typeof label === 'string' && label.length <= 256 && LABEL_ONLY.test(label);
}
export function labelOf(value) {
    if (typeof value !== 'string' || value.length < 60)
        return null;
    const match = SEALED.exec(value);
    return match ? match[1] : null;
}
export function isSealed(value) {
    return labelOf(value) !== null;
}
export class Keyring {
    constructor() {
        this.version = 1;
        this.keys = new Map();
        this.listeners = new Set();
        this.resolver = null;
        this.holders = [];
        this.inFlight = new Map();
        this.refused = new Map();
        this.batch = null;
    }
    add(entries, source = 'site') {
        const added = [];
        for (const entry of Array.isArray(entries) ? entries : [entries]) {
            if (typeof entry !== 'string')
                continue;
            const match = ENTRY.exec(entry);
            if (!match || (this.keys.has(match[1]) && toHex(this.keys.get(match[1])) === match[2]))
                continue;
            this.keys.set(match[1], fromHex(match[2]));
            this.refused.delete(match[1]);
            added.push(entry);
        }
        if (added.length > 0) {
            for (const listener of this.listeners) {
                try {
                    listener(added, source);
                }
                catch {
                }
            }
        }
        return added;
    }
    has(label) {
        return this.keys.has(label);
    }
    entries() {
        return [...this.keys].map(([label, key]) => label + ':' + toHex(key));
    }
    onAdded(listener) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
    open(value) {
        const match = typeof value === 'string' ? SEALED.exec(value) : null;
        if (!match)
            return value;
        const key = this.keys.get(match[1]);
        if (!key)
            return null;
        try {
            const bytes = fromBase64url(match[2]);
            if (bytes.length < NONCE + TAG)
                return null;
            return utf8Decode(xchacha20poly1305(key, bytes.subarray(0, NONCE), utf8Encode(match[1])).decrypt(bytes.subarray(NONCE)));
        }
        catch {
            return null;
        }
    }
    openJson(value) {
        if (!isSealed(value))
            return value;
        const plain = this.open(value);
        if (plain === null)
            return undefined;
        try {
            return JSON.parse(plain);
        }
        catch {
            return undefined;
        }
    }
    seal(value, label) {
        const key = this.keys.get(label);
        if (!key)
            return null;
        try {
            const nonce = randomBytes(NONCE);
            const sealed = xchacha20poly1305(key, nonce, utf8Encode(label)).encrypt(utf8Encode(String(value)));
            const bytes = new Uint8Array(NONCE + sealed.length);
            bytes.set(nonce);
            bytes.set(sealed, NONCE);
            return label + ':1.' + toBase64url(bytes);
        }
        catch {
            return null;
        }
    }
    sealJson(data, label) {
        return this.seal(JSON.stringify(data === undefined ? null : data), label);
    }
    newest(prefix) {
        let best = 0;
        for (const label of this.keys.keys()) {
            if (!label.startsWith(prefix))
                continue;
            const rest = label.slice(prefix.length);
            if (/^\d{1,9}$/.test(rest) && Number(rest) > best)
                best = Number(rest);
        }
        return best > 0 ? prefix + best : null;
    }
    dayLabel(now = Date.now()) {
        const today = 'd:' + Math.floor(now / 86400000);
        if (this.keys.has(today))
            return today;
        let best = -1;
        for (const label of this.keys.keys()) {
            if (/^d:\d{1,9}$/.test(label) && Number(label.slice(2)) > best)
                best = Number(label.slice(2));
        }
        return best >= 0 ? 'd:' + best : null;
    }
    missing(value) {
        const missing = new Set();
        const visit = (item) => {
            const label = labelOf(item);
            if (label && !this.keys.has(label))
                missing.add(label);
        };
        visit(value);
        walk(value, 0, visit);
        return [...missing];
    }
    setResolver(resolver) {
        this.resolver = resolver;
    }
    hasResolver() {
        return this.asker() !== null;
    }
    lend(ask) {
        const holder = { ask };
        this.holders.push(holder);
        return () => {
            const at = this.holders.indexOf(holder);
            if (at < 0)
                return;
            this.holders.splice(at, 1);
            if (this.holders.length === 0 && this.resolver === null)
                this.clear();
        };
    }
    asker() {
        if (this.resolver)
            return this.resolver;
        for (let i = this.holders.length - 1; i >= 0; i--) {
            if (this.holders[i].ask)
                return this.holders[i].ask;
        }
        return null;
    }
    ensure(labels) {
        const now = Date.now();
        const waits = [];
        for (const label of labels) {
            if (this.keys.has(label) || !validLabel(label))
                continue;
            const pending = this.inFlight.get(label);
            if (pending) {
                waits.push(pending);
                continue;
            }
            if ((this.refused.get(label) ?? 0) > now || !this.asker())
                continue;
            if (!this.batch) {
                const batch = { labels: new Set(), promise: Promise.resolve() };
                batch.promise = Promise.resolve().then(async () => {
                    if (this.batch === batch)
                        this.batch = null;
                    const asked = [...batch.labels];
                    try {
                        await this.asker()?.(asked);
                    }
                    catch {
                    }
                    for (const one of asked) {
                        this.inFlight.delete(one);
                        if (!this.keys.has(one))
                            this.refused.set(one, Date.now() + REFUSED_MS);
                    }
                });
                this.batch = batch;
            }
            this.batch.labels.add(label);
            this.inFlight.set(label, this.batch.promise);
            waits.push(this.batch.promise);
        }
        return waits.length === 0 ? Promise.resolve() : Promise.all(waits).then(() => undefined);
    }
    clear() {
        this.keys.clear();
        this.refused.clear();
    }
}
export function keyring() {
    const scope = globalThis;
    const held = scope[KEYRING_GLOBAL];
    if (held && typeof held === 'object' && Number(held.version) >= 1)
        return held;
    const made = new Keyring();
    scope[KEYRING_GLOBAL] = made;
    return made;
}
export function walk(value, depth, visit) {
    if (depth > DEPTH || value === null || typeof value !== 'object')
        return;
    if (Array.isArray(value)) {
        for (const item of value) {
            visit(item, '');
            walk(item, depth + 1, visit);
        }
        return;
    }
    for (const key of Object.keys(value)) {
        const item = value[key];
        visit(item, key);
        walk(item, depth + 1, visit);
    }
}
function randomBytes(length) {
    const bytes = new Uint8Array(length);
    const crypto = globalThis.crypto;
    if (!crypto?.getRandomValues)
        throw new Error('no_random');
    crypto.getRandomValues(bytes);
    return bytes;
}
const HEX = '0123456789abcdef';
function toHex(bytes) {
    let out = '';
    for (const b of bytes)
        out += HEX[b >> 4] + HEX[b & 15];
    return out;
}
function fromHex(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++)
        bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    return bytes;
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function toBase64url(bytes) {
    let out = '';
    let i = 0;
    for (; i + 2 < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
        out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    if (i < bytes.length) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8);
        out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '');
    }
    return out;
}
function fromBase64url(text) {
    if (text.length % 4 === 1)
        throw new Error('bad_base64');
    const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
    let bits = 0;
    let value = 0;
    let at = 0;
    for (const char of text) {
        const n = B64.indexOf(char);
        if (n < 0)
            throw new Error('bad_base64');
        value = (value << 6) | n;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes[at++] = (value >> bits) & 255;
        }
    }
    return bytes.subarray(0, at);
}
function utf8Encode(text) {
    if (typeof TextEncoder !== 'undefined')
        return new TextEncoder().encode(text);
    const out = [];
    for (const char of text) {
        const c = char.codePointAt(0);
        if (c < 0x80)
            out.push(c);
        else if (c < 0x800)
            out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000)
            out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else
            out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
}
export function utf8Decode(bytes) {
    if (typeof TextDecoder !== 'undefined')
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    let out = '';
    for (let i = 0; i < bytes.length;) {
        const b = bytes[i];
        const size = b < 0x80 ? 1 : b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2;
        let c = size === 1 ? b : b & (0xff >> (size + 1));
        for (let j = 1; j < size; j++)
            c = (c << 6) | (bytes[i + j] & 63);
        out += String.fromCodePoint(c);
        i += size;
    }
    return out;
}
