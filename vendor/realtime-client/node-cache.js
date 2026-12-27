export const NODE_URL = /^https:\/\/[^/\s]+$/;
const MIN_TTL = 60;
const MAX_TTL = 86400;
export const PAUSE_MS = 3600000;
export const SERVER_CONNECT_TIMEOUT_MS = 7000;
export const NODE_CONNECT_TIMEOUT_MS = 5000;
export const FIRST_READ_WAIT_MS = 300;
export function migrateTarget(request, server, current) {
    const node = typeof request?.target === 'string' && NODE_URL.test(request.target) ? request.target : null;
    if (request?.reason !== 'direct')
        return node ?? server;
    return node && !sameServer(node, server) && sameServer(current, server) ? node : null;
}
export function migrateSpread(request) {
    return Math.min(Math.max(Number(request?.spread) || 0, 0), 120000);
}
export function sameServer(a, b) {
    const host = (url) => url.replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();
    return host(a) === host(b);
}
export function hostOf(url) {
    const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\s]+)/i.exec(url);
    return match ? match[1].toLowerCase() : '';
}
export function connectTimeout(url, server) {
    return sameServer(url, server) ? SERVER_CONNECT_TIMEOUT_MS : NODE_CONNECT_TIMEOUT_MS;
}
export function pointAt(socket, url, server, timeout = connectTimeout(url, server)) {
    aim(socket.io, url, server, timeout);
}
export function urlOf(socket) {
    return managerUrl(socket.io);
}
export function aim(manager, url, server, timeout = connectTimeout(url, server)) {
    manager.uri = url;
    manager.timeout(timeout);
}
export function managerUrl(manager) {
    return manager.uri;
}
export function listedNodes(list, now = Date.now()) {
    if (!Array.isArray(list))
        return [];
    const out = [];
    for (const item of list) {
        const url = item?.url;
        if (typeof url !== 'string' || !NODE_URL.test(url) || out.some((n) => sameServer(n.url, url)))
            continue;
        const ttl = Math.min(Math.max(Number(item.ttl) || MAX_TTL, MIN_TTL), MAX_TTL);
        out.push({ url, until: now + ttl * 1000 });
    }
    return out.slice(0, 3);
}
export function localNodeStore(key) {
    let usable = true;
    const storage = () => {
        if (!usable)
            throw new Error('localStorage failed a write');
        return globalThis.localStorage;
    };
    const readNow = () => {
        const raw = storage().getItem(key);
        if (raw === null)
            return null;
        try {
            return JSON.parse(raw);
        }
        catch {
            return null;
        }
    };
    return {
        readNow,
        read: async () => readNow(),
        write: async (cache) => {
            try {
                if (cache)
                    storage().setItem(key, JSON.stringify(cache));
                else
                    storage().removeItem(key);
            }
            catch {
                usable = false;
            }
        },
    };
}
export class NodeCacheKeeper {
    constructor() {
        this.store = null;
        this.cache = null;
        this.saves = 0;
        this.failedNodes = [];
        this.moveTarget = null;
        this.moveFailed = false;
        this.loading = Promise.resolve();
    }
    setStore(store) {
        this.store = store;
        this.load();
    }
    load() {
        const store = this.store;
        if (!store)
            return;
        if (store.readNow) {
            this.sync();
            this.loading = Promise.resolve();
            return;
        }
        const saves = this.saves;
        this.loading = store.read().then((value) => {
            if (this.saves === saves)
                this.cache = NodeCacheKeeper.valid(value);
        }).catch(() => { });
    }
    async ready() {
        let loading;
        do {
            loading = this.loading;
            await loading;
        } while (loading !== this.loading);
    }
    paused(server) {
        this.sync();
        return this.pausedNow(server);
    }
    fresh(server) {
        this.sync();
        if (this.pausedNow(server))
            return [];
        return this.freshNodes(server).map((n) => n.url);
    }
    first(server) {
        this.newRound();
        return this.fresh(server)[0] ?? server;
    }
    offered(target, server, list) {
        this.sync();
        const listed = listedNodes(list);
        const first = listed.find((n) => sameServer(n.url, target)) ?? { url: target, until: Date.now() + MAX_TTL * 1000 };
        const spare = listed.filter((n) => !sameServer(n.url, target)).slice(0, 1);
        const others = this.freshNodes(server).filter((n) => ![first, ...spare].some((k) => sameServer(k.url, n.url)));
        this.keep(server, [first, ...spare, ...others].slice(0, 3));
    }
    remember(target, server, list) {
        this.sync();
        if (sameServer(target, server)) {
            if (this.cache)
                this.save(null);
            return;
        }
        const listed = listedNodes(list);
        const first = listed.find((n) => sameServer(n.url, target)) ?? { url: target, until: Date.now() + MAX_TTL * 1000 };
        const others = (listed.length > 0 ? listed : this.freshNodes(server)).filter((n) => !sameServer(n.url, target));
        this.keep(server, [first, ...others].slice(0, 3));
    }
    update(server, list) {
        this.sync();
        const nodes = listedNodes(list);
        if (nodes.length > 0)
            this.keep(server, nodes);
        else
            this.save(null);
    }
    moving(target) {
        this.moveTarget = target;
        this.moveFailed = false;
    }
    failed(url, server) {
        this.sync();
        if (sameServer(url, server)) {
            this.newRound();
            return this.fresh(server)[0] ?? server;
        }
        if (!this.failedNodes.some((u) => sameServer(u, url)))
            this.failedNodes.push(url);
        if (this.moveTarget !== null && sameServer(url, this.moveTarget))
            this.moveFailed = true;
        if (this.pausedNow(server))
            return server;
        return this.freshNodes(server).find((n) => !this.failedNodes.some((u) => sameServer(u, n.url)))?.url ?? server;
    }
    failures() {
        return [...this.failedNodes];
    }
    reached(url, server) {
        this.sync();
        const failed = this.failedNodes;
        const moveFailed = this.moveFailed;
        this.newRound();
        if (sameServer(url, server)) {
            if (moveFailed)
                this.pause(server);
            else
                this.drop(server, failed);
            return;
        }
        const cache = this.cache;
        if (!cache || cache.server !== server)
            return;
        const nodes = cache.nodes.filter((n) => !failed.some((u) => sameServer(u, n.url)));
        if (cache.pausedUntil || nodes.length < cache.nodes.length)
            this.save(nodes.length > 0 ? { server, nodes } : null);
    }
    pause(server) {
        this.newRound();
        this.save({ server, nodes: [], pausedUntil: Date.now() + PAUSE_MS });
    }
    sync() {
        const store = this.store;
        if (!store?.readNow)
            return;
        try {
            this.cache = NodeCacheKeeper.valid(store.readNow());
        }
        catch {
        }
    }
    newRound() {
        this.failedNodes = [];
        this.moveTarget = null;
        this.moveFailed = false;
    }
    pausedNow(server) {
        const cache = this.cache;
        return !!cache && cache.server === server && (cache.pausedUntil ?? 0) > Date.now();
    }
    freshNodes(server) {
        const cache = this.cache;
        if (!cache || cache.server !== server)
            return [];
        const now = Date.now();
        return cache.nodes.filter((n) => n.until > now);
    }
    drop(server, urls) {
        const cache = this.cache;
        if (urls.length === 0 || !cache || cache.server !== server)
            return;
        const nodes = cache.nodes.filter((n) => !urls.some((u) => sameServer(u, n.url)));
        if (nodes.length < cache.nodes.length)
            this.keep(server, nodes);
    }
    keep(server, nodes) {
        const pausedUntil = this.pausedNow(server) ? this.cache?.pausedUntil : undefined;
        if (pausedUntil)
            this.save({ server, nodes, pausedUntil });
        else
            this.save(nodes.length > 0 ? { server, nodes } : null);
    }
    save(cache) {
        this.cache = cache;
        this.saves++;
        this.store?.write(cache).catch(() => { });
    }
    static valid(value) {
        if (!value || typeof value !== 'object')
            return null;
        const cache = value;
        if (typeof cache.server !== 'string' || !Array.isArray(cache.nodes))
            return null;
        const now = Date.now();
        const latest = now + MAX_TTL * 1000;
        const nodes = cache.nodes
            .filter((n) => !!n && typeof n === 'object' && typeof n.url === 'string' && NODE_URL.test(n.url) && typeof n.until === 'number')
            .map((n) => ({ url: n.url, until: Math.min(n.until, latest) }));
        const pausedUntil = typeof cache.pausedUntil === 'number' && cache.pausedUntil > now ? Math.min(cache.pausedUntil, now + PAUSE_MS) : 0;
        if (pausedUntil)
            return { server: cache.server, nodes, pausedUntil };
        return nodes.length > 0 ? { server: cache.server, nodes } : null;
    }
}
