import { Listeners } from '../channel.js';
import { P2PCallSession } from '../calls/session.js';
import { SfuReporter } from '../calls/sfu-report.js';
import { randomId } from '../calls/types.js';
import { callUserOf } from '../calls/users.js';
import { CallDispatcher, SdkCallTransport } from './transport.js';
import { callName } from './call-name.js';
import { listDevices, LocalDevices } from './devices.js';
import { RealtimeError } from '../errors.js';
import { actsOf, openRoom, } from './group-call.js';
import { Invite, inviteState } from './invite.js';
import { loadRoomClient } from './media.js';
import { Stream } from './stream.js';
import { siteRequest } from '../site.js';
import { streamsEngine } from './streams-engine.js';
const ANSWER_MS = 8000;
const RENEW_BEFORE_S = 600;
const ROOM_WAIT_MS = 60000;
const ROOM_REPORT_MS = 15000;
const OUT_MARGIN_MS = 150;
const MAY_AT_ONCE = 100;
const nowS = () => Math.floor(Date.now() / 1000);
const refused = (code) => new RealtimeError(code);
const instances = new WeakMap();
export function calls(rt, options = {}) {
    let found = instances.get(rt);
    if (!found) {
        found = new Calls(rt, options);
        instances.set(rt, found);
    }
    return found;
}
export class Calls {
    constructor(rt, options = {}) {
        this.rt = rt;
        this.options = options;
        this.listeners = new Listeners();
        this.socketListeners = new Set();
        this.ringing = new Map();
        this.active = new Map();
        this.outAt = new Map();
        this.invites = new Map();
        this.groups = new Map();
        this.line = null;
        this.lineRenewal = null;
        this.ride = rt.rideFor((via) => this.holdLine(via));
        this.dispatcher = new CallDispatcher(this.ride.socket);
        this.ringOn = options.ring !== false;
        const given = options.line;
        if (given?.token && Number(given.exp) - nowS() >= 60)
            this.line = { user: null, token: given.token, exp: Number(given.exp) };
        this.ride.socket.on('line', (m) => this.onLine(m));
        const changed = () => {
            for (const listener of this.socketListeners)
                listener();
        };
        rt.on('connected', changed);
        rt.on('moved', changed);
        if (this.ringOn && this.ride.socket.connected)
            void this.holdLine();
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    incoming() {
        return [...this.ringing.values()];
    }
    devices() {
        return listDevices();
    }
    async start(template, options) {
        const name = callName(template, this.rt.user, options.to);
        const type = options.type ?? 'video';
        const id = randomId(20);
        const request = { call: name, id, role: 'caller', to: options.to, type };
        const grant = await this.authorize(request);
        const call = new Call(this, { id, name, type, role: 'caller', peer: { user: callUserOf(options.to) ?? options.to, info: null } }, request, grant);
        this.active.set(id, call);
        await call.begin();
        this.listeners.fire('call', [call], false);
        return call;
    }
    async startCall(token) {
        const made = openCallToken(token);
        if (!made)
            throw refused('bad_token');
        if (this.rt.user !== null && this.rt.user !== undefined && made.pair[0] !== callUserOf(this.rt.user))
            throw refused('forbidden');
        const request = { call: made.call, id: made.id, role: 'caller', to: made.to, type: made.type, member: made.member };
        const call = new Call(this, { id: made.id, name: made.call, type: made.type, role: 'caller', peer: { user: made.to, info: null } }, request, made);
        this.active.set(made.id, call);
        await call.begin();
        this.listeners.fire('call', [call], false);
        return call;
    }
    async tokenFrom(url, ask) {
        const headers = (this.options.calls ?? routeBeside(this.ride.options))?.headers;
        const query = Object.entries(ask).map(([name, value]) => name + '=' + encodeURIComponent(String(value))).join('&');
        let res;
        try {
            res = await fetch(url + (url.includes('?') ? '&' : '?') + query, { headers, credentials: 'same-origin' });
        }
        catch {
            throw refused('auth_failed');
        }
        if (res.status === 401 || res.status === 403)
            throw refused('forbidden');
        const token = res.ok ? (await res.json().catch(() => null))?.token : null;
        if (typeof token !== 'string' || !token)
            throw refused('auth_failed');
        return token;
    }
    async group(name, options = {}) {
        await this.afterOut(name);
        const grant = await this.authorize({ room: name, type: options.type ?? 'video' });
        return this.connectGroup(name, await this.placeInRoom(name, grant.token, grant.media_key, { mayRecord: !!grant.record, acts: grant.acts }));
    }
    async joinGroupCall(token) {
        const made = openToken(token);
        if (!made || typeof made.token !== 'string' || typeof made.room !== 'string')
            throw refused('bad_token');
        if (this.rt.user !== null && this.rt.user !== undefined && callUserOf(made.user) !== callUserOf(this.rt.user))
            throw refused('forbidden');
        return this.connectGroup(made.room, await this.placeInRoom(made.room, made.token, typeof made.media_key === 'string' ? made.media_key : undefined, {
            host: made.host,
            recorder: made.recorder,
            member: made.member,
            mayRecord: !!made.recorder,
            acts: made.acts,
        }));
    }
    async placeInRoom(name, token, mediaKey, may) {
        const place = await this.ask('room', { tab: this.ride.tab, token });
        if (!place?.ok)
            throw refusedJoin(place);
        const room = await this.openRoom({}, mediaKey, undefined, (act, user, options) => this.moderateVia(name, act, user, may.host, options), {
            record: (action, recording) => this.recordVia(name, action, recording, may.recorder),
            mayRecord: may.mayRecord,
            hand: (up, user) => this.handVia(name, up, user, may.host, may.member),
            acts: actsOf(place.acts, may.acts),
        });
        return { room, place };
    }
    connectGroup(name, { room, place }) {
        room.on('ended', (reason) => {
            if (reason === 'removed' || reason === 'closed')
                this.outAt.set(name, Date.now());
        });
        this.connectRoom(room, place, name);
        this.listeners.fire('group', [room], false);
        return room;
    }
    async stream(name, options = {}) {
        const first = (await this.authorize({ stream: name })).token;
        return this.intoStream(name, first, async () => (await this.authorize({ stream: name })).token, options);
    }
    async joinStream(source, options = {}) {
        const read = (token) => {
            const made = openToken(token);
            if (!made || typeof made.token !== 'string' || typeof made.name !== 'string')
                throw refused('bad_token');
            return made;
        };
        const made = read(typeof source === 'function' ? await source() : source);
        return this.intoStream(made.name, made.token, async () => {
            if (typeof source !== 'function')
                throw refused('expired');
            return read(await source()).token;
        }, options);
    }
    async intoStream(name, token, renew, options) {
        let first = token;
        const ride = this.ride.options;
        const { EasyStreamClient } = await streamsEngine(this.options.streams ?? this.options.rooms?.replace(/realtime-rooms\.min\.js(?=$|\?)/, 'realtime-streams.min.js'));
        const engine = new EasyStreamClient({
            cloud: ride.server,
            grant: async () => {
                if (first) {
                    const given = first;
                    first = null;
                    return given;
                }
                return renew();
            },
            media: () => loadRoomClient(this.options.rooms),
            worker: ride.worker ?? null,
            video: options.video,
        });
        await engine.start();
        const joined = engine.getState();
        if (joined.status === 'error') {
            engine.stop();
            throw refused(joined.error ?? 'server');
        }
        return new Stream(name, engine);
    }
    async people(name) {
        let answer;
        try {
            answer = await (this.options.authorize ?? ((r) => this.viaRoute(r)))({ people: name });
        }
        catch {
            return [];
        }
        return Array.isArray(answer?.people) ? answer.people.filter((p) => callUserOf(p?.id) !== null && typeof p?.name === 'string').map((p) => ({ ...p, id: callUserOf(p.id) })) : [];
    }
    async may(asks) {
        const out = [];
        for (let i = 0; i < asks.length; i += MAY_AT_ONCE) {
            const part = asks.slice(i, i + MAY_AT_ONCE).map((a) => ({ call: a.call, to: a.to }));
            let answer = null;
            try {
                answer = await (this.options.authorize ?? ((r) => this.viaRoute(r)))({ may: part });
            }
            catch {
                answer = null;
            }
            const may = Array.isArray(answer?.may) && answer.may.length === part.length ? answer.may : null;
            for (let j = 0; j < part.length; j++)
                out.push(may ? may[j] === true : null);
        }
        return out;
    }
    stopRinging() {
        this.ringOn = false;
        if (this.lineRenewal)
            clearTimeout(this.lineRenewal);
        this.lineRenewal = null;
        if (this.ride.socket.connected)
            this.ride.socket.emit('unline', { tab: this.ride.tab });
    }
    async answer(incoming) {
        if (incoming.group)
            return this.answerGroup(incoming, incoming.group);
        const { ring } = incoming.proofs;
        const request = { call: incoming.call, id: incoming.id, role: 'callee', from: incoming.from, type: incoming.type, ...(ring ? { ring } : {}) };
        const grant = await this.authorize(request);
        const call = new Call(this, { id: incoming.id, name: incoming.call, type: incoming.type, role: 'callee', peer: { user: incoming.from, info: incoming.info } }, request, grant);
        this.ringing.delete(incoming.id);
        this.active.set(incoming.id, call);
        await call.begin();
        this.listeners.fire('call', [call], false);
        return call;
    }
    async answerGroup(incoming, group) {
        const request = { call: incoming.call, id: incoming.id, role: 'callee', from: incoming.from, type: incoming.type, group, ...incoming.proofs };
        const grant = await this.authorize(request);
        this.ringing.delete(incoming.id);
        return this.joinGroup({ id: group, name: incoming.call, type: incoming.type, pair: grant.pair ?? incoming.proofs.pair, member: grant.member }, grant.token, grant.media_key);
    }
    async joinGroup(group, token, mediaKey, tracks) {
        const place = await this.ask('group', { tab: this.ride.tab, token });
        if (!place?.ok)
            throw refusedJoin(place);
        const link = {
            id: group.id,
            ref: refOf(group),
            add: (who) => this.addTo(group, who),
            invites: () => [...this.invites.values()].filter((invite) => invite.group === group.id),
        };
        const room = await this.openRoom({}, mediaKey, link);
        for (const [source, track] of tracks ?? [])
            await room.setTrack(source, track);
        this.groups.set(group.id, room);
        room.on('ended', () => {
            if (this.groups.get(group.id) !== room)
                return;
            this.groups.delete(group.id);
            for (const invite of link.invites())
                this.invites.delete(invite.id);
        });
        this.connectRoom(room, place, group.name);
        this.listeners.fire('group', [room], false);
        return room;
    }
    async invite(group, user) {
        const id = randomId(20);
        const grant = await this.authorize({ call: group.name, id, role: 'caller', to: user, type: group.type, group: group.id, pair: group.pair, member: group.member });
        return this.ringInto(group, id, user, grant);
    }
    addTo(group, who) {
        const made = typeof who === 'string' ? openCallToken(who) : null;
        if (!made)
            return this.invite(group, who);
        if (made.group !== group.id)
            return Promise.reject(refused('forbidden'));
        return this.ringInto(group, made.id, made.to, made);
    }
    async ringInto(group, id, user, grant) {
        const reply = await this.ask('invite', { tab: this.ride.tab, token: grant.token, ring: grant.ring });
        if (!reply?.ok)
            throw refused(reply?.error ?? 'server');
        let invite = this.invites.get(id);
        if (!invite) {
            invite = new Invite({ id, group: group.id, to: user, state: inviteState(reply.state) ?? 'ringing' });
            this.invites.set(id, invite);
            this.groups.get(group.id)?.invited(invite);
        }
        invite.own(async () => {
            const over = await this.ask('uninvite', { tab: this.ride.tab, token: grant.token });
            if (!over?.ok)
                throw refused(over?.error ?? 'server');
            const state = inviteState(over.state);
            if (state)
                invite.update(state);
        });
        return invite;
    }
    async decline(incoming, reason) {
        this.ringing.delete(incoming.id);
        const reply = await this.ask('decline', { tab: this.ride.tab, id: incoming.id, reason });
        if (!reply?.ok)
            throw refused(reply?.error ?? 'server');
    }
    transportFor(call) {
        return new SdkCallTransport({
            socket: this.ride.socket,
            tab: this.ride.tab,
            dispatcher: this.dispatcher,
            token: () => call.token,
            api: this.options.api,
            site: this.rt.site,
            onSocketChange: (listener) => {
                this.socketListeners.add(listener);
                return () => this.socketListeners.delete(listener);
            },
        });
    }
    async openRoom(options, mediaKey, group, moderate, recording) {
        const lib = await loadRoomClient(this.options.rooms);
        return openRoom(lib, options, this.ride.keyring, { key: mediaKey, worker: this.options.roomsWorker, rooms: this.options.rooms, group, moderate, ...recording });
    }
    async afterOut(name) {
        const out = this.outAt.get(name);
        if (out === undefined)
            return;
        this.outAt.delete(name);
        const wait = (Math.floor(out / 1000) + 1) * 1000 + OUT_MARGIN_MS - Date.now();
        if (wait > 0)
            await new Promise((resolve) => setTimeout(resolve, wait));
    }
    async moderateVia(name, act, user, host, options = {}) {
        const request = {
            moderate: name,
            act,
            user,
            ...(host ? { host } : {}),
            ...(options.minutes !== undefined ? { minutes: options.minutes } : {}),
            ...(options.devices ? { devices: options.devices } : {}),
            ...(options.rules ? { rules: options.rules } : {}),
        };
        const answer = await (this.options.authorize ?? ((r) => this.viaRoute(r)))(request);
        if (answer?.denied)
            throw refused(answer.denied);
        if (typeof answer?.done !== 'boolean')
            throw refused('server');
        return {
            done: answer.done,
            ...(typeof answer.id === 'string' ? { id: answer.id } : {}),
            ...(answer.rules && typeof answer.rules === 'object' ? { rules: answer.rules } : {}),
        };
    }
    async handVia(name, up, user, host, member) {
        const request = { hand: name, up, ...(user !== undefined ? { user } : {}), ...(host ? { host } : {}), ...(member ? { member } : {}) };
        const answer = await (this.options.authorize ?? ((r) => this.viaRoute(r)))(request);
        if (answer?.denied)
            throw refused(answer.denied);
        if (typeof answer?.done !== 'boolean')
            throw refused('server');
        return answer.done;
    }
    async recordVia(name, record, recording, recorder) {
        const request = { call: name, record, ...(recording === undefined ? {} : { recording }), ...(recorder ? { recorder } : {}) };
        const answer = await (this.options.authorize ?? ((r) => this.viaRoute(r)))(request);
        if (answer?.denied)
            throw refused(answer.denied);
        if (typeof answer?.recording?.id !== 'string')
            throw refused('server');
        return answer.recording;
    }
    connectRoom(room, place, name) {
        void room.connect({ server: place.server, token: place.token, iceServers: place.ice_servers, micHeld: place.mic_held === true }).catch((error) => {
            room.leave();
            this.listeners.fire('error', [{ code: 'room_failed', room: name, error }], false);
        });
    }
    get keyring() {
        return this.ride.keyring;
    }
    forget(call) {
        if (this.active.get(call.id) === call)
            this.active.delete(call.id);
    }
    async authorize(request) {
        let grant;
        try {
            grant = await (this.options.authorize ?? ((r) => this.viaRoute(r)))(request);
        }
        catch {
            throw refused('auth_failed');
        }
        if (grant?.denied)
            throw refused(grant.denied);
        if (typeof grant?.token !== 'string' || !grant.token)
            throw refused('auth_failed');
        return grant;
    }
    async viaRoute(request) {
        const route = this.options.calls ?? routeBeside(this.ride.options);
        if (!route)
            return { denied: 'no_auth' };
        const res = await siteRequest(this.ride.options, route, request);
        if (res.status === 403 || res.status === 401)
            return { denied: (await res.json().catch(() => null))?.denied ?? 'forbidden' };
        if (!res.ok)
            throw new Error('calls route ' + res.status);
        return (await res.json());
    }
    ask(event, payload, via) {
        return (via ?? this.ride.socket).timeout(ANSWER_MS).emitWithAck(event, payload).catch(() => ({ error: 'timeout' }));
    }
    async holdLine(via) {
        if (!this.ringOn)
            return;
        if (!this.line || this.line.exp - nowS() < 60) {
            try {
                const grant = await this.authorize({ line: true });
                this.line = { user: null, token: grant.token, exp: Number(grant.exp) || nowS() + 3600 };
            }
            catch (e) {
                this.line = null;
                if (e?.code !== 'no_user')
                    this.listeners.fire('error', [{ code: e?.code ?? 'auth_failed', what: 'line' }], false);
                return;
            }
        }
        const reply = await this.ask('line', { tab: this.ride.tab, token: this.line.token }, via);
        if (!reply?.ok) {
            if (reply?.error === 'expired')
                this.line = null;
            if (reply?.error !== 'timeout')
                this.listeners.fire('error', [{ code: reply?.error ?? 'server', what: 'line' }], false);
            return;
        }
        for (const ring of reply.ringing ?? [])
            this.ring(ring);
        this.scheduleLineRenewal();
    }
    scheduleLineRenewal() {
        if (this.lineRenewal)
            clearTimeout(this.lineRenewal);
        if (!this.line)
            return;
        const inS = Math.max(30, this.line.exp - RENEW_BEFORE_S - nowS());
        this.lineRenewal = setTimeout(() => {
            this.line = null;
            if (this.ride.socket.connected)
                void this.holdLine();
        }, inS * 1000);
    }
    onLine(m) {
        if (!m || typeof m.id !== 'string')
            return;
        if (m.op === 'incoming')
            this.ring(m);
        else if (m.op === 'ring_over') {
            const incoming = this.ringing.get(m.id);
            if (!incoming)
                return;
            this.ringing.delete(m.id);
            incoming.over(String(m.reason ?? 'ended'));
        }
        else if (m.op === 'invite')
            this.heardInvite(m);
    }
    heardInvite(m) {
        const state = inviteState(m.state);
        const to = callUserOf(m.to);
        if (!state || typeof m.group !== 'string' || to === null)
            return;
        const known = this.invites.get(m.id);
        if (known) {
            known.update(state);
            return;
        }
        const invite = new Invite({ id: m.id, group: m.group, from: callUserOf(m.from), to, state });
        this.invites.set(m.id, invite);
        this.groups.get(m.group)?.invited(invite);
    }
    ring(m) {
        if (typeof m?.id !== 'string' || this.ringing.has(m.id) || this.active.has(m.id))
            return;
        const keys = this.ride.keyring;
        const opened = () => keys.openJson(m.info) ?? null;
        const missing = keys.missing(m.info);
        const incoming = new Incoming(this, { ...m, info: missing.length === 0 ? opened() : null });
        this.ringing.set(m.id, incoming);
        if (missing.length === 0) {
            this.listeners.fire('incoming', [incoming], false);
            return;
        }
        void keys.ensure(missing).then(() => {
            if (this.ringing.get(m.id) !== incoming || incoming.state !== 'ringing')
                return;
            incoming.opened(opened());
            this.listeners.fire('incoming', [incoming], false);
        });
    }
}
function refusedJoin(place) {
    const error = refused(typeof place?.error === 'string' && place.error !== '' ? place.error : 'server');
    if (typeof place?.until === 'number')
        Object.assign(error, { until: place.until });
    return error;
}
function openToken(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token))
        return null;
    try {
        const bytes = Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
        const made = JSON.parse(new TextDecoder().decode(bytes));
        return made && typeof made === 'object' ? made : null;
    }
    catch {
        return null;
    }
}
function refOf(group) {
    const text = String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ id: group.id, name: group.name, type: group.type, pair: group.pair, member: group.member })));
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function openCallToken(token) {
    const made = openToken(token);
    if (typeof made?.token !== 'string' || typeof made.call !== 'string' || typeof made.id !== 'string' || typeof made.member !== 'string')
        return null;
    const to = callUserOf(made.to);
    const pair = Array.isArray(made.pair) && made.pair.length === 2 ? made.pair.map(callUserOf) : [];
    if (to === null || pair.length !== 2 || pair.includes(null))
        return null;
    return { ...made, token: made.token, call: made.call, id: made.id, member: made.member, to, type: made.type === 'audio' ? 'audio' : 'video', pair: pair };
}
function routeBeside(options) {
    const auth = options.auth;
    if (!auth?.endpoint || !/\/auth\/?$/.test(auth.endpoint))
        return null;
    return { endpoint: auth.endpoint.replace(/\/auth\/?$/, '/calls'), headers: auth.headers, nonce: auth.nonce };
}
export class Incoming {
    constructor(owner, m) {
        this.owner = owner;
        this.state = 'ringing';
        this.reason = null;
        this.listeners = new Listeners();
        this.id = m.id;
        this.call = String(m.call ?? '');
        this.from = callUserOf(m.from) ?? 0;
        this.info = null;
        this.type = m.type === 'audio' ? 'audio' : 'video';
        this.group = typeof m.group === 'string' && m.group !== '' ? m.group : null;
        const two = Array.isArray(m.pair) && m.pair.length === 2 ? m.pair.map(callUserOf) : [];
        const pair = two.length === 2 && two.every((u) => u !== null) ? two : undefined;
        this.proofs = { pair, ring: typeof m.ring === 'string' ? m.ring : undefined };
        this.opened(m.info ?? null);
    }
    opened(info) {
        if (info && typeof info === 'object' && typeof info._ring === 'string') {
            const { _ring, ...rest } = info;
            this.proofs.ring = _ring;
            this.info = Object.keys(rest).length > 0 ? rest : null;
            return;
        }
        this.info = info;
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    accept() {
        if (this.state !== 'ringing')
            return Promise.reject(refused(this.reason ?? 'not_ringing'));
        this.state = 'answered';
        this.listeners.fire('over', ['answered'], false);
        return this.owner.answer(this);
    }
    decline(reason = 'declined') {
        if (this.state !== 'ringing')
            return Promise.resolve();
        this.state = 'declined';
        this.listeners.fire('over', [reason], false);
        return this.owner.decline(this, reason);
    }
    over(reason) {
        if (this.state !== 'ringing')
            return;
        this.state = 'over';
        this.reason = reason;
        this.listeners.fire('over', [reason], false);
    }
}
const NOTHING = { camera: false, microphone: false, screen_share: false, screen_share_audio: false };
export class Call {
    constructor(owner, who, request, grant) {
        this.owner = owner;
        this.request = request;
        this.path = null;
        this.endReason = null;
        this.remote = { camera: null, microphone: null, screen: null, screenAudio: null, media: { ...NOTHING }, quality: 'unknown' };
        this.listeners = new Listeners();
        this.local = new Map();
        this.opened = new LocalDevices((source, track) => this.setTrack(source, track), () => null);
        this.room = null;
        this.toGroupOnce = null;
        this.reporter = null;
        this.reportTimer = null;
        this.roomWait = null;
        this.renewal = null;
        this.connectedOnce = false;
        this.handedOver = false;
        this.id = who.id;
        this.name = who.name;
        this.type = who.type;
        this.role = who.role;
        this.peer = who.peer;
        this.state = who.role === 'caller' ? 'ringing' : 'connecting';
        this.token = grant.token;
        this.mediaKey = grant.media_key;
        this.proofs = { pair: grant.pair, member: grant.member };
        this.transport = owner.transportFor(this);
        this.session = new P2PCallSession({ transport: this.transport, callId: this.id, type: this.type, signalKey: grant.key ?? '' });
        this.scheduleRenewal(Number(grant.exp) || nowS() + 3600);
        this.session.on('peerJoined', () => {
            if (this.state === 'ringing')
                this.setState('connecting');
        });
        this.session.on('connection', (state) => {
            if (state === 'connected') {
                this.connectedOnce = true;
                this.setState('connected');
            }
            else if (state === 'reconnecting')
                this.setState('reconnecting');
            else if (state === 'connecting' && this.state !== 'ringing')
                this.setState(this.connectedOnce ? 'reconnecting' : 'connecting');
        });
        this.session.on('participant', (view) => this.fromView(view));
        this.session.on('stats', (stats) => this.fromStats(stats));
        this.session.on('fallback', (sfu) => void this.toRoom(sfu));
        this.session.on('ended', (reason) => (reason === 'group' ? void this.toGroup() : this.finish(reason)));
        this.session.on('playbackBlocked', () => this.listeners.fire('autoplay_blocked', [], false));
        this.session.on('reacquire', (source) => this.listeners.fire('reacquire', [source], false));
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    add(who) {
        if (this.state !== 'connected' && this.state !== 'reconnecting')
            return Promise.reject(refused('not_connected'));
        return this.owner.addTo(this.group(), who);
    }
    get ref() {
        return refOf(this.group());
    }
    group() {
        return { id: this.id, name: this.name, type: this.type, ...this.proofs };
    }
    setCamera(on, options) {
        return this.opened.setCamera(on, options);
    }
    setMicrophone(on, options) {
        return this.opened.setMicrophone(on, options);
    }
    setScreenShare(on) {
        return this.opened.setScreenShare(on);
    }
    devices() {
        return listDevices();
    }
    get camera() {
        return this.local.get('camera') ?? null;
    }
    get microphone() {
        return this.local.get('microphone') ?? null;
    }
    get screen() {
        return this.local.get('screen_share') ?? null;
    }
    async startAudio() {
        await this.session.resumePlayback();
        await this.room?.startAudio();
    }
    setTrack(source, track) {
        this.opened.replaced(source, track);
        if (track)
            this.local.set(source, track);
        else
            this.local.delete(source);
        this.session.setLocalTrack(source, track);
        void this.room?.setTrack(source, track);
    }
    end() {
        if (this.state === 'ended')
            return;
        const reason = this.state === 'ringing' ? 'cancelled' : 'hangup';
        if (this.room)
            this.session.leaveAfterHandoff(reason);
        else
            this.session.end(reason);
        this.finish(reason);
    }
    async begin() {
        const started = await this.session.start();
        if (!started)
            this.finish('not_started');
    }
    setState(state) {
        if (this.state === state || this.state === 'ended')
            return;
        this.state = state;
        this.listeners.fire('state', [state], false);
    }
    setPath(path) {
        if (this.path === path)
            return;
        this.path = path;
        this.listeners.fire('path', [path], false);
    }
    fromView(view) {
        if (this.room)
            return;
        this.remote = {
            camera: view.video,
            microphone: view.audio,
            screen: view.screen,
            screenAudio: view.screenAudio,
            media: { ...view.mediaState },
            quality: view.quality,
        };
        this.listeners.fire('remote', [this.remote], false);
    }
    fromStats(stats) {
        if (this.room || !stats.candidatePair)
            return;
        const pair = stats.candidatePair;
        this.setPath(pair.local === 'relay' || pair.remote === 'relay' ? 'relay' : 'direct');
    }
    async toRoom(sfu) {
        if (this.room || this.state === 'ended')
            return;
        this.setPath('room');
        this.setState('connecting');
        try {
            const room = await this.owner.openRoom({ adaptiveStream: false }, this.mediaKey);
            if (this.state === 'ended') {
                room.leave();
                return;
            }
            this.room = room;
            room.on('waiting', (wait) => this.listeners.fire('waiting', [wait], false));
            room.on('state', (state) => {
                if (state === 'connected')
                    this.setState('connected');
                else if (state === 'reconnecting' || state === 'waiting')
                    this.setState(state === 'waiting' ? 'connecting' : 'reconnecting');
            });
            room.on('person', (person) => {
                if (person.user !== this.peer.user)
                    return;
                this.clearRoomWait();
                this.fromPerson(person);
            });
            room.on('person_away', (person) => {
                if (person.user === this.peer.user)
                    this.waitInRoom();
            });
            room.on('person_left', (person) => {
                if (person.user === this.peer.user)
                    this.waitInRoom();
            });
            room.on('ended', () => {
                if (this.state === 'ended')
                    return;
                this.session.leaveAfterHandoff('room_lost');
                this.finish('room_lost');
            });
            for (const [source, track] of this.local)
                await room.setTrack(source, track);
            if (!sfu.server)
                throw refused('no_server');
            await room.connect({ server: sfu.server, token: sfu.token });
            this.reporter = new SfuReporter(this.transport, this.id);
            this.reportTimer = setInterval(() => void this.reporter?.report(room.livekit, 0, 0), ROOM_REPORT_MS);
            if (!room.people().some((p) => p.user === this.peer.user))
                this.waitInRoom();
        }
        catch {
            this.end();
        }
    }
    toGroup() {
        this.toGroupOnce ?? (this.toGroupOnce = (async () => {
            if (this.state === 'ended')
                return;
            try {
                const room = await this.owner.joinGroup(this.group(), this.token, this.mediaKey, this.local);
                if (this.state === 'ended') {
                    room.leave();
                    return;
                }
                this.setPath('room');
                room.takeDevices(this.opened);
                this.handedOver = true;
                this.listeners.fire('group', [room], false);
                this.finish('group');
            }
            catch (error) {
                this.finish(error?.code === 'encryption_unsupported' ? 'encryption_unsupported' : 'group_failed');
            }
        })());
        return this.toGroupOnce;
    }
    fromPerson(person) {
        this.remote = {
            camera: person.camera,
            microphone: person.microphone,
            screen: person.screen,
            screenAudio: person.screenAudio,
            media: { camera: !!person.camera, microphone: !!person.microphone, screen_share: !!person.screen, screen_share_audio: !!person.screenAudio },
            quality: 'good',
        };
        this.listeners.fire('remote', [this.remote], false);
    }
    waitInRoom() {
        if (this.roomWait || this.state === 'ended')
            return;
        this.roomWait = setTimeout(() => {
            this.roomWait = null;
            if (this.state === 'ended')
                return;
            this.session.leaveAfterHandoff('peer_lost');
            this.finish('peer_lost');
        }, ROOM_WAIT_MS);
    }
    clearRoomWait() {
        if (this.roomWait)
            clearTimeout(this.roomWait);
        this.roomWait = null;
    }
    scheduleRenewal(exp) {
        if (this.renewal)
            clearTimeout(this.renewal);
        this.renewal = setTimeout(async () => {
            this.renewal = null;
            if (this.state === 'ended')
                return;
            try {
                const grant = await this.owner.authorize(this.request);
                this.token = grant.token;
                this.mediaKey = grant.media_key ?? this.mediaKey;
                if (grant.member)
                    this.proofs = { pair: grant.pair, member: grant.member };
                this.scheduleRenewal(Number(grant.exp) || nowS() + 3600);
            }
            catch {
                this.scheduleRenewal(nowS() + RENEW_BEFORE_S + 60);
            }
        }, Math.max(30, exp - RENEW_BEFORE_S - nowS()) * 1000);
    }
    finish(reason) {
        if (this.state === 'ended')
            return;
        this.endReason = reason;
        this.state = 'ended';
        this.clearRoomWait();
        if (this.renewal)
            clearTimeout(this.renewal);
        if (this.reportTimer)
            clearInterval(this.reportTimer);
        this.reporter?.close();
        this.room?.leave();
        if (!this.handedOver)
            this.opened.stop();
        this.owner.forget(this);
        this.listeners.fire('state', ['ended'], false);
        this.listeners.fire('ended', [reason], false);
    }
}
