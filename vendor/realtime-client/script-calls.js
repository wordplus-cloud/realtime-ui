import * as calls from './sdk-calls/index.js';
import { VERSION } from './version.js';
export const GLOBAL = 'wordplusRealtimeCalls';
globalThis[GLOBAL] = { ...calls, VERSION };
