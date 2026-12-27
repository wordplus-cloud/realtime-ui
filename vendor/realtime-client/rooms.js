import { Activity } from './activity.js';
import { Listeners } from './channel.js';
import { embeddedConnector } from './embedded.js';
import { RealtimeError } from './errors.js';
import { labelOf, keyring as pageKeyring, utf8Decode } from './keys.js';
import { realtime } from './registry.js';
import { siteRequest } from './site.js';
export { RealtimeError };
export const ROOMS_NAMESPACE = '/channels';
export const EMBEDDED_FINAL = ['wrong_origin', 'not_licensed', 'not_included'];
const EMBEDDED_AGAIN = ['try_later', 'over_capacity'];
export const EMBEDDED_RETRY_MS = [1000, 2000, 4000, 8000, 15000, 30000];
const EMBEDDED_STEADY_MS = 60000;
const ANSWER_MS = 8000;
const JOIN_MAX = 100;
const RENEW_BEFORE_S = 600;
const FRESH_S = 60;
const RENEW_AFTER_MS = 1100;
const nowS = () => Math.floor(Date.now() / 1000);
export function rooms(options) {
    return new Rooms(options);
}
export class Rooms {
    constructor(options) {
        this.options = options;
        this.tab = newTab();
        this.held = new Map();
        this.tokens = new Map();
        this.listeners = new Listeners();
        this.batch = null;
        this.joining = null;
        this.leaving = null;
        this.many = true;
        this.renewal = null;
        this.closed = false;
        this.holders = new Set();
        this.identityRenewal = null;
        this.answerers = new Map();
        this.queue = Promise.resolve();
        this.waiting = 0;
        this.ended = null;
        this.retry = null;
        this.retries = 0;
        this.upSince = 0;
        this.site = options.site;
        this.keyring = options.keyring ?? pageKeyring();
        this.keyring.add(options.keys?.entries ?? [], 'page');
        this.identity = options.keys?.identity?.token ? options.keys.identity : null;
        this.releaseKeys = holdKeyring(this.keyring, options.keys?.endpoint ? (labels) => this.askKeys(labels) : null);
        this.scheduleIdentity();
        this.online = new Online(this);
        const attach = options.attach ?? (options.embedded
            ? (o) => embeddedConnector().attach({ server: options.server, path: options.path }, o)
            : (o) => realtime({ ...options, user: options.perUser ? this.user : options.user ?? null }).attach(o));
        this.socket = attach({
            namespace: ROOMS_NAMESPACE,
            auth: () => ({ site: this.site, rt: 3 }),
            share: this.site,
            ready: (next) => this.joinAll(next),
            moved: () => this.listeners.fire('moved', [], false),
        });
        this.socket.farewell('bye', { tab: this.tab });
        this.activity = new Activity((mark) => this.socket.activity(mark));
        this.socket.on('connect', () => {
            this.upSince = Date.now();
            this.listeners.fire('connected', [], false);
            void this.joinAll();
        });
        this.socket.on('disconnect', (reason) => {
            for (const room of this.held.values())
                room.lost();
            this.listeners.fire('disconnected', [reason], false);
            if (this.options.embedded && reason === 'io server disconnect')
                this.connectAgain();
        });
        this.socket.on('connect_error', (error) => {
            this.listeners.fire('error', [{ code: error.message }], false);
            if (!this.options.embedded || this.socket.active)
                return;
            if (EMBEDDED_FINAL.includes(error.message))
                this.end(error.message);
            else if (EMBEDDED_AGAIN.includes(error.message))
                this.connectAgain();
        });
        this.socket.on('e', (e) => this.deliver(e, false));
        this.socket.on('join', (m) => {
            if (!m || m.x === this.tab || !this.held.has(m.room))
                return;
            this.inOrder([m.info], () => this.held.get(m.room)?.memberJoined(String(m.id), this.openInfo(m.info)));
        });
        this.socket.on('leave', (m) => this.inOrder([], () => this.held.get(m?.room)?.memberLeft(String(m?.id))));
        this.socket.on('count', (c) => this.held.get(c?.room)?.counted(Number(c?.n) || 0));
        this.socket.on('view', (v) => {
            if (!v || typeof v.of !== 'string')
                return;
            for (const room of this.held.values())
                room.view.heard(v.of, String(v.id), v.on === true);
        });
        this.socket.on('kicked', (k) => {
            if (k?.tab !== this.tab)
                return;
            const room = this.held.get(k.room);
            if (!room)
                return;
            this.tokens.delete(k.room);
            if (k.renew) {
                room.lost();
                setTimeout(() => {
                    if (this.held.get(k.room) === room && this.socket.connected)
                        void this.joinOne(room);
                }, RENEW_AFTER_MS);
                return;
            }
            this.held.delete(k.room);
            room.failed('kicked');
        });
        this.socket.on('signed_out', () => {
            this.identity = null;
            this.listeners.fire('signed_out', [], false);
            setTimeout(() => void this.renewIdentity(), RENEW_AFTER_MS);
        });
        this.socket.on('ask', (q) => this.answerAsk(q));
        this.socket.on('u', (u) => {
            if (!u || typeof u.event !== 'string' || u.x === this.tab)
                return;
            this.inOrder([u.data], () => {
                const data = this.openData(u.data);
                if (data === undefined && u.data !== undefined)
                    this.listeners.fire('error', [{ code: 'unopened', event: u.event, label: labelOf(u.data) }], false);
                else
                    this.listeners.fire(u.event, [data, { at: u.at }]);
            });
        });
        this.socket.on('online', (o) => this.online.changed(o));
        this.socket.on('online_count', (c) => this.online.counted(Number(c?.n) || 0));
    }
    carry(more) {
        if (more === this.options)
            return;
        const known = new Set((this.options.grants ?? []).map((g) => g.token));
        const added = (more.grants ?? []).filter((g) => g?.token && !known.has(g.token));
        if (added.length)
            this.options.grants = [...(this.options.grants ?? []), ...added];
        this.keyring.add(more.keys?.entries ?? [], 'page');
    }
    get connected() {
        return this.socket.connected;
    }
    get unavailable() {
        return this.ended;
    }
    get user() {
        const sub = this.identity ? payloadOf(this.identity.token)?.sub : undefined;
        return sub === undefined || sub === null ? null : String(sub);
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
    answer(event, fn) {
        if (fn)
            this.answerers.set(event, fn);
        else
            this.answerers.delete(event);
        return this;
    }
    rideFor(hold) {
        this.holders.add(hold);
        return { socket: this.socket, tab: this.tab, options: this.options, keyring: this.keyring, release: () => this.holders.delete(hold) };
    }
    async users(ids) {
        if (!this.identity)
            await this.askKeys([]);
        if (!this.identity)
            throw new RealtimeError('no_identity');
        const wanted = [...new Set(ids.map(String))].filter((id) => id !== '' && id !== '0').slice(0, 100);
        if (wanted.length === 0)
            return {};
        const asked = wanted.map((id) => (/^-?[1-9]\d{0,15}$/.test(id) ? Number(id) : id));
        let reply = await this.ask(this.socket, 'users', { tab: this.tab, ids: asked });
        if (reply?.error === 'no_identity') {
            await this.identify(this.socket);
            reply = await this.ask(this.socket, 'users', { tab: this.tab, ids: asked });
        }
        if (!reply?.ok)
            throw new RealtimeError(reply?.error ?? 'server');
        const found = reply.users && typeof reply.users === 'object' ? reply.users : {};
        await this.keyring.ensure(this.keyring.missing(found));
        const users = {};
        for (const [id, profile] of Object.entries(found)) {
            if (!profile || typeof profile !== 'object')
                continue;
            const opened = { user_id: /^-?[1-9]\d{0,15}$/.test(id) ? Number(id) : id };
            for (const [field, value] of Object.entries(profile)) {
                if (field !== 'user_id')
                    opened[field] = this.openDeep(value, 0);
            }
            users[id] = opened;
        }
        return users;
    }
    join(name) {
        let room = this.held.get(name);
        if (room)
            return room;
        room = new Room(this, name);
        if (this.ended) {
            const code = this.ended;
            const failing = room;
            queueMicrotask(() => failing.failed(code));
            return room;
        }
        this.held.set(name, room);
        if (this.tokens.has(name))
            this.scheduleRenewal();
        if (this.socket.connected)
            this.joinSoon(room);
        return room;
    }
    room(name) {
        return this.held.get(name);
    }
    leave(name) {
        const room = this.held.get(name);
        if (!room)
            return;
        this.held.delete(name);
        room.ended();
        if (this.socket.connected)
            this.leaveSoon(name);
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        if (this.renewal)
            clearTimeout(this.renewal);
        if (this.identityRenewal)
            clearTimeout(this.identityRenewal);
        if (this.retry)
            clearTimeout(this.retry);
        this.retry = null;
        for (const room of this.held.values())
            room.ended();
        this.held.clear();
        this.activity.stop();
        this.socket.close();
        this.releaseKeys();
    }
    connectAgain() {
        if (this.closed || this.ended || this.retry)
            return;
        if (this.upSince && Date.now() - this.upSince >= EMBEDDED_STEADY_MS)
            this.retries = 0;
        this.upSince = 0;
        const wait = EMBEDDED_RETRY_MS[Math.min(this.retries, EMBEDDED_RETRY_MS.length - 1)];
        this.retries++;
        this.retry = setTimeout(() => {
            this.retry = null;
            if (!this.closed && !this.ended && !this.socket.connected)
                this.socket.connect();
        }, wait);
    }
    end(code) {
        if (this.closed || this.ended)
            return;
        this.ended = code;
        if (this.renewal)
            clearTimeout(this.renewal);
        if (this.retry)
            clearTimeout(this.retry);
        this.renewal = null;
        this.retry = null;
        const rooms = [...this.held.values()];
        this.held.clear();
        this.tokens.clear();
        this.activity.stop();
        this.socket.close();
        for (const room of rooms)
            room.failed(code);
        this.listeners.fire('unavailable', [{ code }], false);
    }
    async send(room, event, data, mode) {
        if (room.state === 'failed' || room.state === 'left')
            throw new RealtimeError(room.error ?? 'left');
        const label = this.keyring.newest('ch:' + room.name + ':');
        const sent = label ? (this.keyring.sealJson(packBinary(data), label) ?? data) : data;
        const payload = { tab: this.tab, room: room.name, event, data: sent, ...(mode.volatile ? { v: 1 } : {}) };
        if (!mode.ack) {
            if (mode.volatile) {
                if (room.state === 'joined' && this.socket.connected)
                    this.sendPlain(room, event, payload);
                return null;
            }
            await room.ready;
            this.sendPlain(room, event, payload);
            return null;
        }
        await room.ready;
        const reply = await this.ask(this.socket, 'emit', payload, mode.timeout);
        if (!reply?.ok)
            throw new RealtimeError(reply?.error ?? 'server');
        if (typeof reply.id === 'string')
            room.seen(reply.id);
        return { id: reply.id, at: reply.at };
    }
    sendPlain(room, event, payload) {
        if (!room.firstOf(event)) {
            this.socket.emit('emit', payload);
            return;
        }
        void this.ask(this.socket, 'emit', payload).then((reply) => {
            if (reply?.error && reply.error !== 'timeout')
                room.refused(event, reply.error);
        });
    }
    async history(room, ask) {
        await room.ready;
        const reply = await this.ask(this.socket, 'history', { tab: this.tab, room: room.name, ...ask });
        if (!reply?.ok)
            throw new RealtimeError(reply?.error ?? 'server');
        const events = Array.isArray(reply.events) ? reply.events : [];
        await this.keyring.ensure(this.keyring.missing(events.map((e) => e?.data)));
        return {
            events: events.map((e) => ({ event: e.event, data: this.openData(e.data) ?? null, id: e.id, at: e.at, ...(e.from !== undefined ? { from: String(e.from) } : {}) })),
            more: !!reply.more,
        };
    }
    async membersPage(room, cursor = '0', limit) {
        await room.ready;
        const reply = await this.ask(this.socket, 'members', { tab: this.tab, room: room.name, cursor, ...(limit ? { limit } : {}) });
        if (!reply?.ok)
            throw new RealtimeError(reply?.error ?? 'server');
        const list = Array.isArray(reply.list) ? reply.list : [];
        await this.keyring.ensure(this.keyring.missing(list.map((m) => m?.info)));
        return { list: list.map((m) => ({ id: String(m.id), info: this.openInfo(m.info) })), next: String(reply.next ?? '0') };
    }
    async request(event, payload) {
        if (!this.identity)
            await this.askKeys([]);
        if (!this.identity)
            throw new RealtimeError('no_identity');
        let reply = await this.ask(this.socket, event, { tab: this.tab, ...payload });
        if (reply?.error === 'no_identity') {
            await this.identify(this.socket);
            reply = await this.ask(this.socket, event, { tab: this.tab, ...payload });
        }
        if (!reply?.ok)
            throw new RealtimeError(reply?.error ?? 'server');
        return reply;
    }
    async joinAll(via) {
        await Promise.all([
            this.identify(via),
            this.joinMany([...this.held.values()], via),
            this.online.again(via).catch(() => { }),
            ...[...this.holders].map((hold) => hold(via).catch(() => { })),
        ]);
    }
    async identify(via, renew = true) {
        if (!this.identity || (!via && !this.socket.connected))
            return;
        const token = this.identity.token;
        const reply = await this.ask(via ?? this.socket, 'identify', { tab: this.tab, token });
        if (reply?.error === 'expired' && renew && this.identity?.token === token) {
            this.identity = null;
            setTimeout(() => void this.renewIdentity(), RENEW_AFTER_MS);
        }
    }
    async renewIdentity() {
        if (this.closed)
            return;
        await this.askKeys([], false);
        if (!this.identity || !this.socket.connected)
            return;
        await Promise.all([this.online.again().catch(() => { }), ...[...this.holders].map((hold) => hold().catch(() => { }))]);
    }
    answerAsk(q) {
        const fn = q && typeof q.id === 'string' && typeof q.event === 'string' ? this.answerers.get(q.event) : undefined;
        if (!fn)
            return;
        this.inOrder([q.data], () => {
            const data = this.openData(q.data);
            if (data === undefined && q.data !== undefined)
                return;
            void (async () => {
                let reply;
                try {
                    reply = await fn(data, { at: Number(q.at) || Date.now() });
                }
                catch {
                    return;
                }
                const label = this.user === null ? null : this.keyring.newest('u:' + this.user + ':');
                const sent = label ? (this.keyring.sealJson(packBinary(reply ?? null), label) ?? reply) : reply;
                await this.ask(this.socket, 'reply', { tab: this.tab, id: q.id, data: sent ?? null });
            })();
        });
    }
    async askKeys(labels, renew = true) {
        const keys = this.options.keys;
        if (!keys?.endpoint)
            return;
        let answer = null;
        try {
            const res = await siteRequest(this.options, { endpoint: keys.endpoint, headers: keys.headers, nonce: keys.nonce }, { labels });
            if (res.ok)
                answer = await res.json();
        }
        catch {
            return;
        }
        this.keyring.add(answer?.keys ?? [], 'site');
        if (answer?.identity?.token && answer.identity.token !== this.identity?.token) {
            this.identity = answer.identity;
            this.scheduleIdentity();
            await this.identify(undefined, renew);
        }
    }
    scheduleIdentity() {
        if (this.identityRenewal)
            clearTimeout(this.identityRenewal);
        this.identityRenewal = null;
        if (this.closed || !this.identity || !this.options.keys?.endpoint)
            return;
        const inS = Math.max(30, Number(this.identity.exp) - RENEW_BEFORE_S - nowS());
        this.identityRenewal = setTimeout(() => {
            this.identityRenewal = null;
            void this.askKeys([]);
        }, inS * 1000);
    }
    openDeep(value, depth) {
        if (typeof value === 'string')
            return this.keyring.open(value);
        if (depth > 8 || value === null || typeof value !== 'object')
            return value;
        if (Array.isArray(value))
            return value.map((item) => this.openDeep(item, depth + 1));
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.openDeep(item, depth + 1)]));
    }
    openInfo(info) {
        const opened = this.keyring.openJson(info);
        return opened === undefined ? null : opened;
    }
    openData(data) {
        const opened = this.keyring.openJson(data);
        return opened === undefined ? undefined : unpackBinary(opened);
    }
    inOrder(values, then) {
        const missing = this.keyring.missing(values);
        if (missing.length === 0 && this.waiting === 0) {
            then();
            return;
        }
        this.waiting++;
        this.queue = this.queue
            .then(() => this.keyring.ensure(missing))
            .then(() => {
            this.waiting--;
            try {
                then();
            }
            catch (error) {
                console.error(error);
            }
        });
    }
    joinSoon(room) {
        if (!this.joining) {
            const joining = new Set();
            this.joining = joining;
            queueMicrotask(() => {
                if (this.joining === joining)
                    this.joining = null;
                void this.joinMany([...joining]);
            });
        }
        this.joining.add(room);
    }
    async joinMany(rooms, via) {
        if (rooms.length > JOIN_MAX) {
            const parts = [];
            for (let i = 0; i < rooms.length; i += JOIN_MAX)
                parts.push(rooms.slice(i, i + JOIN_MAX));
            await Promise.all(parts.map((part) => this.joinMany(part, via)));
            return;
        }
        if (rooms.length < 2 || !this.many) {
            await Promise.all(rooms.map((room) => this.joinOne(room, via)));
            return;
        }
        const tokens = await Promise.all(rooms.map((room) => this.tokenFor(room.name)));
        const sent = [];
        const asked = [];
        const going = [];
        rooms.forEach((room, i) => {
            const token = tokens[i];
            if (this.held.get(room.name) !== room)
                return;
            if (token === undefined) {
                if (room.state !== 'failed')
                    room.failed('auth_failed');
                return;
            }
            let t = sent.indexOf(token);
            if (t < 0)
                t = sent.push(token) - 1;
            asked.push({ room: room.name, t, ...(room.lastId ? { since: room.lastId } : {}) });
            going.push(room);
        });
        if (going.length < 2) {
            await Promise.all(going.map((room) => this.joinOne(room, via)));
            return;
        }
        for (const room of going)
            room.view.pause();
        const reply = await this.ask(via ?? this.socket, 'join', { tab: this.tab, tokens: sent, rooms: asked });
        if (reply?.error === 'bad_request' && !reply.rooms) {
            this.many = false;
            await Promise.all(going.map((room) => this.joinOne(room, via)));
            return;
        }
        await Promise.all(going.map((room) => this.joined(room, reply?.ok ? reply.rooms?.[room.name] : reply, via)));
    }
    leaveSoon(name) {
        if (!this.leaving) {
            const leaving = new Set();
            this.leaving = leaving;
            queueMicrotask(() => {
                if (this.leaving === leaving)
                    this.leaving = null;
                void this.leaveMany([...leaving]);
            });
        }
        this.leaving.add(name);
    }
    async leaveMany(names) {
        if (!this.socket.connected || names.length === 0)
            return;
        if (names.length > 1 && this.many) {
            const reply = await this.ask(this.socket, 'leave', { tab: this.tab, rooms: names });
            if (!(reply?.error === 'bad_request'))
                return;
            this.many = false;
        }
        for (const room of names)
            this.socket.emit('leave', { tab: this.tab, room });
    }
    async joinOne(room, via, retry = true) {
        const token = await this.tokenFor(room.name);
        if (this.held.get(room.name) !== room)
            return;
        if (token === undefined) {
            if (room.state !== 'failed')
                room.failed('auth_failed');
            return;
        }
        const since = room.lastId;
        room.view.pause();
        const reply = await this.ask(via ?? this.socket, 'join', { tab: this.tab, room: room.name, token, ...(since ? { since } : {}) });
        await this.joined(room, reply, via, retry);
    }
    async joined(room, reply, via, retry = true) {
        if (this.held.get(room.name) !== room)
            return;
        if (reply?.ok) {
            const members = reply.members;
            const missed = Array.isArray(reply.missed) ? reply.missed : [];
            this.inOrder([members?.list, ...missed.map((e) => e?.data)], () => {
                if (this.held.get(room.name) !== room)
                    return;
                room.view.reset(reply.view);
                room.joined(members ? { count: members.count, list: (members.list ?? []).map((m) => ({ id: String(m.id), info: this.openInfo(m.info) })) } : undefined, typeof reply.count === 'number' ? reply.count : undefined);
                for (const e of missed)
                    this.deliver({ ...e, room: room.name }, true);
                if (reply.gap)
                    room.fire('error', [{ code: 'gap' }]);
            });
        }
        else if (reply?.error === 'expired' && retry) {
            this.tokens.delete(room.name);
            await this.joinOne(room, via, false);
        }
        else {
            if (reply?.error !== 'timeout')
                this.tokens.delete(room.name);
            room.failed(reply?.error ?? 'server');
        }
    }
    ask(via, event, payload, ms = ANSWER_MS) {
        return via.timeout(ms).emitWithAck(event, payload).catch(() => ({ error: 'timeout' }));
    }
    async tokenFor(name) {
        const held = this.tokens.get(name);
        if (held && held.exp - nowS() > FRESH_S)
            return held.token;
        const open = (this.options.grants ?? []).find((g) => g.exp - nowS() > FRESH_S && g.rooms.some((pattern) => patternMatches(pattern, name)));
        if (open)
            return open.token;
        await this.requestToken(name);
        return this.tokens.get(name)?.token;
    }
    requestToken(name) {
        if (!this.batch) {
            const batch = { names: new Set(), done: Promise.resolve() };
            batch.done = Promise.resolve().then(() => {
                if (this.batch === batch)
                    this.batch = null;
                return this.authorize([...batch.names]);
            });
            this.batch = batch;
        }
        this.batch.names.add(name);
        return this.batch.done;
    }
    async authorize(names) {
        let grant;
        try {
            grant = await (this.options.authorize ?? ((n) => this.viaRoute(n)))(names);
        }
        catch {
            grant = { denied: Object.fromEntries(names.map((n) => [n, 'auth_failed'])) };
        }
        const exp = Number(grant?.exp) || nowS() + 3600;
        this.keyring.add(grant?.keys ?? [], 'site');
        for (const name of names) {
            const denied = grant?.denied?.[name];
            if (denied) {
                this.tokens.delete(name);
                this.held.get(name)?.failed(denied);
            }
            else if (typeof grant?.token === 'string' && grant.token)
                this.tokens.set(name, { token: grant.token, exp });
        }
        this.scheduleRenewal();
    }
    async viaRoute(names) {
        const auth = this.options.auth;
        if (!auth)
            return { denied: Object.fromEntries(names.map((n) => [n, 'no_auth'])) };
        const res = await siteRequest(this.options, auth, { rooms: names });
        if (!res.ok)
            throw new Error('auth ' + res.status);
        return (await res.json());
    }
    scheduleRenewal() {
        if (this.renewal)
            clearTimeout(this.renewal);
        this.renewal = null;
        if (this.closed)
            return;
        for (const [name, t] of this.tokens)
            if (!this.held.has(name) && t.exp - nowS() <= FRESH_S)
                this.tokens.delete(name);
        const held = [...this.tokens.entries()].filter(([name]) => this.held.has(name));
        if (held.length === 0)
            return;
        const first = Math.min(...held.map(([, t]) => t.exp));
        const inS = Math.max(30, first - RENEW_BEFORE_S - nowS());
        this.renewal = setTimeout(() => {
            this.renewal = null;
            for (const name of this.tokens.keys())
                if (this.held.has(name))
                    void this.requestToken(name);
        }, inS * 1000);
    }
    deliver(e, replayed) {
        if (!e || typeof e.event !== 'string' || e.x === this.tab)
            return;
        const room = this.held.get(e.room);
        if (!room)
            return;
        this.inOrder([e.data], () => {
            if (this.held.get(e.room) !== room || room.state === 'failed')
                return;
            if (typeof e.id === 'string' && !room.fresh(e.id))
                return;
            const data = this.openData(e.data);
            const meta = { ...(e.from !== undefined ? { from: String(e.from) } : {}), ...(e.id !== undefined ? { id: e.id } : {}), ...(e.at !== undefined ? { at: e.at } : {}), ...(replayed ? { replayed } : {}) };
            if (data === undefined && e.data !== undefined)
                room.fire('error', [{ code: 'unopened', event: e.event, label: labelOf(e.data) }]);
            else
                room.fire(e.event, [data, meta], true);
        });
    }
}
const EMIT_REFUSALS = {
    not_allowed: 'the rule of this room on your server does not list it in `emit`, or answers `readOnly` for this user',
    forbidden: 'this page is not in the room',
    bad_event: 'the server takes no event by this name, or the name is a reserved one',
    too_large: 'it is over 1 MB',
    rate_limited: 'this connection sends more than 50 events a second',
};
const ASKED_MOST = 64;
export class Room {
    constructor(owner, name) {
        this.owner = owner;
        this.name = name;
        this.state = 'joining';
        this.error = null;
        this.members = new Map();
        this.count = null;
        this.view = new RoomView();
        this.lastId = null;
        this.listeners = new Listeners();
        this.asked = new Set();
        this.ready = this.pendingReady();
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
    offAny(fn) {
        this.listeners.offAny(fn);
        return this;
    }
    emit(event, data) {
        void this.owner.send(this, event, data ?? null, { ack: false }).catch((error) => this.emitFailed(event, error));
    }
    emitWithAck(event, data) {
        return this.owner.send(this, event, data ?? null, { ack: true });
    }
    get volatile() {
        return {
            emit: (event, data) => void this.owner.send(this, event, data ?? null, { ack: false, volatile: true }).catch((error) => this.emitFailed(event, error)),
            emitWithAck: (event, data) => this.owner.send(this, event, data ?? null, { ack: true, volatile: true }),
        };
    }
    timeout(ms) {
        return {
            emit: (event, data) => this.emit(event, data),
            emitWithAck: (event, data) => this.owner.send(this, event, data ?? null, { ack: true, timeout: ms }),
        };
    }
    history(ask = {}) {
        return this.owner.history(this, ask);
    }
    membersPage(cursor = '0', limit) {
        return this.owner.membersPage(this, cursor, limit);
    }
    leave() {
        this.owner.leave(this.name);
    }
    firstOf(event) {
        if (this.asked.has(event) || this.asked.size >= ASKED_MOST)
            return false;
        this.asked.add(event);
        return true;
    }
    refused(event, code) {
        console.warn(`wordplus-realtime: room ${this.name} refused the event "${event}" (${code})${EMIT_REFUSALS[code] ? ': ' + EMIT_REFUSALS[code] : ''}.`);
        this.listeners.fire('error', [{ code, event }], false);
    }
    emitFailed(event, error) {
        const code = error?.code ?? 'server';
        if (code !== 'left' && this.firstOf(event))
            this.refused(event, code);
    }
    joined(members, count) {
        this.state = 'joined';
        this.error = null;
        if (members) {
            this.members.clear();
            for (const m of members.list ?? [])
                this.members.set(m.id, m.info);
        }
        if (count !== undefined)
            this.count = Math.max(count, this.members.size);
        this.resolveReady();
        this.listeners.fire('joined', [[...this.members].map(([id, info]) => ({ id, info }))], false);
    }
    failed(code) {
        this.state = 'failed';
        this.error = code;
        this.members.clear();
        this.count = null;
        this.view.reset(undefined);
        this.rejectReady(new RealtimeError(code));
        this.ready = this.pendingReady();
        this.listeners.fire(code === 'kicked' ? 'kicked' : 'error', [{ code }], false);
    }
    lost() {
        if (this.state !== 'joined')
            return;
        this.state = 'joining';
        this.view.pause();
        this.ready = this.pendingReady();
    }
    ended() {
        this.state = 'left';
        this.rejectReady(new RealtimeError('left'));
    }
    memberJoined(id, info) {
        if (!this.members.has(id) && this.count !== null)
            this.count++;
        this.members.set(id, (info ?? null));
        this.listeners.fire('join', [{ id, info: info ?? null }], false);
    }
    memberLeft(id) {
        if (this.members.delete(id) && this.count !== null)
            this.count = Math.max(0, this.count - 1);
        this.listeners.fire('leave', [{ id }], false);
    }
    counted(n) {
        this.count = n;
        this.listeners.fire('count', [n], false);
    }
    fresh(id) {
        if (!KEPT.test(id))
            return true;
        if (this.lastId !== null && compareIds(id, this.lastId) <= 0)
            return false;
        this.lastId = id;
        return true;
    }
    seen(id) {
        if (KEPT.test(id) && (this.lastId === null || compareIds(id, this.lastId) > 0))
            this.lastId = id;
    }
    fire(event, args, any = false) {
        this.listeners.fire(event, args, any);
    }
    pendingReady() {
        const ready = new Promise((resolve, reject) => {
            this.resolveReady = resolve;
            this.rejectReady = reject;
        });
        ready.catch(() => { });
        return ready;
    }
}
export class RoomView {
    constructor() {
        this.room = null;
        this.ids = new Set();
        this.listeners = new Listeners();
        this.waiting = [];
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    reset(view) {
        const given = view && typeof view === 'object' && typeof view.room === 'string' && Array.isArray(view.ids) ? view : null;
        const waiting = this.waiting ?? [];
        this.waiting = null;
        const had = this.room;
        this.room = given?.room ?? null;
        this.ids.clear();
        if (!given) {
            if (had !== null)
                this.listeners.fire('change', [{ ids: [] }], false);
            return;
        }
        for (const id of given.ids)
            this.ids.add(String(id));
        for (const [of, id, here] of waiting)
            if (of === given.room)
                here ? this.ids.add(id) : this.ids.delete(id);
        this.listeners.fire('change', [{ ids: [...this.ids] }], false);
    }
    pause() {
        this.waiting ?? (this.waiting = []);
    }
    heard(of, id, here) {
        if (this.waiting) {
            if (this.waiting.length < 1000)
                this.waiting.push([of, id, here]);
            return;
        }
        if (of !== this.room || this.ids.has(id) === here)
            return;
        here ? this.ids.add(id) : this.ids.delete(id);
        this.listeners.fire('change', [{ ids: [...this.ids], id, here }], false);
    }
}
export class Online {
    constructor(owner) {
        this.owner = owner;
        this.states = new Map();
        this.watching = new Set();
        this.listeners = new Listeners();
        this.counting = false;
        this.count = null;
    }
    watch(ids) {
        const fresh = ids.map(String).filter((id) => !this.watching.has(id));
        for (const id of fresh)
            this.watching.add(id);
        if (fresh.length > 0 && this.owner.connected)
            void this.send({ ids: fresh });
        return this;
    }
    unwatch(ids) {
        const gone = ids.map(String).filter((id) => this.watching.delete(id));
        for (const id of gone)
            this.states.delete(id);
        if (gone.length > 0 && this.owner.connected)
            void this.owner.request('unwatch', { ids: gone }).catch(() => { });
        return this;
    }
    has(id) {
        return this.states.get(String(id))?.online ?? false;
    }
    isAway(id) {
        return this.states.get(String(id))?.away ?? false;
    }
    lastSeen(id) {
        const state = this.states.get(String(id));
        return state && !state.online && state.at !== undefined ? state.at : null;
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        if (event === 'count' && !this.counting) {
            this.counting = true;
            if (this.owner.connected)
                void this.send({ count: true });
        }
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    async list(page = {}) {
        const reply = await this.owner.request('online', page);
        return { ids: (reply.ids ?? []).map(String), away: (reply.away ?? []).map(String), next: String(reply.next ?? '0') };
    }
    async again(via) {
        if (this.watching.size === 0 && !this.counting)
            return;
        await this.send({ ids: [...this.watching], ...(this.counting ? { count: true } : {}) }, via);
    }
    changed(o) {
        if (!o || !this.watching.has(String(o.id)))
            return;
        this.set(o);
    }
    counted(n) {
        this.count = n;
        this.listeners.fire('count', [n], false);
    }
    async send(payload, via) {
        let reply;
        try {
            reply = via ? await via.timeout(ANSWER_MS).emitWithAck('watch', { tab: this.owner.tab, ...payload }) : await this.owner.request('watch', payload);
        }
        catch (error) {
            this.listeners.fire('error', [{ code: error.code ?? 'server' }], false);
            return;
        }
        for (const state of reply?.online ?? [])
            this.set(state);
        if (typeof reply?.count === 'number')
            this.counted(reply.count);
    }
    set(given) {
        const id = String(given.id), online = !!given.online;
        const state = { online, ...(online && given.away ? { away: true } : {}), ...(given.at !== undefined ? { at: given.at } : {}) };
        const before = this.states.get(id);
        this.states.set(id, state);
        if (before?.online !== online || before?.away !== state.away || before?.at !== state.at)
            this.listeners.fire('change', [{ id, ...state }], false);
    }
}
const KEPT = /^\d{1,16}-\d{1,20}$/;
function holdKeyring(keyring, ask) {
    if (typeof keyring.lend === 'function')
        return keyring.lend(ask);
    if (ask && !keyring.hasResolver())
        keyring.setResolver(ask);
    return () => { };
}
function compareIds(a, b) {
    const [am, an] = a.split('-').map(Number);
    const [bm, bn] = b.split('-').map(Number);
    return am !== bm ? am - bm : an - bn;
}
export function patternMatches(pattern, room) {
    if (!pattern.includes('{'))
        return pattern === room;
    const re = new RegExp('^' + pattern.split(/(\{[^}]+\})/).map((part) => (part.startsWith('{') ? '[^:.]+?' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('') + '$');
    return re.test(room);
}
export function packBinary(value, depth = 0) {
    if (value instanceof ArrayBuffer)
        return { $b: toBase64(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value))
        return { $b: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (depth > 16 || value === null || typeof value !== 'object')
        return value;
    if (Array.isArray(value))
        return value.map((item) => packBinary(item, depth + 1));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, packBinary(item, depth + 1)]));
}
export function unpackBinary(value, depth = 0) {
    if (depth > 16 || value === null || typeof value !== 'object')
        return value;
    if (Array.isArray(value))
        return value.map((item) => unpackBinary(item, depth + 1));
    const entries = Object.entries(value);
    if (entries.length === 1 && entries[0][0] === '$b' && typeof entries[0][1] === 'string')
        return fromBase64(entries[0][1]);
    return Object.fromEntries(entries.map(([key, item]) => [key, unpackBinary(item, depth + 1)]));
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
        out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
    }
    return out;
}
function fromBase64(text) {
    const clean = text.replace(/=+$/, '');
    const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let bits = 0, value = 0, at = 0;
    for (const char of clean) {
        const index = B64.indexOf(char);
        if (index < 0)
            continue;
        value = (value << 6) | index;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[at++] = (value >> bits) & 255;
        }
    }
    return out.subarray(0, at);
}
function payloadOf(token) {
    try {
        const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(utf8Decode(fromBase64(part)));
    }
    catch {
        return null;
    }
}
function newTab() {
    const bytes = new Uint8Array(12);
    const crypto = globalThis.crypto;
    if (crypto?.getRandomValues)
        crypto.getRandomValues(bytes);
    else
        for (let i = 0; i < bytes.length; i++)
            bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
