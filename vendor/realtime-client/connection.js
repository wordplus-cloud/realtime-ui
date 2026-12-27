import { io as socketIo } from 'socket.io-client';
import { pendingReplies, REPLY_WAIT_MS, REPLY_WAITS } from './direct-socket.js';
import { NodeCacheKeeper, SERVER_CONNECT_TIMEOUT_MS, connectTimeout, hostOf, localNodeStore, migrateSpread, migrateTarget, pointAt, sameServer, urlOf, } from './node-cache.js';
export const PROTOCOL = 1;
export const STORE_KEY = 'wordplus-realtime-nodes';
export const MOVE_CONNECT_MS = 10000;
export const MOVE_READY_MS = 10000;
export class RealtimeConnection {
    constructor(options) {
        this.options = options;
        this.nodes = new NodeCacheKeeper();
        this.timers = new Set();
        this.moving = null;
        this.deferred = null;
        this.failMove = null;
        this.closed = false;
        this.stopWatchingCsp = null;
        this.io = options.io ?? socketIo;
        this.random = options.random ?? Math.random;
        const store = options.store === null ? null : options.store ?? localNodeStore(STORE_KEY);
        this.storeReadsAtOnce = !store || !!store.readNow;
        if (store)
            this.nodes.setStore(store);
        const url = this.nodes.first(options.server);
        this.socket = this.open(url, connectTimeout(url, options.server), true);
        this.watchCsp();
    }
    close() {
        this.closed = true;
        for (const timer of this.timers)
            clearTimeout(timer);
        this.timers.clear();
        this.failMove?.(new Error('closed'));
        this.moving?.close();
        this.moving = null;
        this.socket.close();
        this.stopWatchingCsp?.();
    }
    keptNodes() {
        return this.nodes.fresh(this.options.server);
    }
    open(url, timeout, reconnect) {
        const { server, namespace = '/', path } = this.options;
        const socket = this.io(url.replace(/\/+$/, '') + (namespace === '/' ? '' : namespace), {
            ...this.options.options,
            ...(path ? { path } : {}),
            auth: (cb) => cb({ ...this.options.auth(), rt: PROTOCOL }),
            forceNew: true,
            autoConnect: false,
            reconnection: reconnect,
            timeout,
        });
        pointAt(socket, url, server, timeout);
        this.watch(socket);
        this.options.attach(socket, () => !this.closed && socket === this.socket);
        socket.connect();
        return socket;
    }
    watch(socket) {
        const server = this.options.server;
        socket.on('migrate', (request) => this.onMigrate(socket, request));
        socket.on('nodes', (payload) => {
            if (this.closed || (socket !== this.socket && socket !== this.moving))
                return;
            this.nodes.update(server, payload?.nodes);
        });
        socket.on('connect', () => {
            if (this.closed || socket !== this.socket)
                return;
            const url = urlOf(socket);
            this.nodes.reached(url, server);
            pointAt(socket, url, server);
        });
        socket.on('connect_error', () => {
            if (this.closed || socket !== this.socket || !socket.active)
                return;
            pointAt(socket, this.nodes.failed(urlOf(socket), server), server);
        });
    }
    onMigrate(socket, request) {
        if (this.closed)
            return;
        if (socket === this.moving) {
            this.deferred = request;
            return;
        }
        if (socket !== this.socket)
            return;
        if (request?.reason === 'direct' && !this.storeReadsAtOnce) {
            void this.nodes.ready().then(() => this.startMove(socket, request));
            return;
        }
        this.startMove(socket, request);
    }
    startMove(socket, request) {
        const server = this.options.server;
        if (this.closed || socket !== this.socket)
            return;
        const direct = request?.reason === 'direct';
        if (direct && this.nodes.paused(server))
            return;
        const target = migrateTarget(request, server, urlOf(socket));
        if (!target)
            return;
        pointAt(socket, target, server);
        if (direct)
            this.nodes.offered(target, server, request?.nodes);
        else
            this.nodes.remember(target, server, request?.nodes);
        this.later(() => void this.moveTo(socket, target, request), this.random() * migrateSpread(request));
    }
    async moveTo(from, target, request) {
        const server = this.options.server;
        if (this.closed || this.moving || this.socket !== from)
            return;
        const direct = request?.reason === 'direct';
        const next = this.open(target, direct ? SERVER_CONNECT_TIMEOUT_MS : connectTimeout(target, server), false);
        this.moving = next;
        this.deferred = null;
        const ready = this.options.ready ? this.options.ready(next) : Promise.resolve(undefined);
        ready.catch(() => { });
        let connected = false;
        try {
            await this.connected(next);
            connected = true;
            const value = await this.within(ready, MOVE_READY_MS, 'not ready');
            if (this.closed || this.socket !== from)
                throw new Error('stopped during the move');
            this.socket = next;
            this.moving = null;
            next.io.reconnection(true);
            pointAt(next, target, server);
            this.nodes.remember(target, server, request?.nodes);
            this.nodes.reached(target, server);
            this.options.moved?.(next, value);
            this.retire(from);
            const deferred = this.deferred;
            this.deferred = null;
            if (deferred)
                this.onMigrate(next, deferred);
        }
        catch {
            if (this.moving === next)
                this.moving = null;
            this.deferred = null;
            next.close();
            if (this.closed)
                return;
            let fallback = server;
            if (!connected && !sameServer(target, server)) {
                if (!direct)
                    fallback = this.nodes.failed(target, server);
                else if (this.socket === from && from.connected)
                    this.nodes.pause(server);
                else
                    this.nodes.failed(target, server);
            }
            if (this.socket === from && from.active)
                pointAt(from, fallback, server);
        }
    }
    connected(socket) {
        return new Promise((resolve, reject) => {
            const done = (error) => {
                clearTimeout(timer);
                this.timers.delete(timer);
                socket.off('connect', onConnect);
                socket.off('connect_error', onError);
                this.failMove = null;
                if (error)
                    reject(error);
                else
                    resolve();
            };
            const onConnect = () => done();
            const onError = (error) => done(error);
            const timer = setTimeout(() => done(new Error('connect timeout')), MOVE_CONNECT_MS);
            this.timers.add(timer);
            this.failMove = done;
            socket.once('connect', onConnect);
            socket.once('connect_error', onError);
        });
    }
    within(promise, ms, message) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.timers.delete(timer);
                reject(new Error(message));
            }, ms);
            this.timers.add(timer);
            promise.then((value) => {
                clearTimeout(timer);
                this.timers.delete(timer);
                resolve(value);
            }, (error) => {
                clearTimeout(timer);
                this.timers.delete(timer);
                reject(error);
            });
        });
    }
    retire(socket) {
        let waits = 0;
        const close = () => {
            if (pendingReplies(socket) > 0 && waits++ < REPLY_WAITS && !this.closed) {
                this.later(close, REPLY_WAIT_MS);
                return;
            }
            socket.close();
        };
        close();
    }
    later(fn, ms) {
        const timer = setTimeout(() => {
            this.timers.delete(timer);
            fn();
        }, ms);
        this.timers.add(timer);
    }
    watchCsp() {
        const doc = globalThis.document;
        if (!doc || typeof doc.addEventListener !== 'function')
            return;
        const server = this.options.server;
        const onViolation = (violation) => {
            if (this.closed)
                return;
            if (!/^(connect|default)-src\b/.test(violation.effectiveDirective || violation.violatedDirective || ''))
                return;
            const blocked = hostOf(violation.blockedURI || '');
            if (!blocked || blocked === hostOf(server))
                return;
            const moving = this.moving;
            if (moving && !moving.connected && blocked === hostOf(urlOf(moving))) {
                this.failMove?.(new Error('blocked by the page\'s CSP'));
                return;
            }
            const socket = this.socket;
            if (socket.connected || !socket.active)
                return;
            if (blocked !== hostOf(urlOf(socket)) && !this.nodes.failures().some((url) => hostOf(url) === blocked))
                return;
            this.nodes.pause(server);
            pointAt(socket, server, server);
            socket.disconnect();
            socket.connect();
        };
        doc.addEventListener('securitypolicyviolation', onViolation);
        this.stopWatchingCsp = () => doc.removeEventListener('securitypolicyviolation', onViolation);
    }
}
