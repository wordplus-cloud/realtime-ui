import { Connector } from './connector.js';
import { localNodeStore } from './node-cache.js';
export const EMBEDDED_STORE_KEY = 'wordplus-realtime-nodes-embedded';
let connector = null;
export function embeddedConnector(scope = globalThis, options = {}) {
    connector ?? (connector = new Connector({ ...options, doc: scope.document ?? null, store: () => localNodeStore(EMBEDDED_STORE_KEY) }));
    return connector;
}
export function forgetEmbeddedConnector() {
    connector?.close();
    connector = null;
}
