import { Connector } from './connector.js';
import { idbNodeStore } from './idb-store.js';
import { serve } from './remote.js';
const scope = globalThis;
const store = idbNodeStore();
const connector = new Connector({ store: () => store });
scope.onconnect = (event) => {
    for (const port of event.ports)
        serve(port, connector, scope.navigator?.locks ?? null);
};
