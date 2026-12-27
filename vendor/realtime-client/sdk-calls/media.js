import { RealtimeError } from '../errors.js';
let loading = null;
const roomClient = () => globalThis.WordPlusRTC ?? globalThis['Livekit' + 'Client'];
export function loadRoomClient(url) {
    const ready = roomClient();
    if (ready?.Room)
        return Promise.resolve(ready);
    if (loading)
        return loading;
    if (!url || typeof document === 'undefined')
        return Promise.reject(new RealtimeError('no_rooms_script'));
    loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = () => {
            const lib = roomClient();
            if (!lib?.Room) {
                reject(new RealtimeError('rooms_script_broken'));
                return;
            }
            try {
                lib.setLogLevel?.('error');
            }
            catch {
            }
            resolve(lib);
        };
        script.onerror = () => {
            loading = null;
            reject(new RealtimeError('rooms_script_failed'));
        };
        document.head.appendChild(script);
    });
    return loading;
}
export const loadLiveKit = loadRoomClient;
export async function encryptionWorker(url, rooms) {
    const from = url || (rooms ? rooms.replace(/realtime-rooms\.min\.js/, 'realtime-rooms-e2ee.worker.js') : '');
    if (!from || from === rooms || typeof Worker === 'undefined')
        throw new RealtimeError('no_encryption_worker');
    const address = new URL(from, globalThis.location?.href);
    if (address.origin === globalThis.location?.origin)
        return new Worker(address.href);
    const res = await fetch(address.href, { credentials: 'omit' });
    if (!res.ok)
        throw new RealtimeError('no_encryption_worker');
    return new Worker(URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' })));
}
export function liveKitSource(lib, source) {
    const sources = lib.Track.Source;
    return source === 'camera' ? sources.Camera : source === 'microphone' ? sources.Microphone : source === 'screen_share' ? sources.ScreenShare : sources.ScreenShareAudio;
}
export function kitSource(lib, source) {
    const sources = lib.Track.Source;
    if (source === sources.Camera)
        return 'camera';
    if (source === sources.Microphone)
        return 'microphone';
    if (source === sources.ScreenShare)
        return 'screen_share';
    if (source === sources.ScreenShareAudio)
        return 'screen_share_audio';
    return null;
}
export const MESH_JOIN_BUDGET_MS = 5 * 60000;
