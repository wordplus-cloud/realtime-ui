import { Channel, specOf } from './channel.js';
import { STORE_KEY } from './connection.js';
import { Connector, VERSION } from './connector.js';
import { localNodeStore } from './node-cache.js';
import { RemoteConnector } from './remote.js';
export const REGISTRY = 'wordplusRealtime';
export const WORKER_NAME = 'wordplus-realtime';
export function realtime(options) {
    const registry = register(options.worker, globalThis, options.user);
    const target = { server: options.server, path: options.path };
    return { attach: (attach) => registry.attach(target, attach) };
}
export function register(worker, scope = globalThis, user) {
    const registry = scope[REGISTRY] ?? (scope[REGISTRY] = makeRegistry(scope));
    if (!registry.copies.some((copy) => copy.version === VERSION))
        registry.copies.push({ version: VERSION, start: (config) => startConnector(config, scope) });
    if (worker && !registry.worker)
        registry.worker = worker;
    if (user && !registry.user)
        registry.user = user;
    return registry;
}
export function workerName(user) {
    return user ? `${WORKER_NAME}|u:${user}` : WORKER_NAME;
}
function makeRegistry(scope) {
    const waiting = [];
    let starting = false;
    const registry = {
        copies: [],
        ready(fn) {
            if (registry.connector) {
                fn(registry.connector);
                return;
            }
            waiting.push(fn);
            if (starting)
                return;
            starting = true;
            const doc = scope.document;
            if (doc && doc.readyState === 'loading')
                doc.addEventListener('DOMContentLoaded', start, { once: true });
            else
                start();
        },
        attach(target, options) {
            const channel = new Channel(options);
            registry.ready((connector) => channel.bind(connector.link(target, specOf(options), channel)));
            return channel;
        },
    };
    function start() {
        if (registry.connector)
            return;
        const newest = [...registry.copies].sort((a, b) => compareVersions(b.version, a.version))[0];
        registry.connector = newest.start({ worker: registry.worker, user: registry.user });
        for (const fn of waiting.splice(0))
            fn(registry.connector);
    }
    return registry;
}
export const HOLD_KEY = 'wordplus-realtime-worker-hold';
export const HOLD_MS = 30 * 60000;
export function sharedWorkerAvoided(scope = globalThis) {
    try {
        if (new URLSearchParams(scope.location?.search ?? '').has('noSharedWorker'))
            return true;
    }
    catch { }
    const ua = String(scope.navigator?.userAgent ?? '');
    if (/Android|iP(hone|ad|od)/.test(ua) || (/Macintosh|Linux/.test(ua) && Number(scope.navigator?.maxTouchPoints ?? 0) > 1))
        return true;
    try {
        return Number(scope.localStorage?.getItem(HOLD_KEY) ?? 0) > Date.now();
    }
    catch {
        return false;
    }
}
function startConnector(config, scope) {
    const inPage = () => new Connector({ store: () => localNodeStore(STORE_KEY), doc: scope.document ?? null });
    const SharedWorkerCtor = scope.SharedWorker;
    if (!config.worker || typeof SharedWorkerCtor !== 'function' || sharedWorkerAvoided(scope))
        return inPage();
    let worker;
    try {
        worker = new SharedWorkerCtor(config.worker, { name: workerName(config.user) });
    }
    catch {
        return inPage();
    }
    const remote = new RemoteConnector(worker.port, {
        locks: scope.navigator?.locks ?? null,
        fallback: () => {
            try {
                scope.localStorage?.setItem(HOLD_KEY, String(Date.now() + HOLD_MS));
            }
            catch { }
            return inPage();
        },
    });
    worker.addEventListener?.('error', () => remote.fail());
    scope.addEventListener?.('pagehide', () => remote.suspend());
    scope.addEventListener?.('pageshow', (event) => {
        if (event.persisted)
            remote.resume();
    });
    return remote;
}
export function compareVersions(a, b) {
    const pa = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
    const pb = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (d !== 0)
            return d;
    }
    return 0;
}
