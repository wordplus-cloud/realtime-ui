import { randomId } from "./types.js";
const ACK_TIMEOUT = 8000;
const SIGNAL_OFFLINE_WAIT = 45000;
const JOIN_OFFLINE_WAIT = 20000;
const SIGNAL_PIPELINE_MS = 250;
const SOCKET_STALL = 5000;
const ROUND_TRIPS_KEPT = 5;
export function leaveUnjoined(transport, callId, reason) {
    try {
        transport.send({ op: 'leave', call_id: callId, session: randomId(16), reason });
    }
    catch (e) { }
}
function signalLag() {
    try {
        const ms = Number(window.localStorage.getItem('bm_p2p_lag'));
        return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 20000) : 0;
    }
    catch (e) {
        return 0;
    }
}
function stalledUntil(now) {
    try {
        const until = Number(window.localStorage.getItem('bm_p2p_stall'));
        return Number.isFinite(until) && until > now ? Math.min(until, now + 120000) : 0;
    }
    catch (e) {
        return 0;
    }
}
export class P2PSignaling {
    constructor(transport, callId, onMessage) {
        this.transport = transport;
        this.callId = callId;
        this.onMessage = onMessage;
        this.session = randomId(16);
        this.queue = Promise.resolve();
        this.closed = false;
        this.lag = signalLag();
        this.inflight = new Map();
        this.inflightSeq = 0;
        this.lastAnswerAt = 0;
        this.stalledSince = 0;
        this.roundTrips = [];
        this.testStallUntil = 0;
        this.ordered = false;
        this.stopListening = transport.listen(callId, this.session, (message) => {
            if (this.closed)
                return;
            if (this.lag > 0) {
                window.setTimeout(() => {
                    if (!this.closed)
                        this.onMessage(message);
                }, this.lag);
                return;
            }
            this.onMessage(message);
        });
    }
    get connected() {
        return this.transport.connected;
    }
    get isClosed() {
        return this.closed;
    }
    stalledFor(now = Date.now()) {
        if (this.closed || !this.connected)
            return 0;
        if (this.stalledSince === 0 && this.inflight.size > 0) {
            let oldest = Infinity;
            for (const at of this.inflight.values()) {
                if (at < oldest)
                    oldest = at;
            }
            const since = Math.max(oldest, this.lastAnswerAt);
            if (now - since >= SOCKET_STALL)
                this.stalledSince = since;
        }
        return this.stalledSince > 0 ? now - this.stalledSince : 0;
    }
    roundTrip() {
        return this.roundTrips.length > 0 ? Math.max(...this.roundTrips) : 0;
    }
    stallForTest(ms) {
        this.testStallUntil = Date.now() + Math.min(Math.max(0, ms), 120000);
    }
    sendNow(payload, onAnswer) {
        const id = ++this.inflightSeq;
        const sentAt = Date.now();
        const message = { ...payload, call_id: this.callId, session: this.session };
        this.inflight.set(id, sentAt);
        const answered = (response) => {
            const now = Date.now();
            this.inflight.delete(id);
            this.lastAnswerAt = now;
            this.stalledSince = 0;
            this.roundTrips.push(now - sentAt + this.lag);
            if (this.roundTrips.length > ROUND_TRIPS_KEPT)
                this.roundTrips.shift();
            onAnswer(response);
        };
        const until = Math.max(stalledUntil(sentAt), this.testStallUntil > sentAt ? this.testStallUntil : 0);
        if (until > 0) {
            window.setTimeout(() => {
                if (!this.closed)
                    this.transport.send(message, answered);
            }, until - sentAt);
        }
        else {
            this.transport.send(message, answered);
        }
        return () => {
            this.inflight.delete(id);
            if (this.stalledSince === 0) {
                const since = Math.max(sentAt, this.lastAnswerAt);
                if (Date.now() - since >= SOCKET_STALL)
                    this.stalledSince = since;
            }
        };
    }
    request(payload, attempts = 3, offlineWait = 0, onSent, outlives = false) {
        return new Promise((resolve, reject) => {
            let waited = 0;
            let told = false;
            const attempt = (n) => {
                if (this.closed && !outlives) {
                    reject(new Error('closed'));
                    return;
                }
                if (!this.connected) {
                    if (waited < offlineWait) {
                        waited += 1000;
                        window.setTimeout(() => attempt(n), 1000);
                    }
                    else if (n < attempts) {
                        window.setTimeout(() => attempt(n + 1), 1000);
                    }
                    else {
                        reject(new Error('socket_disconnected'));
                    }
                    return;
                }
                let settled = false;
                let giveUp = () => { };
                const timer = window.setTimeout(() => {
                    if (settled)
                        return;
                    settled = true;
                    giveUp();
                    if (n < attempts) {
                        attempt(n + 1);
                    }
                    else {
                        reject(new Error('ack_timeout'));
                    }
                }, ACK_TIMEOUT);
                giveUp = this.sendNow(payload, (response) => {
                    if (settled)
                        return;
                    settled = true;
                    window.clearTimeout(timer);
                    if (this.lag > 0) {
                        window.setTimeout(() => resolve(response), this.lag);
                    }
                    else {
                        resolve(response);
                    }
                });
                if (!told && onSent) {
                    told = true;
                    onSent();
                }
            };
            attempt(1);
        });
    }
    join(params) {
        return this.request({ op: 'join', ...params }, 3, params.resume ? 0 : JOIN_OFFLINE_WAIT).then((ack) => {
            if (ack && ack.ordered === true)
                this.ordered = true;
            return ack;
        });
    }
    signal(generation, body) {
        const nonce = randomId(16);
        if (!this.ordered) {
            const task = () => this.request({ op: 'signal', generation, nonce, body }, 5, SIGNAL_OFFLINE_WAIT);
            const next = this.queue.then(task, task);
            this.queue = next.catch(() => undefined);
            return next;
        }
        let release = () => { };
        const onWire = new Promise((resolve) => { release = resolve; });
        const task = () => {
            const sent = this.request({ op: 'signal', generation, nonce, body }, 5, SIGNAL_OFFLINE_WAIT, () => window.setTimeout(release, SIGNAL_PIPELINE_MS));
            sent.then(release, release);
            return sent;
        };
        const next = this.queue.then(task, task);
        this.queue = onWire;
        return next;
    }
    signalNow(generation, body) {
        return this.request({ op: 'signal', generation, nonce: randomId(16), body }, 1);
    }
    sync(lastId) {
        return this.request({ op: 'sync', last_id: lastId });
    }
    iceServers() {
        return this.request({ op: 'ice_servers' }, 1);
    }
    alive() {
        return this.request({ op: 'alive' }, 1);
    }
    pulse(pulse, quality) {
        return this.request(quality ? { op: 'pulse', pulse, quality } : { op: 'pulse', pulse }, 1);
    }
    report(report) {
        return this.request({ op: 'report', report }, 1);
    }
    trace(lines) {
        return this.request({ op: 'trace', lines }, 3);
    }
    failed(reason) {
        return this.request({ op: 'failed', reason }, 3, SIGNAL_OFFLINE_WAIT);
    }
    leave(reason) {
        return this.request({ op: 'leave', reason }, 3, SIGNAL_OFFLINE_WAIT, undefined, true);
    }
    close() {
        this.closed = true;
        this.stopListening();
    }
}
