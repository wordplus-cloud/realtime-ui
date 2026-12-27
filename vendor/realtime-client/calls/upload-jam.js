export const JAM_RTT_MS = 3000;
export const JAM_UNANSWERED_MS = 6000;
export const JAM_FOR_MS = 6000;
export const JAM_CLEAR_RTT_MS = 1000;
export const JAM_CLEAR_MS = 10000;
export function jamReading(pair, at) {
    const num = (v) => typeof v === 'number' && isFinite(v) ? v : undefined;
    const rtt = num(pair?.currentRoundTripTime);
    return {
        at,
        rttMs: rtt === undefined ? undefined : Math.round(rtt * 1000),
        requests: num(pair?.requestsSent) ?? num(pair?.consentRequestsSent),
        responses: num(pair?.responsesReceived),
        bytesReceived: num(pair?.bytesReceived),
    };
}
export class UploadJam {
    constructor() {
        this.on = false;
        this.since = null;
        this.clearSince = null;
        this.last = null;
        this.answeredAt = 0;
        this.requestsThen = 0;
    }
    get jammed() {
        return this.on;
    }
    review(r) {
        const last = this.last;
        const fresh = !last
            || (r.requests ?? 0) < (last.requests ?? 0)
            || (r.responses ?? 0) < (last.responses ?? 0)
            || (r.bytesReceived ?? 0) < (last.bytesReceived ?? 0);
        this.last = r;
        if (fresh) {
            this.answeredAt = r.at;
            this.requestsThen = r.requests ?? 0;
            return false;
        }
        if ((r.responses ?? 0) > (last.responses ?? 0)) {
            this.answeredAt = r.at;
            this.requestsThen = r.requests ?? 0;
        }
        const unanswered = (r.requests ?? 0) > this.requestsThen && r.at - this.answeredAt >= JAM_UNANSWERED_MS;
        const arrives = (r.bytesReceived ?? 0) > (last.bytesReceived ?? 0);
        const slow = (r.rttMs ?? 0) >= JAM_RTT_MS;
        if (!this.on) {
            if (!(arrives && (slow || unanswered))) {
                this.since = null;
                return false;
            }
            if (this.since === null)
                this.since = r.at;
            if (r.at - this.since < JAM_FOR_MS)
                return false;
            this.on = true;
            this.since = null;
            this.clearSince = null;
            return true;
        }
        const clear = !unanswered && (r.rttMs === undefined || r.rttMs < JAM_CLEAR_RTT_MS);
        if (!clear) {
            this.clearSince = null;
            return false;
        }
        if (this.clearSince === null)
            this.clearSince = r.at;
        if (r.at - this.clearSince < JAM_CLEAR_MS)
            return false;
        this.on = false;
        this.clearSince = null;
        return true;
    }
}
