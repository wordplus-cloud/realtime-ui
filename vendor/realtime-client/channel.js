export function specOf(options) {
    return {
        namespace: options.namespace, auth: options.auth, rides: !!options.rides, ready: !!options.ready,
        ...(typeof options.share === 'string' && options.share ? { share: options.share } : {}),
    };
}
const RESERVED = new Set(['connect', 'disconnect', 'connect_error']);
export const timedOut = () => new Error('operation has timed out');
export class Listeners {
    constructor() {
        this.byEvent = new Map();
        this.any = [];
    }
    on(event, fn, once = false) {
        const list = this.byEvent.get(event) ?? [];
        list.push({ fn, once });
        this.byEvent.set(event, list);
    }
    off(event, fn) {
        if (event === undefined) {
            this.byEvent.clear();
            return;
        }
        const list = this.byEvent.get(event);
        if (!list)
            return;
        const kept = fn ? list.filter((l) => l.fn !== fn) : [];
        if (kept.length > 0)
            this.byEvent.set(event, kept);
        else
            this.byEvent.delete(event);
    }
    onAny(fn) {
        this.any.push(fn);
    }
    offAny(fn) {
        this.any = fn ? this.any.filter((f) => f !== fn) : [];
    }
    fire(event, args, any = true) {
        if (any)
            for (const fn of [...this.any])
                fn(event, ...args);
        const list = this.byEvent.get(event);
        if (!list)
            return;
        for (const l of [...list]) {
            if (l.once)
                this.off(event, l.fn);
            l.fn(...args);
        }
    }
    count(event) {
        return this.byEvent.get(event)?.length ?? 0;
    }
}
export function timedReply(fn, ms) {
    let done = false;
    const timer = setTimeout(() => {
        if (done)
            return;
        done = true;
        fn(timedOut());
    }, ms);
    return {
        reply: (...args) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            fn(null, ...args);
        },
        cancel: () => {
            done = true;
            clearTimeout(timer);
        },
    };
}
export class Channel {
    constructor(options) {
        this.options = options;
        this.connected = false;
        this.active = true;
        this.listeners = new Listeners();
        this.link = null;
        this.queue = [];
        this.closed = false;
        this.parting = null;
        this.mark = null;
    }
    get namespace() {
        return this.options.namespace;
    }
    get id() {
        return this.link?.id;
    }
    get isClosed() {
        return this.closed;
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
    removeAllListeners(event) {
        this.listeners.off(event);
        return this;
    }
    onAny(fn) {
        this.listeners.onAny(fn);
        return this;
    }
    offAny(fn) {
        this.listeners.offAny(fn);
        return this;
    }
    listenerCount(event) {
        return this.listeners.count(event);
    }
    emit(event, ...args) {
        const fn = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
        this.send(event, args, fn);
        return this;
    }
    emitWithAck(event, ...args) {
        return new Promise((resolve) => this.send(event, args, (first) => resolve(first)));
    }
    timeout(ms) {
        return {
            emit: (event, ...args) => {
                const fn = args.pop();
                if (typeof fn !== 'function')
                    throw new Error('timeout().emit needs a callback last');
                this.send(event, args, timedReply(fn, ms).reply);
            },
            emitWithAck: (event, ...args) => new Promise((resolve, reject) => {
                this.send(event, args, timedReply((err, first) => err ? reject(err) : resolve(first), ms).reply);
            }),
        };
    }
    connect() {
        if (this.closed)
            return this;
        this.active = true;
        if (this.link)
            this.link.connect();
        return this;
    }
    update() {
        this.link?.update();
        return this;
    }
    farewell(event, ...args) {
        this.parting = event ? { event, args } : null;
        this.link?.farewell?.(event ?? null, args);
        return this;
    }
    activity(mark) {
        if (this.closed)
            return this;
        this.mark = mark;
        this.link?.activity?.(mark);
        return this;
    }
    close() {
        if (this.closed)
            return this;
        this.closed = true;
        this.active = false;
        this.queue = [];
        const was = this.connected;
        this.connected = false;
        this.link?.close();
        if (was)
            this.listeners.fire('disconnect', ['io client disconnect'], false);
        return this;
    }
    disconnect() {
        return this.close();
    }
    bind(link) {
        if (this.closed) {
            link.close();
            return;
        }
        this.link = link;
        const queue = this.queue;
        this.queue = [];
        for (const send of queue)
            send(link);
        if (this.parting)
            link.farewell?.(this.parting.event, this.parting.args);
        if (this.mark)
            link.activity?.(this.mark);
    }
    send(event, args, reply) {
        if (this.closed)
            return;
        if (RESERVED.has(event))
            throw new Error('"' + event + '" is a reserved event name');
        if (this.link)
            this.link.emit(event, args, reply);
        else
            this.queue.push((link) => link.emit(event, args, reply));
    }
    deliver(event, args) {
        if (this.closed)
            return;
        this.listeners.fire(event, args);
    }
    opened(_id) {
        if (this.closed)
            return;
        this.connected = true;
        this.active = true;
        this.listeners.fire('connect', [], false);
    }
    dropped(reason) {
        if (this.closed || !this.connected)
            return;
        this.connected = false;
        this.listeners.fire('disconnect', [reason], false);
    }
    refused(error, active) {
        if (this.closed)
            return;
        this.active = active;
        this.listeners.fire('connect_error', [error], false);
    }
    prepare(next) {
        if (this.closed || !this.options.ready)
            return Promise.resolve(undefined);
        return this.options.ready(next);
    }
    moved(value) {
        if (this.closed)
            return;
        this.options.moved?.(value);
    }
}
