import * as streams from './streams/index.js';
export const GLOBAL = 'wordplusRealtimeStreamEngine';
globalThis[GLOBAL] = streams;
