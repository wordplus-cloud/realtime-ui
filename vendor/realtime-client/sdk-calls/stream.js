import { Listeners } from '../channel.js';
import { RealtimeError } from '../errors.js';
import { choosableLayers } from '../streams/playback.js';
const refused = (code) => new RealtimeError(code);
const userOf = (user) => 'u:' + String(user);
async function done(answer) {
    const a = await answer;
    if (!a.ok)
        throw refused(a.error ?? 'failed');
}
function mainTile(tiles, layout) {
    const pictured = tiles.filter((t) => t.camera || t.screen);
    if (layout.mode === 'spotlight' && layout.identity) {
        const spot = pictured.find((t) => t.identity === layout.identity || t.identity.startsWith(layout.identity + '.'));
        if (spot)
            return spot;
    }
    return pictured.find((t) => t.screen)
        ?? pictured.find((t) => t.encoder)
        ?? (layout.mode === 'speaker' ? pictured.find((t) => t.speaking) : undefined)
        ?? pictured.find((t) => t.role === 'host')
        ?? pictured[0];
}
export class Stream {
    constructor(name, engine) {
        this.name = name;
        this.listeners = new Listeners();
        this.snapshot = () => this.last;
        this.subscribe = (fn) => this.engine.subscribe(fn);
        this.chat = {
            send: (text) => done(this.engine.sendChat(text)),
            delete: (id) => done(this.engine.deleteMessage(id)),
            pin: (id) => done(this.engine.pin(id)),
            unpin: () => done(this.engine.unpin()),
            timeout: (user, seconds) => done(this.engine.timeOut(userOf(user), seconds)),
            slow: (seconds) => done(this.engine.setSlow(seconds)),
            clear: () => done(this.engine.clearChat()),
        };
        this.engine = engine;
        this.last = engine.getState();
        this.unsubscribe = engine.subscribe(() => this.changed());
    }
    get role() {
        return this.last.you?.role ?? null;
    }
    get state() {
        return this.last.stream?.state ?? 'idle';
    }
    get viewers() {
        return this.last.viewers;
    }
    get tiles() {
        return this.last.tiles;
    }
    get messages() {
        return this.last.chat;
    }
    get waiting() {
        return this.last.media === 'waiting';
    }
    get hands() {
        return this.last.hands.map((hand) => ({ user: hand.identity.replace(/^u:/, ''), name: hand.name, at: hand.at }));
    }
    get onStage() {
        return this.last.onStage;
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    watch(video) {
        let shown = null;
        const sounds = new Map();
        const draw = () => {
            const state = this.engine.getState();
            const main = mainTile(state.tiles, state.layout);
            const track = main ? (main.screen ?? main.camera) : null;
            if (shown !== track) {
                shown?.detach(video);
                track?.attach(video);
                shown = track;
            }
            const playing = new Set(state.tiles.flatMap((t) => t.audio));
            for (const [t, el] of sounds)
                if (!playing.has(t)) {
                    t.detach(el);
                    sounds.delete(t);
                }
            for (const t of playing)
                if (!sounds.has(t))
                    sounds.set(t, t.attach());
        };
        this.engine.wantVideo();
        draw();
        const off = this.engine.subscribe(draw);
        return () => {
            off();
            shown?.detach(video);
            for (const [t, el] of sounds)
                t.detach(el);
            sounds.clear();
            shown = null;
        };
    }
    startAudio() {
        return this.engine.startAudio();
    }
    stats() {
        return this.engine.playbackStats();
    }
    qualities() {
        const state = this.engine.getState();
        const main = mainTile(state.tiles, state.layout);
        return choosableLayers(this.engine.pictureLayers(main ? (main.screen ?? main.camera) : null));
    }
    setQuality(quality) {
        this.engine.setQuality(quality);
    }
    react(kind) {
        this.engine.react(kind);
    }
    hand(up) {
        return done(this.engine.raiseHand(up));
    }
    joinStage() {
        return done(this.engine.acceptStage());
    }
    async leaveStage() {
        await this.engine.leaveStage();
    }
    async preview(devices = { camera: true, microphone: true }) {
        await this.engine.startPreview(devices);
    }
    async setCamera(on, options = {}) {
        if (options.deviceId && !(await this.engine.useDevice('camera', options.deviceId)))
            throw refused('device_busy');
        await this.engine.setCamera(on);
    }
    async setMicrophone(on, options = {}) {
        if (options.deviceId && !(await this.engine.useDevice('microphone', options.deviceId)))
            throw refused('device_busy');
        await this.engine.setMicrophone(on);
    }
    devices() {
        return this.engine.listDevices();
    }
    setScreenShare(on) {
        return this.engine.setScreenShare(on);
    }
    goLive() {
        return done(this.engine.goLive());
    }
    end() {
        return done(this.engine.end());
    }
    invite(user) {
        return done(this.engine.invite(userOf(user)));
    }
    unstage(user) {
        return done(this.engine.unstage(userOf(user)));
    }
    layout(mode, user) {
        return done(this.engine.setLayout(mode, user === undefined ? undefined : userOf(user)));
    }
    async ingest(renew = false) {
        await done(this.engine.useEncoder(renew));
        const encoder = this.engine.getState().encoder;
        if (!encoder)
            throw refused('no_encoder');
        return { url: encoder.url, key: encoder.key };
    }
    remove(user) {
        return done(this.engine.kick(userOf(user)));
    }
    kick(user) {
        return this.remove(user);
    }
    ban(user) {
        return done(this.engine.ban(userOf(user)));
    }
    leave() {
        this.unsubscribe();
        this.engine.stop();
        this.listeners.off();
    }
    changed() {
        const was = this.last;
        const now = this.engine.getState();
        this.last = now;
        if ((now.stream?.state ?? 'idle') !== (was.stream?.state ?? 'idle'))
            this.listeners.fire('state', [now.stream?.state ?? 'idle'], false);
        if (now.viewers !== was.viewers)
            this.listeners.fire('viewers', [now.viewers], false);
        if (now.tiles !== was.tiles)
            this.listeners.fire('tiles', [now.tiles], false);
        if (now.chat !== was.chat) {
            const seen = new Set(was.chat.map((m) => m.id));
            for (const m of now.chat)
                if (!seen.has(m.id))
                    this.listeners.fire('message', [m], false);
        }
        if (now.hands !== was.hands)
            this.listeners.fire('hands', [this.hands], false);
        if (now.invited && !was.invited)
            this.listeners.fire('invited', [], false);
        if (now.onStage !== was.onStage)
            this.listeners.fire('stage', [now.onStage], false);
        if (now.media === 'waiting' && was.media !== 'waiting')
            this.listeners.fire('waiting', [{ until: now.waitUntil }], false);
        if (now.status === 'error' && now.error && now.error !== was.error)
            this.listeners.fire('error', [{ code: now.error }], false);
        this.listeners.fire('change', [now], false);
    }
}
