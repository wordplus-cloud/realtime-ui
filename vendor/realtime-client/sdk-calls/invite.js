import { Listeners } from '../channel.js';
import { RealtimeError } from '../errors.js';
const STATES = ['ringing', 'answered', 'rejected', 'busy', 'no_answer', 'cancelled'];
export const inviteState = (value) => (STATES.includes(value) ? value : null);
export class Invite {
    constructor(m) {
        this.listeners = new Listeners();
        this.canceller = null;
        this.id = m.id;
        this.group = m.group;
        this.from = m.from ?? null;
        this.to = m.to;
        this.state = m.state ?? 'ringing';
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    cancel() {
        if (this.state !== 'ringing')
            return Promise.resolve();
        if (!this.canceller)
            return Promise.reject(new RealtimeError('forbidden'));
        return this.canceller();
    }
    own(canceller) {
        this.canceller = canceller;
    }
    update(state) {
        if (this.state === state || this.state !== 'ringing')
            return;
        this.state = state;
        this.listeners.fire('state', [state], false);
    }
}
