import { ActivityClock } from './activity.js';
export class SharedNamespace {
    constructor(make, first, onEmpty) {
        this.onEmpty = onEmpty;
        this.sharers = [];
        this.connected = false;
        this.refusal = null;
        this.preparing = null;
        this.closed = false;
        this.clock = new ActivityClock(() => this.tell());
        this.told = false;
        this.toldNext = false;
        const spec = {
            namespace: first.namespace,
            auth: () => (this.sharers[0]?.spec ?? first).auth(),
            rides: first.rides,
            ready: true,
            share: first.share,
        };
        this.link = make(spec, this.sink());
    }
    join(spec, sink) {
        const sharer = { spec, sink, open: false, parting: null };
        this.sharers.push(sharer);
        this.clock.here(sharer);
        queueMicrotask(() => {
            if (!this.sharers.includes(sharer) || sharer.open)
                return;
            if (this.connected) {
                sharer.open = true;
                sink.opened(this.sid);
            }
            else if (this.refusal) {
                sink.refused(this.refusal.error, this.refusal.active);
            }
        });
        if (this.preparing)
            this.preparing.values.set(sharer, sink.prepare(this.preparing.next));
        const shared = this;
        return {
            get id() {
                return shared.link.id;
            },
            emit: (event, args, reply) => this.link.emit(event, args, reply),
            connect: () => this.link.connect(),
            update: () => this.link.update(),
            close: () => this.leave(sharer),
            farewell: (event, args) => {
                sharer.parting = event ? { event, args } : null;
            },
            activity: (mark) => {
                if (this.sharers.includes(sharer))
                    this.clock.mark(sharer, mark);
            },
        };
    }
    tell() {
        const idle = this.clock.idle;
        if (!this.connected || idle === this.told)
            return;
        this.told = idle;
        this.link.emit('activity', [{ idle }]);
    }
    leave(sharer) {
        const i = this.sharers.indexOf(sharer);
        if (i < 0)
            return;
        this.sharers.splice(i, 1);
        this.preparing?.values.delete(sharer);
        if (this.sharers.length === 0) {
            if (this.closed)
                return;
            this.closed = true;
            this.clock.stop();
            this.link.close();
            this.onEmpty();
        }
        else {
            if (sharer.parting && this.connected)
                this.link.emit(sharer.parting.event, sharer.parting.args);
            this.clock.gone(sharer);
        }
    }
    sink() {
        const each = (fn) => {
            for (const sharer of [...this.sharers])
                fn(sharer.sink);
        };
        return {
            deliver: (event, args) => each((s) => s.deliver(event, args)),
            opened: (sid) => {
                this.connected = true;
                this.sid = sid;
                this.refusal = null;
                this.told = false;
                this.tell();
                for (const sharer of [...this.sharers]) {
                    sharer.open = true;
                    sharer.sink.opened(sid);
                }
            },
            dropped: (reason) => {
                this.connected = false;
                for (const sharer of this.sharers)
                    sharer.open = false;
                each((s) => s.dropped(reason));
            },
            refused: (error, active) => {
                this.connected = false;
                this.refusal = { error, active };
                for (const sharer of this.sharers)
                    sharer.open = false;
                each((s) => s.refused(error, active));
            },
            prepare: (next) => this.prepare(next),
            moved: (values) => {
                const given = values instanceof Map ? values : new Map();
                this.told = this.toldNext;
                this.tell();
                for (const sharer of [...this.sharers]) {
                    if (given.has(sharer)) {
                        sharer.sink.moved(given.get(sharer));
                    }
                    else {
                        sharer.sink.dropped('transport close');
                        sharer.open = true;
                        sharer.sink.opened(this.link.id);
                    }
                }
            },
        };
    }
    async prepare(next) {
        const values = new Map();
        this.toldNext = this.clock.idle;
        if (this.toldNext)
            next.emit('activity', { idle: true });
        for (const sharer of this.sharers)
            values.set(sharer, sharer.sink.prepare(next));
        this.preparing = { next, values };
        try {
            for (;;) {
                const batch = [...values.entries()];
                await Promise.all(batch.map(([, value]) => value));
                if ([...values.keys()].every((sharer) => batch.some(([s]) => s === sharer)))
                    break;
            }
            const given = new Map();
            for (const [sharer, value] of values)
                given.set(sharer, await value);
            return given;
        }
        finally {
            if (this.preparing?.next === next)
                this.preparing = null;
        }
    }
}
