import { browserLabel, platformLabel } from "./platform.js";
import { randomId } from "./types.js";
import { selectedPair } from "./pair.js";
const REPORT_INTERVAL = 15000;
function pairFrom(report) {
    if (!report)
        return null;
    const byId = new Map();
    report.forEach((entry) => {
        if (entry && entry.id)
            byId.set(entry.id, entry);
    });
    const entry = selectedPair(report);
    if (!entry)
        return null;
    const local = byId.get(entry.localCandidateId);
    const remote = byId.get(entry.remoteCandidateId);
    return {
        local: local ? String(local.candidateType ?? '') : '',
        remote: remote ? String(remote.candidateType ?? '') : '',
        protocol: local ? String(local.relayProtocol ?? local.protocol ?? '') : ''
    };
}
export class SfuReporter {
    constructor(transport, callId) {
        this.transport = transport;
        this.callId = callId;
        this.session = randomId(16);
        this.sent = '';
        this.sentAt = 0;
        this.closed = false;
    }
    close() {
        this.closed = true;
    }
    async report(room, bytesSent, bytesReceived, final = false, carried = { sent: 0, recv: 0 }) {
        if (this.closed && !final)
            return;
        if (!room || !this.callId)
            return;
        if (!this.transport.connected)
            return;
        const manager = room.engine?.pcManager;
        if (!manager)
            return;
        let pair = null;
        try {
            pair = pairFrom(await manager.publisher?.getStats());
            if (!pair)
                pair = pairFrom(await manager.subscriber?.getStats());
        }
        catch (e) {
            return;
        }
        if (!pair)
            return;
        const report = {
            browser: browserLabel(),
            platform: platformLabel(),
            client: 'web',
            leg: 'sfu',
            path: (pair.local === 'relay' || pair.remote === 'relay') ? 'relay' : 'direct',
            candidate: pair,
            restarts: 0,
            bytes: { sent: Math.round(bytesSent + carried.sent), recv: Math.round(bytesReceived + carried.recv) }
        };
        const signature = JSON.stringify({ ...report, bytes: null });
        const now = Date.now();
        if (!final && signature === this.sent && now - this.sentAt < REPORT_INTERVAL)
            return;
        this.sent = signature;
        this.sentAt = now;
        try {
            this.transport.send({
                op: 'report',
                call_id: this.callId,
                session: this.session,
                report
            });
        }
        catch (e) { }
    }
}
