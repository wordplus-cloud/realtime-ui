import { cameraCapture, micCapture } from '../calls/room-publish.js';
import { RealtimeError } from '../errors.js';
export async function listDevices() {
    const none = { cameras: [], microphones: [], speakers: [] };
    const devices = globalThis.navigator?.mediaDevices;
    if (!devices?.enumerateDevices)
        return none;
    let all;
    try {
        all = await devices.enumerateDevices();
    }
    catch {
        return none;
    }
    const pick = (kind) => all.filter((device) => device.kind === kind && device.deviceId !== '').map((device) => ({ id: device.deviceId, label: device.label }));
    return { cameras: pick('videoinput'), microphones: pick('audioinput'), speakers: pick('audiooutput') };
}
function refusalOf(error) {
    const name = error?.name ?? '';
    if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name))
        return new RealtimeError('device_denied');
    if (['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError'].includes(name))
        return new RealtimeError('device_missing');
    return new RealtimeError('device_busy');
}
export class LocalDevices {
    constructor(send, settings) {
        this.send = send;
        this.settings = settings;
        this.open = new Map();
        this.chosen = {};
        this.queue = Promise.resolve();
        this.over = false;
    }
    setCamera(on, options = {}) {
        return this.inTurn(() => (on ? this.turnOn('camera', options.deviceId) : this.turnOff('camera')));
    }
    setMicrophone(on, options = {}) {
        return this.inTurn(() => (on ? this.turnOn('microphone', options.deviceId) : this.turnOff('microphone')));
    }
    setScreenShare(on) {
        return this.inTurn(async () => {
            if (!on) {
                await this.turnOff('screen_share');
                await this.turnOff('screen_share_audio');
                return false;
            }
            if (this.open.has('screen_share'))
                return true;
            const devices = globalThis.navigator?.mediaDevices;
            if (!devices?.getDisplayMedia)
                throw new RealtimeError('no_devices');
            let stream;
            try {
                stream = await devices.getDisplayMedia({ video: true, audio: true });
            }
            catch (error) {
                if (error?.name === 'NotAllowedError')
                    return false;
                throw refusalOf(error);
            }
            if (this.over) {
                for (const track of stream.getTracks())
                    track.stop();
                return false;
            }
            const video = stream.getVideoTracks()[0];
            const audio = stream.getAudioTracks()[0] ?? null;
            video.addEventListener('ended', () => void this.setScreenShare(false));
            this.open.set('screen_share', { track: video });
            await this.send('screen_share', video);
            if (audio) {
                this.open.set('screen_share_audio', { track: audio });
                await this.send('screen_share_audio', audio);
            }
            return true;
        });
    }
    replaced(source, track) {
        const held = this.open.get(source);
        if (!held || held.track === track)
            return;
        this.open.delete(source);
        held.track.stop();
    }
    handTo(send, settings) {
        this.send = send;
        this.settings = settings;
    }
    release() {
        for (const held of this.open.values())
            held.track.stop();
        this.open.clear();
    }
    stop() {
        this.over = true;
        this.release();
    }
    inTurn(work) {
        const turn = this.queue.then(work, work);
        this.queue = turn.catch(() => { });
        return turn;
    }
    async turnOn(source, deviceId) {
        if (this.over)
            return;
        if (deviceId)
            this.chosen[source] = deviceId;
        const device = this.chosen[source];
        const held = this.open.get(source);
        if (held && held.device === device)
            return;
        const devices = globalThis.navigator?.mediaDevices;
        if (!devices?.getUserMedia)
            throw new RealtimeError('no_devices');
        let stream;
        try {
            stream = await devices.getUserMedia(source === 'camera' ? { video: this.cameraAsked(device) } : { audio: this.microphoneAsked(device) });
        }
        catch (error) {
            throw refusalOf(error);
        }
        const track = stream.getTracks()[0];
        if (this.over) {
            track.stop();
            return;
        }
        const before = this.open.get(source);
        this.open.set(source, { track, device });
        await this.send(source, track);
        before?.track.stop();
    }
    async turnOff(source) {
        const held = this.open.get(source);
        this.open.delete(source);
        held?.track.stop();
        await this.send(source, null);
    }
    cameraAsked(device) {
        const { width, height, frameRate } = cameraCapture(this.settings());
        return { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: frameRate }, ...(device ? { deviceId: { exact: device } } : { facingMode: 'user' }) };
    }
    microphoneAsked(device) {
        return { ...micCapture(this.settings()), ...(device ? { deviceId: { exact: device } } : {}) };
    }
}
