import { Listeners } from '../channel.js';
import { RealtimeError } from '../errors.js';
import { listDevices, LocalDevices } from './devices.js';
import { encryptionWorker, kitSource, liveKitSource, MESH_JOIN_BUDGET_MS } from './media.js';
import { probeCodecCaps } from '../calls/codecs.js';
import { watchCameraEncoder } from '../calls/encoder-watch.js';
import { watchRoomMic } from '../calls/mic-ceiling.js';
import { callUserOf } from '../calls/users.js';
import { checkedCameraChoice, meshCameraReport, reportMeshCamera } from '../calls/camera-check.js';
import { applyViewSettings, roomPolicy, roomSettings } from '../calls/room-settings.js';
import { StallWatch } from '../calls/stall-watch.js';
import { AWAY_MS, awayFor, BYE_TOPIC } from '../calls/away.js';
import { applyNowDelayMs, applyScreenSettings, cameraPublish, cameraPublishChanged, cameraTune, fitCameraTrack, hardwareFromCaps, micPublish, roomCallChoice, roomPixelDensity, prepareRoomScreen, screenCodecFor, screenEncoding, screenPublish, screenVideoMode, } from '../calls/room-publish.js';
import { tryRoomUpload } from '../calls/room-upload.js';
export const CALL_ACTS = ['remove', 'ban', 'listen', 'speak', 'mute', 'hold_mic', 'release_mic', 'rules', 'hand', 'ask', 'end', 'spotlight'];
export const BASE_ACTS = ['remove', 'listen', 'speak', 'mute', 'spotlight'];
export function actsOf(server, app) {
    if (!Array.isArray(server) || !Array.isArray(app))
        return [...BASE_ACTS];
    return CALL_ACTS.filter((act) => server.includes(act) && app.includes(act));
}
const ACT_OF = {
    mute: 'mute', speak: 'speak', listen: 'listen', remove: 'remove', spotlight: 'spotlight', unspotlight: 'spotlight',
    ban: 'ban', unban: 'ban', hold_mic: 'hold_mic', release_mic: 'release_mic', rules: 'rules', ask: 'ask', end: 'end',
};
export const ASK_ANSWERS = ['on', 'not_now', 'blocked', 'no_device', 'busy'];
const ASK_TOPIC = 'realtime-ask';
const ASK_ANSWER_TOPIC = 'realtime-ask-answer';
const MICROPHONE_SOURCES = [2, 'microphone', 'MICROPHONE'];
function holdsMic(publish, sources) {
    return publish && Array.isArray(sources) && sources.length > 0 && !sources.some((source) => MICROPHONE_SOURCES.includes(source));
}
export function rulesOf(metadata) {
    const rules = parsed(metadata)?.rules;
    const on = (value) => value === true || value === 1 || value === '1';
    return { mode: rules?.mode === 'broadcast' ? 'broadcast' : 'participatory', locked: on(rules?.locked), muted: on(rules?.muted) };
}
export function handsOf(metadata) {
    const list = parsed(metadata)?.hands;
    return Array.isArray(list) ? [...new Set(list.filter((v) => typeof v === 'string' && v !== ''))] : [];
}
function parsed(metadata) {
    try {
        return typeof metadata === 'string' && metadata !== '' ? JSON.parse(metadata) : null;
    }
    catch {
        return null;
    }
}
export function spotlightOf(metadata) {
    let value = null;
    try {
        value = typeof metadata === 'string' && metadata !== '' ? JSON.parse(metadata) : null;
    }
    catch {
        value = null;
    }
    const list = Array.isArray(value?.spotlight) ? value.spotlight : [];
    return [...new Set(list.filter((v) => typeof v === 'string' && v !== ''))].slice(0, 4);
}
const refused = (code) => new RealtimeError(code);
const QUALITIES = ['excellent', 'good', 'poor', 'lost', 'unknown'];
const qualityOf = (value) => (QUALITIES.includes(value) ? value : 'unknown');
function disconnectedBy(reason) {
    if (reason === 4)
        return 'removed';
    if (reason === 5)
        return 'closed';
    return 'disconnected' + (reason !== undefined ? ':' + String(reason) : '');
}
function grantedBy(token) {
    try {
        const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        const video = claims?.video;
        if (!video || typeof video !== 'object')
            return null;
        const publish = video.canPublish !== false;
        return {
            publish,
            subscribe: video.canSubscribe !== false,
            ...(video.roomAdmin === true ? { admin: true } : {}),
            ...(holdsMic(publish, video.canPublishSources) ? { micHeld: true } : {}),
        };
    }
    catch {
        return null;
    }
}
export async function openRoom(lib, options, keys, extras = {}) {
    const named = { group: extras.group, moderate: extras.moderate, record: extras.record, mayRecord: extras.mayRecord, hand: extras.hand, acts: extras.acts };
    if (!extras.key)
        return new GroupCall(lib, options, keys, named);
    if (!lib.ExternalE2EEKeyProvider || !lib.isE2EESupported?.())
        throw refused('encryption_unsupported');
    const worker = await encryptionWorker(extras.worker, extras.rooms);
    return new GroupCall(lib, options, keys, { encryption: { key: extras.key, worker }, ...named });
}
const userOf = (identity) => (identity.startsWith('user_') ? callUserOf(identity.slice('user_'.length)) : null);
const infoOf = (metadata) => {
    if (typeof metadata !== 'string' || metadata === '')
        return null;
    try {
        return JSON.parse(metadata);
    }
    catch {
        return null;
    }
};
export class GroupCall {
    constructor(lib, options = {}, keys = null, extras = {}) {
        this.lib = lib;
        this.keys = keys;
        this.state = 'connecting';
        this.listeners = new Listeners();
        this.published = new Map();
        this.wanted = new Map();
        this.granted = null;
        this.encryption = null;
        this.away = new Map();
        this.byes = new Map();
        this.stalls = new StallWatch();
        this.saidRules = '';
        this.saidHands = '';
        this.heldAtJoin = false;
        this.ended = false;
        this.local = new LocalDevices((source, track) => this.setTrack(source, track), () => roomSettings(this.livekit));
        this.closed = Promise.resolve();
        this.screenCodec = null;
        this.caps = null;
        this.choice = null;
        this.cameraWatch = null;
        this.micWatch = null;
        this.server = null;
        if (extras.encryption && lib.ExternalE2EEKeyProvider) {
            const provider = new lib.ExternalE2EEKeyProvider();
            this.encryption = { ...extras.encryption, provider };
            options = { ...options, encryption: { keyProvider: provider, worker: extras.encryption.worker } };
        }
        this.encrypted = this.encryption !== null;
        this.link = extras.group ?? null;
        this.moderator = extras.moderate ?? null;
        this.recorder = extras.record ?? null;
        this.mayRecord = !!extras.mayRecord;
        this.hander = extras.hand ?? null;
        this.acts = (extras.acts ?? (this.moderator ? BASE_ACTS : [])).filter((act) => (act === 'hand' ? !!this.hander : !!this.moderator));
        this.group = this.link?.id ?? null;
        this.livekit = new lib.Room({
            adaptiveStream: { pixelDensity: roomPixelDensity(globalThis.devicePixelRatio) },
            dynacast: true,
            singlePeerConnection: false,
            disconnectOnPageLeave: false,
            ...options,
        });
        const E = lib.RoomEvent;
        const changed = (participant) => {
            if (this.ended || !participant)
                return;
            if (this.away.has(participant.identity)) {
                if (this.livekit.remoteParticipants.get(participant.identity) !== participant)
                    return;
                this.back(participant.identity);
            }
            this.listeners.fire('person', [this.person(participant)], false);
        };
        this.livekit.on(E.ParticipantConnected, (participant) => {
            if (participant)
                this.byes.delete(participant.identity);
            changed(participant);
        });
        this.livekit.on(E.ParticipantMetadataChanged, (_old, participant) => participant && !participant.isLocal && changed(participant));
        this.livekit.on(E.TrackSubscribed, (_track, _publication, participant) => changed(participant));
        this.livekit.on(E.TrackUnsubscribed, (_track, _publication, participant) => changed(participant));
        if (E.TrackUnpublished)
            this.livekit.on(E.TrackUnpublished, (_publication, participant) => participant && !participant.isLocal && changed(participant));
        this.livekit.on(E.TrackMuted, (_publication, participant) => participant && !participant.isLocal && changed(participant));
        this.livekit.on(E.TrackUnmuted, (_publication, participant) => participant && !participant.isLocal && changed(participant));
        if (E.TrackStreamStateChanged)
            this.livekit.on(E.TrackStreamStateChanged, (_publication, _state, participant) => participant && !participant.isLocal && changed(participant));
        this.livekit.on(E.ParticipantDisconnected, (participant, reason) => {
            if (this.ended || !participant || participant.isLocal)
                return;
            this.departed(participant, reason);
        });
        this.livekit.on(E.ParticipantPermissionsChanged, (_previous, participant) => {
            if (this.ended || !participant)
                return;
            if (!participant.isLocal)
                return changed(participant);
            if (this.state === 'connected' || this.state === 'reconnecting')
                this.heldAtJoin = false;
            const can = this.can;
            if (!can.publish) {
                this.published.clear();
                this.wanted.clear();
                this.local.release();
            }
            else if (can.micHeld && (this.wanted.has('microphone') || this.published.has('microphone'))) {
                void this.setTrack('microphone', null);
            }
            this.listeners.fire('permissions', [can], false);
            if (can.publish)
                void this.publishWanted();
        });
        this.livekit.on(E.ActiveSpeakersChanged, (speakers) => !this.ended && this.listeners.fire('speakers', [speakers.filter((p) => !p.isLocal).map((p) => this.person(p))], false));
        if (E.RoomMetadataChanged) {
            this.livekit.on(E.RoomMetadataChanged, () => {
                if (this.ended)
                    return;
                this.spotlightChanged();
                this.stateChanged();
            });
        }
        if (E.DataReceived)
            this.livekit.on(E.DataReceived, (payload, participant, _kind, topic) => !this.ended && this.received(payload, participant, topic));
        if (E.MeshSourcesDryChanged)
            this.livekit.on(E.MeshSourcesDryChanged, () => !this.ended && this.readStalls());
        if (E.AudioPlaybackStatusChanged)
            this.livekit.on(E.AudioPlaybackStatusChanged, () => !this.ended && this.livekit.canPlaybackAudio === false && this.listeners.fire('autoplay_blocked', [], false));
        if (E.ConnectionQualityChanged) {
            this.livekit.on(E.ConnectionQualityChanged, (quality, participant) => {
                if (this.ended || !participant)
                    return;
                if (participant.isLocal)
                    this.listeners.fire('quality', [qualityOf(quality)], false);
                else
                    changed(participant);
            });
        }
        if (E.RecordingStatusChanged)
            this.livekit.on(E.RecordingStatusChanged, (on) => !this.ended && this.listeners.fire('recording', [!!on], false));
        if (E.MeshSettingsChanged)
            this.livekit.on(E.MeshSettingsChanged, (settings, changed) => this.settingsChanged(settings, changed));
        this.livekit.on(E.Reconnecting, () => this.setState('reconnecting'));
        this.livekit.on(E.Reconnected, () => this.setState('connected'));
        this.livekit.on(E.Disconnected, (reason) => this.finish(disconnectedBy(reason)));
        if (E.EncryptionError)
            this.livekit.on(E.EncryptionError, (error) => this.listeners.fire('error', [{ code: 'encryption_failed', error }], false));
    }
    on(event, fn) {
        this.listeners.on(event, fn);
        return this;
    }
    off(event, fn) {
        this.listeners.off(event, fn);
        return this;
    }
    async connect(place) {
        this.granted = grantedBy(place.token);
        if (place.micHeld)
            this.granted = { ...(this.granted ?? { publish: true, subscribe: true }), micHeld: true };
        this.heldAtJoin = !!this.granted?.micHeld;
        const before = this.can;
        this.setState('connecting');
        this.server = place.server;
        if (this.encryption) {
            await this.encryption.provider.setKey(this.encryption.key);
            await this.livekit.setE2EEEnabled(true);
        }
        await this.livekit.connect(place.server, place.token, {
            autoSubscribe: true,
            ...(place.iceServers?.length ? { rtcConfig: { iceServers: place.iceServers } } : {}),
            meshJoinBudgetMs: MESH_JOIN_BUDGET_MS,
            onMeshWait: (wait) => {
                this.setState('waiting');
                this.listeners.fire('waiting', [wait], false);
            },
        });
        if (this.ended) {
            this.livekit.disconnect();
            return;
        }
        this.setState('connected');
        this.micWatch ?? (this.micWatch = watchRoomMic(() => this.livekit.localParticipant));
        const now = this.can;
        if (now.publish !== before.publish || now.subscribe !== before.subscribe || !!now.micHeld !== !!before.micHeld)
            this.listeners.fire('permissions', [now], false);
        await this.publishWanted();
        for (const participant of this.livekit.remoteParticipants.values())
            this.listeners.fire('person', [this.person(participant)], false);
        if (this.spotlight.length)
            this.spotlightChanged();
        this.stateChanged(true);
    }
    stateChanged(joining = false) {
        const rules = this.rules;
        const ruleText = JSON.stringify(rules);
        if (joining || ruleText !== this.saidRules) {
            this.saidRules = ruleText;
            this.listeners.fire('rules', [rules], false);
        }
        const hands = handsOf(this.livekit.metadata);
        const handText = JSON.stringify(hands);
        if (joining || handText !== this.saidHands) {
            this.saidHands = handText;
            this.listeners.fire('hands', [this.hands], false);
        }
    }
    get rules() {
        return rulesOf(this.livekit.metadata);
    }
    get hands() {
        return handsOf(this.livekit.metadata).map(userOf).filter((user) => user !== null);
    }
    get handRaised() {
        const me = this.livekit.localParticipant?.identity;
        return !!me && handsOf(this.livekit.metadata).includes(me);
    }
    spotlightChanged() {
        this.listeners.fire('spotlight', [this.spotlight], false);
        this.listeners.fire('spotlit', [this.spotlit], false);
    }
    get spotlit() {
        return this.spotlight.map(userOf).filter((user) => user !== null);
    }
    get spotlight() {
        return spotlightOf(this.livekit.metadata);
    }
    get quality() {
        return qualityOf(this.livekit.localParticipant?.connectionQuality);
    }
    get audioBlocked() {
        return this.livekit.canPlaybackAudio === false;
    }
    async startAudio() {
        await this.livekit.startAudio?.();
    }
    get can() {
        const permissions = this.livekit.localParticipant?.permissions;
        const admin = this.granted?.admin ? { admin: true } : {};
        if (permissions) {
            const publish = permissions.canPublish ?? true;
            const micHeld = holdsMic(publish, permissions.canPublishSources) || (publish && this.heldAtJoin);
            return { publish, subscribe: permissions.canSubscribe ?? true, ...admin, ...(micHeld ? { micHeld: true } : {}) };
        }
        return this.granted ?? { publish: true, subscribe: true };
    }
    async moderate(act, user, options = {}) {
        return (await this.act(act, user, options)).done;
    }
    async act(act, user, options = {}) {
        if (!this.moderator)
            throw refused('not_moderated');
        if (user === null && act !== 'unspotlight' && act !== 'rules' && act !== 'end')
            throw refused('bad_request');
        if (user !== null && (act === 'rules' || act === 'end'))
            throw refused('bad_request');
        if (!this.acts.includes(ACT_OF[act]))
            throw refused('not_offered');
        return this.moderator(act, user, options);
    }
    mute(user) {
        return this.moderate('mute', user);
    }
    remove(user) {
        return this.moderate('remove', user);
    }
    ban(user, minutes) {
        return this.moderate('ban', user, minutes === undefined ? {} : { minutes });
    }
    unban(user) {
        return this.moderate('unban', user);
    }
    holdMic(user) {
        return this.moderate('hold_mic', user);
    }
    releaseMic(user) {
        return this.moderate('release_mic', user);
    }
    async setRules(rules) {
        const answer = await this.act('rules', null, { rules });
        return { ...this.rules, ...rules, ...(answer.rules ?? {}) };
    }
    async askToTurnOn(user, devices) {
        const asked = devices.filter((device) => device === 'camera' || device === 'microphone');
        if (asked.length === 0)
            throw refused('bad_request');
        const answer = await this.act('ask', user, { devices: [...new Set(asked)] });
        if (typeof answer.id !== 'string' || answer.id === '')
            throw refused('server');
        return answer.id;
    }
    async answerAsk(ask, answer) {
        if (!ASK_ANSWERS.includes(answer) || ask.by === null)
            throw refused('bad_request');
        await this.livekit.localParticipant?.publishData?.(new TextEncoder().encode(JSON.stringify({ id: ask.id, answer })), {
            reliable: true,
            topic: ASK_ANSWER_TOPIC,
            destinationIdentities: ['user_' + String(ask.by)],
        });
    }
    end() {
        return this.moderate('end', null);
    }
    raiseHand() {
        return this.handVia(true);
    }
    lowerHand(user) {
        return this.handVia(false, user);
    }
    async handVia(up, user) {
        if (!this.hander)
            throw refused('not_moderated');
        if (!this.acts.includes('hand'))
            throw refused('not_offered');
        return this.hander(up, user);
    }
    letSpeak(user) {
        return this.moderate('speak', user);
    }
    makeListener(user) {
        return this.moderate('listen', user);
    }
    spotlightOn(user) {
        return this.moderate('spotlight', user);
    }
    spotlightOff(user = null) {
        return this.moderate('unspotlight', user);
    }
    get isRecording() {
        return !!this.livekit.isRecording;
    }
    get canRecord() {
        return this.mayRecord && !!this.recorder && !this.encrypted;
    }
    async startRecording() {
        if (!this.recorder)
            throw refused('not_moderated');
        return this.recorder('start');
    }
    async stopRecording(id) {
        if (!this.recorder)
            throw refused('not_moderated');
        return this.recorder('stop', id);
    }
    async publishWanted() {
        if (!this.can.publish || this.ended)
            return;
        for (const [source, track] of this.wanted)
            if (!this.published.has(source) && !this.refuses(source))
                await this.publish(source, track);
    }
    refuses(source) {
        return source === 'microphone' && !!this.can.micHeld;
    }
    get self() {
        const local = this.livekit.localParticipant;
        return local?.identity ? this.person(local) : null;
    }
    people() {
        const here = [...this.livekit.remoteParticipants.values()].map((p) => this.person(p));
        const kept = [...this.away.entries()].filter(([identity]) => !this.livekit.remoteParticipants.has(identity)).map(([, entry]) => entry.person);
        return [...here, ...kept];
    }
    setCamera(on, options) {
        return on && !this.can.publish ? Promise.reject(refused('not_allowed')) : this.local.setCamera(on, options);
    }
    setMicrophone(on, options) {
        if (on && !this.can.publish)
            return Promise.reject(refused('not_allowed'));
        if (on && this.can.micHeld)
            return Promise.reject(refused('mic_held'));
        return this.local.setMicrophone(on, options);
    }
    setScreenShare(on) {
        return on && !this.can.publish ? Promise.reject(refused('not_allowed')) : this.local.setScreenShare(on);
    }
    async setSpeaker(deviceId) {
        await this.livekit.switchActiveDevice?.('audiooutput', deviceId);
    }
    devices() {
        return listDevices();
    }
    get camera() {
        return this.wanted.get('camera') ?? null;
    }
    get microphone() {
        return this.wanted.get('microphone') ?? null;
    }
    get screen() {
        return this.wanted.get('screen_share') ?? null;
    }
    takeDevices(devices) {
        this.local = devices;
        devices.handTo((source, track) => this.setTrack(source, track), () => roomSettings(this.livekit));
    }
    async setTrack(source, track) {
        if (track && this.refuses(source))
            throw refused('mic_held');
        this.local.replaced(source, track);
        if (track)
            this.wanted.set(source, track);
        else
            this.wanted.delete(source);
        if (this.state !== 'connected' && this.state !== 'reconnecting')
            return;
        const current = this.published.get(source);
        if (current) {
            this.published.delete(source);
            if (source === 'camera') {
                this.cameraWatch?.();
                this.cameraWatch = null;
            }
            await this.livekit.localParticipant.unpublishTrack(current.track, false).catch(() => { });
        }
        if (track && this.can.publish && !this.refuses(source))
            await this.publish(source, track);
    }
    leave() {
        this.finish('left');
        return this.closed;
    }
    add(user) {
        if (!this.link)
            return Promise.reject(refused('not_a_call'));
        if (this.ended)
            return Promise.reject(refused('ended'));
        return this.link.add(user);
    }
    get ref() {
        return this.link?.ref ?? null;
    }
    invites() {
        return this.link?.invites() ?? [];
    }
    invited(invite) {
        if (!this.ended)
            this.listeners.fire('invite', [invite], false);
    }
    async publish(source, track) {
        const current = () => !this.ended && this.wanted.get(source) === track && this.can.publish && !this.refuses(source);
        try {
            const options = await this.publishOptions(source, track);
            if (!current())
                return;
            const participant = this.livekit.localParticipant;
            const publication = await participant.publishTrack(track, { source: liveKitSource(this.lib, source), name: source, ...options });
            if (!current()) {
                if (publication?.track)
                    await participant.unpublishTrack(publication.track, false);
                return;
            }
            this.published.set(source, publication);
            if (source === 'camera')
                this.watchCamera(publication);
            if (source === 'screen_share') {
                this.screenCodec = options.videoCodec;
                tryRoomUpload(this.livekit, { simulcast: options.simulcast === true });
            }
        }
        catch (error) {
            this.listeners.fire('error', [{ code: 'publish_failed', source, error }], false);
        }
    }
    async publishOptions(source, track) {
        let settings = {};
        try {
            settings = track.getSettings();
        }
        catch {
        }
        const node = roomSettings(this.livekit);
        if (source === 'camera') {
            const { codec, hardware, backup, height } = await this.cameraChoice(track);
            const camera = cameraPublish(codec, await fitCameraTrack(track, codec, hardware, height, node), backup, node);
            return {
                videoCodec: codec,
                ...(camera ? { simulcast: true, videoEncoding: camera.top, videoSimulcastLayers: camera.layers.map((layer) => this.preset(layer)) } : {}),
                ...(camera?.scalabilityMode ? { scalabilityMode: camera.scalabilityMode } : {}),
                ...(backup ? { backupCodec: { codec: backup, ...(camera?.backup ? { encoding: camera.backup } : {}) } } : {}),
            };
        }
        if (source === 'screen_share') {
            const agent = globalThis.navigator?.userAgent ?? '';
            const codec = screenCodecFor(agent, hardwareFromCaps(await this.capabilities()), this.codecOptions());
            const screen = screenPublish(settings.width ?? 0, settings.height ?? 0, codec, node, agent, settings.displaySurface);
            await prepareRoomScreen(track, screen);
            return {
                videoCodec: codec,
                screenShareEncoding: screenEncoding(node),
                degradationPreference: screenVideoMode(codec, false, node).degradationPreference,
                ...(screen.scalabilityMode ? { scalabilityMode: screen.scalabilityMode } : {}),
                ...(screen.simulcast && screen.layer
                    ? { simulcast: true, screenShareSimulcastLayers: [
                            ...(screen.smallLayer ? [this.preset(screen.smallLayer)] : []),
                            this.preset(screen.layer),
                        ] }
                    : { simulcast: false }),
            };
        }
        if (source === 'microphone') {
            const mic = micPublish(node);
            return {
                resend: mic.resend,
                ...(node?.has('mic.kbps') ? { audioPreset: { maxBitrate: mic.maxBitrate } } : {}),
                ...(node?.has('mic.red') ? { red: mic.red } : {}),
                ...(node?.has('mic.dtx') ? { dtx: mic.dtx } : {}),
            };
        }
        return {};
    }
    settingsChanged(settings, changed) {
        if (this.ended)
            return;
        applyViewSettings(this.livekit, globalThis.devicePixelRatio);
        const screen = this.published.get('screen_share')?.track;
        if (screen && this.screenCodec && changed.some((key) => key.startsWith('screen.'))) {
            void applyScreenSettings(screen, settings, this.screenCodec).catch(() => { });
        }
        if (!cameraPublishChanged(changed))
            return;
        this.choice = null;
        if (!settings.applyNow || !this.published.has('camera'))
            return;
        clearTimeout(this.applyNowTimer);
        this.applyNowTimer = setTimeout(() => {
            const track = this.wanted.get('camera');
            if (!this.ended && track && this.published.has('camera'))
                void this.setTrack('camera', track);
        }, applyNowDelayMs(this.livekit.localParticipant?.identity ?? ''));
    }
    watchCamera(publication) {
        this.cameraWatch?.();
        const track = publication?.track;
        this.cameraWatch = track?.sender
            ? watchCameraEncoder(() => track.sender, {
                tune: cameraTune(this.codecOptions().policy),
                settings: () => roomSettings(this.livekit),
                onDrops: () => {
                    this.choice = null;
                },
            })
            : null;
    }
    capabilities() {
        this.caps ?? (this.caps = probeCodecCaps().catch(() => null));
        return this.caps;
    }
    codecOptions() {
        const h265 = !!this.server && !!this.lib.isMeshServer?.(this.server);
        return { encrypted: this.encrypted, h265, policy: roomPolicy(this.livekit), call: true };
    }
    cameraChoice(track) {
        this.choice ?? (this.choice = this.capabilities().then(async (caps) => {
            const options = this.codecOptions();
            const agent = globalThis.navigator?.userAgent ?? '';
            if (options.policy?.check !== true || !track)
                return roomCallChoice(caps, agent, options);
            const checked = await checkedCameraChoice(track, caps, agent, options);
            reportMeshCamera(this.livekit, meshCameraReport(checked));
            return checked;
        }));
        return this.choice;
    }
    preset(layer) {
        const Preset = this.lib.VideoPreset;
        return Preset
            ? new Preset(layer.width, layer.height, layer.bitrate, layer.fps)
            : { width: layer.width, height: layer.height, encoding: { maxBitrate: layer.bitrate, maxFramerate: layer.fps } };
    }
    person(participant) {
        const tracks = {};
        const paused = {};
        for (const publication of participant.trackPublications?.values?.() ?? []) {
            const source = kitSource(this.lib, publication.source);
            if (source && publication.track && !publication.isMuted) {
                tracks[source] = publication.track;
                paused[source] = publication.track.streamState === 'paused';
            }
        }
        return {
            identity: participant.identity,
            user: userOf(participant.identity),
            info: this.open(infoOf(participant.metadata), participant),
            camera: tracks.camera ?? null,
            microphone: tracks.microphone ?? null,
            screen: tracks.screen_share ?? null,
            screenAudio: tracks.screen_share_audio ?? null,
            speaking: !!participant.isSpeaking,
            publish: participant.permissions?.canPublish ?? true,
            cameraPaused: !!paused.camera,
            screenPaused: !!paused.screen_share,
            quality: qualityOf(participant.connectionQuality),
            reconnecting: false,
            stalled: this.stalls.of(participant.identity),
            micHeld: holdsMic(participant.permissions?.canPublish ?? true, participant.permissions?.canPublishSources),
        };
    }
    departed(participant, reason) {
        const identity = participant.identity;
        const ms = awayFor(reason, { onMesh: !!this.server && !!this.lib.isMeshServer?.(this.server), byeAt: this.byes.get(identity) });
        const person = this.person(participant);
        this.forgetAway(identity);
        this.readStalls();
        if (ms === 0) {
            this.listeners.fire('person_left', [{ ...person, stalled: null }], false);
            return;
        }
        const away = { ...person, camera: null, microphone: null, screen: null, screenAudio: null, speaking: false, cameraPaused: false, screenPaused: false, stalled: null, reconnecting: true };
        const expire = () => {
            const entry = this.away.get(identity);
            if (!entry || this.ended)
                return;
            const state = this.livekit.state;
            if (this.state === 'reconnecting' || state === 'reconnecting' || state === 'signalReconnecting') {
                entry.timer = setTimeout(expire, AWAY_MS);
                return;
            }
            this.away.delete(identity);
            if (this.livekit.remoteParticipants.get(identity))
                return;
            this.listeners.fire('person_left', [{ ...entry.person, reconnecting: false }], false);
        };
        this.away.set(identity, { person: away, timer: setTimeout(expire, ms) });
        this.listeners.fire('person_away', [away], false);
    }
    back(identity) {
        this.forgetAway(identity);
        this.byes.delete(identity);
    }
    forgetAway(identity) {
        const entry = this.away.get(identity);
        if (entry)
            clearTimeout(entry.timer);
        this.away.delete(identity);
    }
    received(payload, participant, topic) {
        if (topic === BYE_TOPIC) {
            if (!participant?.identity)
                return;
            this.byes.set(participant.identity, Date.now());
            const entry = this.away.get(participant.identity);
            if (entry && !this.livekit.remoteParticipants.get(participant.identity)) {
                this.forgetAway(participant.identity);
                this.listeners.fire('person_left', [{ ...entry.person, reconnecting: false }], false);
            }
            return;
        }
        if (topic !== ASK_TOPIC && topic !== ASK_ANSWER_TOPIC)
            return;
        let message;
        try {
            message = JSON.parse(new TextDecoder().decode(payload));
        }
        catch {
            return;
        }
        if (typeof message?.id !== 'string' || message.id === '')
            return;
        if (topic === ASK_TOPIC) {
            if (participant)
                return;
            const devices = (Array.isArray(message.devices) ? message.devices : []).filter((d) => d === 'camera' || d === 'microphone');
            if (devices.length === 0)
                return;
            const by = typeof message.by === 'string' && message.by.startsWith('user_') ? userOf(message.by) : callUserOf(message.by);
            this.listeners.fire('ask', [{ id: message.id, devices: [...new Set(devices)], by }], false);
            return;
        }
        if (!participant?.identity || !ASK_ANSWERS.includes(message.answer))
            return;
        this.listeners.fire('ask_answer', [{ id: message.id, answer: message.answer, from: userOf(participant.identity) }], false);
    }
    readStalls() {
        const streams = [];
        for (const participant of this.livekit.remoteParticipants.values()) {
            for (const publication of participant.trackPublications?.values?.() ?? []) {
                const source = kitSource(this.lib, publication.source);
                const kind = source === 'camera' ? 'camera' : source === 'microphone' ? 'microphone' : null;
                const track = publication.track;
                if (!kind || !track)
                    continue;
                streams.push({
                    who: participant.identity,
                    kind,
                    id: publication.trackSid,
                    expected: publication.isSubscribed !== false && !publication.isMuted && publication.isEnabled !== false && track.streamState !== 'paused',
                });
            }
        }
        const dry = this.livekit.meshSourcesDry ?? new Set();
        for (const who of this.stalls.read(streams, dry).keys()) {
            const participant = this.livekit.remoteParticipants.get(who);
            if (!participant)
                continue;
            const person = this.person(participant);
            this.listeners.fire('stalled', [person], false);
            this.listeners.fire('person', [person], false);
        }
    }
    open(info, participant) {
        if (!this.keys)
            return info;
        const missing = this.keys.missing(info);
        if (missing.length > 0) {
            void this.keys.ensure(missing).then(() => {
                if (!this.ended && this.keys.missing(info).length === 0 && this.livekit.remoteParticipants.get(participant.identity) === participant) {
                    this.listeners.fire('person', [this.person(participant)], false);
                }
            });
            return null;
        }
        const opened = this.keys.openJson(info);
        return opened === undefined ? null : opened;
    }
    setState(state) {
        if (this.ended || this.state === state)
            return;
        this.state = state;
        this.listeners.fire('state', [state], false);
    }
    finish(reason) {
        if (this.ended)
            return;
        const bye = reason === 'left' && this.state === 'connected' && typeof this.livekit.localParticipant?.publishData === 'function';
        this.ended = true;
        this.state = 'ended';
        for (const entry of this.away.values())
            clearTimeout(entry.timer);
        this.away.clear();
        this.stalls.clear();
        this.cameraWatch?.();
        this.cameraWatch = null;
        this.micWatch?.();
        this.micWatch = null;
        clearTimeout(this.applyNowTimer);
        this.local.stop();
        const disconnect = () => {
            try {
                this.livekit.disconnect(false);
            }
            catch {
            }
        };
        if (bye)
            this.closed = this.sayBye().then(disconnect);
        else
            disconnect();
        if (this.encryption)
            setTimeout(() => this.encryption.worker.terminate(), 1000);
        this.listeners.fire('state', ['ended'], false);
        this.listeners.fire('ended', [reason], false);
    }
    async sayBye() {
        let sent = false;
        const bye = Promise.resolve()
            .then(() => this.livekit.localParticipant.publishData(new TextEncoder().encode('1'), { reliable: true, topic: BYE_TOPIC }))
            .then(() => {
            sent = true;
        })
            .catch(() => { });
        await Promise.race([bye, new Promise((resolve) => setTimeout(resolve, 300))]);
        if (sent)
            await new Promise((resolve) => setTimeout(resolve, 200));
    }
}
