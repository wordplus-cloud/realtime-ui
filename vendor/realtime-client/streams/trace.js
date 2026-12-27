import { TRACE_BATCH_MAX, TRACE_EVERY_MS, TRACE_LINE_MAX, TRACE_SESSION_MAX } from "./protocol.js";
const TRACE_FLUSH_MS = 2000;
export class StreamTrace {
    constructor(send, now = Date.now) {
        this.send = send;
        this.now = now;
        this.lines = [];
        this.written = 0;
        this.dropped = 0;
        this.lastSent = -Infinity;
        this.timer = null;
        this.start = now();
    }
    add(line) {
        if (this.written + this.lines.length >= TRACE_SESSION_MAX) {
            this.dropped++;
        }
        else {
            this.lines.push(this.stamped(line.replace(/[\r\n]+/g, ' ')).slice(0, TRACE_LINE_MAX));
        }
        this.schedule();
    }
    flush() {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        const batch = this.lines.splice(0, TRACE_BATCH_MAX);
        if (this.dropped > 0 && batch.length < TRACE_BATCH_MAX) {
            batch.push(this.stamped('trace: ' + this.dropped + ' more lines not written'));
            this.dropped = 0;
        }
        if (batch.length === 0)
            return;
        this.written += batch.length;
        this.lastSent = this.now();
        try {
            this.send(batch);
        }
        catch { }
        if (this.lines.length > 0 || this.dropped > 0)
            this.schedule();
    }
    stop() {
        this.flush();
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        this.lines = [];
    }
    stamped(line) {
        return '+' + ((this.now() - this.start) / 1000).toFixed(3) + ' ' + line;
    }
    schedule() {
        if (this.timer)
            return;
        const wait = Math.max(TRACE_FLUSH_MS, this.lastSent + TRACE_EVERY_MS - this.now());
        this.timer = setTimeout(() => {
            this.timer = null;
            this.flush();
        }, wait);
    }
}
