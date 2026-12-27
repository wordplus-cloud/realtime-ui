import { ViewerHold } from "../streams/hold.js";
export const CALL_HOLDS_MS = Object.freeze([150, 250, 400]);
export const CALL_HOLD_TIMING = Object.freeze({
    windowMs: 30000,
    freezes: 2,
    frozenMs: 1000,
    jitterMs: 30,
    settleMs: 5000,
    cleanMs: 60000,
    cleanMaxMs: 10 * 60000,
});
export const SOUND_SLACK_MS = 100;
export function soundHold(pictureMs) {
    return Math.max(0, pictureMs - SOUND_SLACK_MS);
}
export class CallHold extends ViewerHold {
    constructor() {
        super(CALL_HOLDS_MS, CALL_HOLD_TIMING);
    }
}
export function receiveHoldOff() {
    try {
        return window.localStorage.getItem('bm_p2p_hold') === 'off';
    }
    catch (e) {
        return false;
    }
}
