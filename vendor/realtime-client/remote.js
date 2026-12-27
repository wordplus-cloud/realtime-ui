import { Listeners, timedReply } from './channel.js';
import { VERSION } from './connector.js';
export const PORT_PROTOCOL = 1;
export const HELLO_TIMEOUT_MS = 5000;
export const PING_INTERVAL_MS = 20000;
export const CHECK_TIMEOUT_MS = 1500;
const ASK = '__wordplusAsk';
export function serve(port, connector, locks = null) {
    const links = new Map();
    const moves = new Map();
    const asks = new Map();
    let askIds = 0;
    let moveIds = 0;
    let gone = false;
    const post = (message) => {
        if (gone)
            return;
        try {
            port.postMessage(message);
        }
        catch {
            bye();
        }
    };
    const encode = (args) => args.map((arg) => {
        if (typeof arg !== 'function')
            return arg;
        asks.set(++askIds, arg);
        return { [ASK]: askIds };
    });
    const bye = () => {
        if (gone)
            return;
        gone = true;
        for (const { link } of links.values())
            link.close();
        links.clear();
        for (const move of moves.values())
            move.reject(new Error('gone'));
        moves.clear();
        asks.clear();
        port.onmessage = null;
        port.close?.();
    };
    const attach = (m) => {
        const id = Number(m.id);
        links.get(id)?.link.close();
        const entry = { auth: (m.auth ?? {}), link: null };
        const sink = {
            deliver: (event, args) => post({ op: 'event', id, event, args: encode(args) }),
            opened: (sid) => post({ op: 'open', id, sid }),
            dropped: (reason) => post({ op: 'drop', id, reason }),
            refused: (error, active) => post({ op: 'refused', id, message: error?.message ?? String(error), data: plain(error?.data), active }),
            prepare: (pending) => {
                if (!m.ready)
                    return Promise.resolve(undefined);
                const move = ++moveIds;
                pending.onAny((event, ...args) => post({ op: 'event', id, move, event, args: encode(args) }));
                return new Promise((resolve, reject) => {
                    moves.set(id + ':' + move, { pending, resolve: () => resolve(move), reject });
                    post({ op: 'prepare', id, move });
                });
            },
            moved: (move) => post({ op: 'moved', id, move }),
        };
        const spec = {
            namespace: String(m.namespace ?? '/'), auth: () => entry.auth, rides: !!m.rides, ready: !!m.ready,
            ...(typeof m.share === 'string' && m.share ? { share: m.share } : {}),
        };
        entry.link = connector.link({ server: String(m.server), path: m.path }, spec, sink);
        links.set(id, entry);
    };
    const handle = (m) => {
        if (gone || !m || typeof m.op !== 'string')
            return;
        const entry = links.get(Number(m.id));
        switch (m.op) {
            case 'hello':
                post({ op: 'hello', v: PORT_PROTOCOL, version: connector.version });
                break;
            case 'lock':
                if (typeof m.name === 'string' && locks)
                    void locks.request(m.name, () => bye()).catch(() => { });
                break;
            case 'attach':
                attach(m);
                break;
            case 'emit': {
                const reply = typeof m.ack === 'number' ? (...args) => post({ op: 'ack', ack: m.ack, args: encode(args) }) : undefined;
                const args = Array.isArray(m.args) ? m.args : [];
                if (typeof m.move === 'number') {
                    const pending = moves.get(m.id + ':' + m.move)?.pending;
                    if (pending)
                        reply ? pending.emit(m.event, ...args, reply) : pending.emit(m.event, ...args);
                }
                else {
                    entry?.link.emit(m.event, args, reply);
                }
                break;
            }
            case 'reply': {
                const ask = asks.get(m.ask);
                asks.delete(m.ask);
                ask?.(...(Array.isArray(m.args) ? m.args : []));
                break;
            }
            case 'farewell':
                entry?.link.farewell?.(typeof m.event === 'string' && m.event ? m.event : null, Array.isArray(m.args) ? m.args : []);
                break;
            case 'activity':
                if (m.mark && typeof m.mark === 'object')
                    entry?.link.activity?.(m.mark);
                break;
            case 'connect':
            case 'update':
                if (!entry)
                    break;
                if (m.auth)
                    entry.auth = m.auth;
                if (m.op === 'connect')
                    entry.link.connect();
                else
                    entry.link.update();
                break;
            case 'ready': {
                const key = m.id + ':' + m.move;
                const move = moves.get(key);
                moves.delete(key);
                if (m.ok)
                    move?.resolve(undefined);
                else
                    move?.reject(new Error('not ready'));
                break;
            }
            case 'detach':
                entry?.link.close();
                links.delete(Number(m.id));
                for (const key of [...moves.keys()])
                    if (key.startsWith(m.id + ':'))
                        moves.delete(key);
                break;
            case 'bye':
                bye();
                break;
        }
    };
    port.onmessage = (event) => handle(event.data);
    port.start?.();
    return bye;
}
function plain(value) {
    if (value === undefined)
        return undefined;
    try {
        return JSON.parse(JSON.stringify(value));
    }
    catch {
        return undefined;
    }
}
export class RemoteConnector {
    constructor(port, options = {}) {
        this.port = port;
        this.options = options;
        this.version = VERSION;
        this.hostVersion = null;
        this.links = new Map();
        this.acks = new Map();
        this.ids = 0;
        this.ackIds = 0;
        this.failed = null;
        this.helloTimer = null;
        this.pingTimer = null;
        this.pingDue = 0;
        this.awaiting = false;
        this.missed = 0;
        this.suspended = false;
        this.checks = new Set();
        port.onmessage = (event) => this.handle(event.data);
        port.start?.();
        if (options.fallback)
            this.helloTimer = setTimeout(() => this.fail(), HELLO_TIMEOUT_MS);
        this.post({ op: 'hello', v: PORT_PROTOCOL, version: VERSION });
        const locks = options.locks;
        if (locks) {
            const lock = 'wordplus-realtime-client:' + Math.random().toString(36).slice(2) + Date.now().toString(36);
            void locks.request(lock, () => {
                this.post({ op: 'lock', name: lock });
                return new Promise(() => { });
            }).catch(() => { });
        }
    }
    link(target, spec, sink) {
        const link = new RemoteLink(this, ++this.ids, target, spec, sink);
        if (this.failed)
            link.inner = this.failed.link(target, spec, sink);
        else {
            this.links.set(link.num, link);
            if (!this.suspended)
                link.attach();
        }
        return link;
    }
    check(within = CHECK_TIMEOUT_MS) {
        if (this.failed)
            return Promise.resolve(false);
        if (!this.options.fallback || this.suspended)
            return Promise.resolve(true);
        return new Promise((resolve) => {
            let timer = null;
            const settle = (answered) => {
                if (timer)
                    clearTimeout(timer);
                this.checks.delete(settle);
                resolve(answered);
            };
            this.checks.add(settle);
            timer = setTimeout(() => {
                settle(false);
                this.fail();
            }, within);
            this.post({ op: 'hello', v: PORT_PROTOCOL, version: VERSION });
        });
    }
    fail() {
        for (const settle of [...this.checks])
            settle(false);
        if (this.failed || !this.options.fallback)
            return;
        if (this.helloTimer)
            clearTimeout(this.helloTimer);
        if (this.pingTimer)
            clearTimeout(this.pingTimer);
        this.pingTimer = null;
        try {
            this.port.postMessage({ op: 'bye' });
        }
        catch { }
        this.failed = this.options.fallback();
        for (const link of this.links.values()) {
            link.sink.dropped('transport close');
            link.inner = this.failed.link(link.target, link.spec, link.sink);
            if (link.parting)
                link.inner.farewell?.(link.parting.event, link.parting.args);
            if (link.mark)
                link.inner.activity?.(link.mark);
        }
        this.links.clear();
        this.port.onmessage = null;
    }
    suspend() {
        if (this.suspended || this.failed)
            return;
        this.suspended = true;
        for (const link of this.links.values()) {
            this.post({ op: 'detach', id: link.num });
            link.sink.dropped('transport close');
        }
    }
    resume() {
        if (!this.suspended)
            return;
        this.suspended = false;
        this.awaiting = false;
        this.missed = 0;
        for (const link of this.links.values())
            link.attach();
    }
    schedulePing() {
        if (this.failed || !this.options.fallback)
            return;
        this.pingDue = Date.now() + PING_INTERVAL_MS;
        this.pingTimer = setTimeout(() => this.ping(), PING_INTERVAL_MS);
    }
    ping() {
        this.pingTimer = null;
        if (this.failed)
            return;
        if (this.suspended) {
            this.awaiting = false;
            this.missed = 0;
        }
        else {
            if (this.awaiting) {
                const late = Date.now() - this.pingDue > PING_INTERVAL_MS / 2;
                if (!late || this.missed > 0)
                    return this.fail();
                this.missed++;
            }
            this.awaiting = true;
            this.post({ op: 'hello', v: PORT_PROTOCOL, version: VERSION });
        }
        this.schedulePing();
    }
    post(message) {
        try {
            this.port.postMessage(message);
        }
        catch {
            this.fail();
        }
    }
    ack(fn) {
        this.acks.set(++this.ackIds, fn);
        return this.ackIds;
    }
    forget(link) {
        this.links.delete(link.num);
    }
    handle(m) {
        if (!m || typeof m.op !== 'string')
            return;
        if (m.op === 'hello') {
            this.hostVersion = typeof m.version === 'string' ? m.version : null;
            if (this.helloTimer)
                clearTimeout(this.helloTimer);
            this.helloTimer = null;
            this.awaiting = false;
            this.missed = 0;
            if (!this.pingTimer)
                this.schedulePing();
            for (const settle of [...this.checks])
                settle(true);
            return;
        }
        if (m.op === 'ack') {
            const fn = this.acks.get(m.ack);
            this.acks.delete(m.ack);
            fn?.(...this.decode(m.args));
            return;
        }
        const link = this.links.get(Number(m.id));
        if (!link)
            return;
        switch (m.op) {
            case 'event':
                if (typeof m.move === 'number')
                    link.pendings.get(m.move)?.fire(m.event, this.decode(m.args));
                else
                    link.sink.deliver(m.event, this.decode(m.args));
                break;
            case 'open':
                link.sid = typeof m.sid === 'string' ? m.sid : undefined;
                link.sink.opened(link.sid);
                break;
            case 'drop':
                link.sink.dropped(String(m.reason ?? 'transport close'));
                break;
            case 'refused':
                link.sink.refused(Object.assign(new Error(String(m.message ?? 'refused')), m.data === undefined ? {} : { data: m.data }), !!m.active);
                break;
            case 'prepare':
                link.prepare(Number(m.move));
                break;
            case 'moved':
                link.moved(Number(m.move));
                break;
        }
    }
    decode(args) {
        if (!Array.isArray(args))
            return [];
        return args.map((arg) => {
            const ask = arg?.[ASK];
            if (typeof ask !== 'number')
                return arg;
            return (...reply) => this.post({ op: 'reply', ask, args: reply });
        });
    }
}
class RemoteLink {
    constructor(conn, num, target, spec, sink) {
        this.conn = conn;
        this.num = num;
        this.target = target;
        this.spec = spec;
        this.sink = sink;
        this.inner = null;
        this.pendings = new Map();
        this.values = new Map();
        this.closed = false;
        this.parting = null;
        this.mark = null;
    }
    get id() {
        return this.inner ? this.inner.id : this.sid;
    }
    attach() {
        this.conn.post({
            op: 'attach', id: this.num, server: this.target.server, path: this.target.path,
            namespace: this.spec.namespace, auth: this.spec.auth(), rides: !!this.spec.rides, ready: !!this.spec.ready,
            ...(this.spec.share ? { share: this.spec.share } : {}),
        });
        if (this.parting)
            this.conn.post({ op: 'farewell', id: this.num, event: this.parting.event, args: this.parting.args });
        if (this.mark)
            this.conn.post({ op: 'activity', id: this.num, mark: this.mark });
    }
    activity(mark) {
        this.mark = mark;
        if (this.inner)
            return this.inner.activity?.(mark);
        if (this.closed)
            return;
        this.conn.post({ op: 'activity', id: this.num, mark });
    }
    farewell(event, args) {
        this.parting = event ? { event, args } : null;
        if (this.inner)
            return this.inner.farewell?.(event, args);
        if (this.closed)
            return;
        this.conn.post({ op: 'farewell', id: this.num, event, args });
    }
    emit(event, args, reply) {
        if (this.inner)
            return this.inner.emit(event, args, reply);
        if (this.closed)
            return;
        this.conn.post({ op: 'emit', id: this.num, event, args, ...(reply ? { ack: this.conn.ack(reply) } : {}) });
    }
    connect() {
        if (this.inner)
            return this.inner.connect();
        this.conn.post({ op: 'connect', id: this.num, auth: this.spec.auth() });
    }
    update() {
        if (this.inner)
            return this.inner.update();
        this.conn.post({ op: 'update', id: this.num, auth: this.spec.auth() });
    }
    close() {
        if (this.inner)
            return this.inner.close();
        if (this.closed)
            return;
        this.closed = true;
        this.conn.post({ op: 'detach', id: this.num });
        this.conn.forget(this);
        for (const pending of this.pendings.values())
            pending.end();
        this.pendings.clear();
    }
    prepare(move) {
        const pending = new RemotePending(this.conn, this.num, move);
        this.pendings.set(move, pending);
        this.sink.prepare(pending).then((value) => {
            this.values.set(move, value);
            this.conn.post({ op: 'ready', id: this.num, move, ok: true });
        }, () => {
            this.pendings.delete(move);
            pending.end();
            this.conn.post({ op: 'ready', id: this.num, move, ok: false });
        });
    }
    moved(move) {
        const value = this.values.get(move);
        this.values.delete(move);
        this.pendings.get(move)?.end();
        this.pendings.delete(move);
        this.sink.moved(value);
    }
}
class RemotePending {
    constructor(conn, id, move) {
        this.conn = conn;
        this.id = id;
        this.move = move;
        this.listeners = new Listeners();
        this.done = false;
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    once(event, fn) {
        this.listeners.on(event, fn, true);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    onAny(fn) {
        this.listeners.onAny(fn);
        return this;
    }
    emit(event, ...args) {
        if (this.done)
            return this;
        const fn = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
        this.conn.post({ op: 'emit', id: this.id, move: this.move, event, args, ...(fn ? { ack: this.conn.ack(fn) } : {}) });
        return this;
    }
    emitWithAck(event, ...args) {
        return new Promise((resolve) => this.emit(event, ...args, (first) => resolve(first)));
    }
    timeout(ms) {
        return {
            emit: (event, ...args) => {
                const fn = args.pop();
                this.emit(event, ...args, timedReply(fn, ms).reply);
            },
            emitWithAck: (event, ...args) => new Promise((resolve, reject) => {
                this.emit(event, ...args, timedReply((err, first) => err ? reject(err) : resolve(first), ms).reply);
            }),
        };
    }
    fire(event, args) {
        if (!this.done)
            this.listeners.fire(event, args);
    }
    end() {
        this.done = true;
        this.listeners.off();
        this.listeners.offAny();
    }
}
