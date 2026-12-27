import { calls as callsOf } from './calls.js';
export { calls, Calls, Call, Incoming } from './calls.js';
export { GroupCall, CALL_ACTS, BASE_ACTS, ASK_ANSWERS, actsOf, } from './group-call.js';
export { callUserOf } from '../calls/users.js';
export { listDevices } from './devices.js';
export { Invite } from './invite.js';
export { Stream } from './stream.js';
export { loadRoomClient, loadLiveKit } from './media.js';
export { supportsP2P } from '../calls/index.js';
let shared = null;
export function page(config) {
    if (shared)
        return shared;
    const settings = config ?? globalThis.wordplusRealtimeConfig;
    const client = globalThis.wordplusRealtimeClient;
    if (!settings?.site)
        return null;
    const rt = typeof client?.page === 'function' ? client.page(settings) : typeof client?.rooms === 'function' ? client.rooms(settings) : null;
    if (!rt)
        return null;
    shared = { rt, calls: callsOf(rt, settings) };
    return shared;
}
