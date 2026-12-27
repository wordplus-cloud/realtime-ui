import * as client from './index.js';
import { register } from './registry.js';
import { rooms } from './rooms.js';
export const GLOBAL = 'wordplusRealtimeClient';
let shared = null;
export function page(config) {
    if (shared) {
        if (config)
            shared.carry(config);
        return shared;
    }
    const settings = config ?? globalThis.wordplusRealtimeConfig;
    if (!settings?.site)
        return null;
    shared = rooms(settings);
    return shared;
}
register();
globalThis[GLOBAL] = { ...client, page };
