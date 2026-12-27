import { selectedPair } from "./pair.js";
import { UPLOAD_WIDE_BPS } from "./room-publish.js";
import { canMarkUpload, heldAgain, withUploadMost } from "./upload-most.js";
export const ROOM_UPLOAD_MOST_KBPS = 12000;
const UPLOAD_WIDE_LOOKS = 2;
const UPLOAD_LOOK_MS = 1000;
const UPLOAD_LOOK_LATER_MS = 5000;
const uploadLooks = new WeakMap();
function connected(room, publisher, pc) {
    const ice = pc.iceConnectionState;
    return (room.state === undefined || room.state === 'connected') && !publisher.restartingIce
        && (pc.connectionState === undefined || pc.connectionState === 'connected')
        && (ice === undefined || ice === 'connected' || ice === 'completed');
}
async function raiseRoomUpload(publisher, current, pairId) {
    const unlock = await publisher.offerLock?.lock();
    if (!unlock)
        return;
    const pc = publisher.pc;
    try {
        const own = pc?.currentLocalDescription, held = pc?.currentRemoteDescription;
        if (!current() || !pc || pc.signalingState !== 'stable' || own?.type !== 'offer' || held?.type !== 'answer')
            return;
        const answer = heldAgain(held.sdp);
        const marked = withUploadMost(answer, ROOM_UPLOAD_MOST_KBPS);
        if (marked === answer)
            return;
        const wide = await pc.getStats().then((report) => {
            const pair = selectedPair(report);
            return pair?.id === pairId && Number.isFinite(pair?.availableOutgoingBitrate) && pair.availableOutgoingBitrate >= UPLOAD_WIDE_BPS;
        }, () => false);
        if (!wide || !current() || pc.signalingState !== 'stable')
            return;
        await pc.createOffer();
        if (!current() || pc.signalingState !== 'stable')
            return;
        await pc.setLocalDescription({ type: 'offer', sdp: own.sdp });
        await pc.setRemoteDescription({ type: 'answer', sdp: marked });
    }
    catch (e) {
        if (pc?.signalingState === 'have-local-offer')
            await pc.setLocalDescription({ type: 'rollback' });
        throw e;
    }
    finally {
        unlock();
    }
}
export function tryRoomUpload(room, screen) {
    if (!room)
        return;
    const r = room;
    clearTimeout(uploadLooks.get(r));
    uploadLooks.delete(r);
    if (!screen.simulcast)
        return;
    let looks = 0, wide = 0, shared = !!r.localParticipant?.getTrackPublication?.('screen_share');
    const refused = new WeakSet();
    let measured;
    let route;
    const later = () => {
        const timer = setTimeout(() => { void look(timer); }, looks++ < 10 ? UPLOAD_LOOK_MS : UPLOAD_LOOK_LATER_MS);
        uploadLooks.set(r, timer);
    };
    const look = async (timer) => {
        if (r.state === 'disconnected' || uploadLooks.get(r) !== timer)
            return;
        if (r.state !== undefined && r.state !== 'connected') {
            wide = 0;
            later();
            return;
        }
        const goes = !!r.localParticipant?.getTrackPublication?.('screen_share');
        if (shared && !goes)
            return;
        shared || (shared = goes);
        try {
            const publisher = r.engine?.pcManager?.publisher, pc = publisher?.pc;
            if (pc !== measured) {
                measured = pc;
                wide = 0;
            }
            if (shared && pc && !refused.has(pc) && connected(r, publisher, pc) && canMarkUpload(pc.currentRemoteDescription?.sdp)) {
                const current = () => uploadLooks.get(r) === timer && connected(r, publisher, pc)
                    && r.engine?.pcManager?.publisher === publisher && publisher.pc === pc
                    && !!r.localParticipant?.getTrackPublication?.('screen_share');
                const pair = selectedPair(await pc.getStats());
                if (route !== pair?.id) {
                    route = pair?.id;
                    wide = 0;
                }
                const estimate = pair?.availableOutgoingBitrate;
                wide = current() && Number.isFinite(estimate) && estimate >= UPLOAD_WIDE_BPS ? wide + 1 : 0;
                if (wide >= UPLOAD_WIDE_LOOKS) {
                    wide = 0;
                    await raiseRoomUpload(publisher, current, route).catch(() => { refused.add(pc); });
                }
            }
            else
                wide = 0;
        }
        catch {
            wide = 0;
        }
        if (uploadLooks.get(r) === timer)
            later();
    };
    later();
}
