export const TEST_REGISTRY = 'wordplusLiveStreamTests';
export const TEST_CHAT_MAX = 200;
const TEST_TEXT_MAX = 500;
export const TEST_IDENTITY = 'local';
const NO_MEDIA = { camera: null, screen: null, audio: [], micMuted: true };
const sameMedia = (a, b) => a.camera === b.camera && a.screen === b.screen && a.micMuted === b.micMuted && a.audio.length === b.audio.length && a.audio.every((t, i) => t === b.audio[i]);
export class TestFeed {
    constructor(stream, host, startedAt) {
        this.stream = stream;
        this.host = host;
        this.startedAt = startedAt;
        this.endedAt = null;
        this.media = NO_MEDIA;
        this.chat = [];
        this.watching = 0;
        this.listeners = new Set();
        this.seq = 0;
    }
    listen(listener) {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }
    update(media) {
        if (this.endedAt !== null || sameMedia(media, this.media))
            return;
        this.media = { ...media, audio: [...media.audio] };
        this.tell({ type: 'change' });
    }
    end(at = Date.now()) {
        if (this.endedAt !== null)
            return;
        this.endedAt = at;
        this.media = NO_MEDIA;
        this.tell({ type: 'change' });
    }
    watch() {
        this.watching += 1;
        this.tell({ type: 'change' });
        let left = false;
        return () => {
            if (left)
                return;
            left = true;
            this.watching = Math.max(0, this.watching - 1);
            this.tell({ type: 'change' });
        };
    }
    say(text) {
        const said = String(text).trim().slice(0, TEST_TEXT_MAX);
        if (!said || this.endedAt !== null)
            return null;
        const at = Date.now();
        const message = { id: at + '-' + ++this.seq, from: { id: TEST_IDENTITY, name: this.host.name, avatar: this.host.avatar, role: 'host' }, text: said, at };
        this.chat = [...this.chat, message].slice(-TEST_CHAT_MAX);
        this.tell({ type: 'change' });
        return message;
    }
    react(kind) {
        if (this.endedAt === null && typeof kind === 'string' && kind)
            this.tell({ type: 'reaction', kind });
    }
    tell(event) {
        for (const listener of [...this.listeners]) {
            try {
                listener(event);
            }
            catch (e) {
                this.listeners.delete(listener);
            }
        }
    }
}
const registry = (scope, make) => {
    const found = scope[TEST_REGISTRY];
    if (found && typeof found === 'object')
        return found;
    if (!make)
        return null;
    const made = {};
    scope[TEST_REGISTRY] = made;
    return made;
};
export function publishTest(feed, scope = globalThis) {
    registry(scope, true)[feed.stream] = feed;
}
export function withdrawTest(feed, scope = globalThis) {
    const tests = registry(scope, false);
    if (tests && tests[feed.stream] === feed)
        delete tests[feed.stream];
}
export function openerTest(stream, scope = globalThis) {
    try {
        const opener = scope.opener;
        if (!opener || opener.closed)
            return null;
        const feed = registry(opener, false)?.[stream];
        return feed && typeof feed.listen === 'function' && typeof feed.watch === 'function' ? feed : null;
    }
    catch (e) {
        return null;
    }
}
export const TEST_CHANNEL = 'wplus-live-stream-test';
export function testChannel(listen, scope = globalThis) {
    const Channel = scope.BroadcastChannel;
    if (typeof Channel !== 'function')
        return null;
    let channel;
    try {
        channel = new Channel(TEST_CHANNEL);
    }
    catch (e) {
        return null;
    }
    channel.onmessage = (event) => {
        const word = event.data;
        if (word && (word.test === 'on' || word.test === 'off' || word.test === 'ask') && typeof word.stream === 'string')
            listen({ test: word.test, stream: word.stream });
    };
    return {
        say: (word) => {
            try {
                channel.postMessage(word);
            }
            catch (e) { }
        },
        close: () => channel.close()
    };
}
export class TestTrack {
    constructor(mediaStreamTrack, silent = false) {
        this.mediaStreamTrack = mediaStreamTrack;
        this.attached = new Set();
        this.sid = 'test-' + mediaStreamTrack.id;
        this.silent = silent && mediaStreamTrack.kind === 'audio';
    }
    get kind() {
        return this.mediaStreamTrack.kind;
    }
    attach(element) {
        this.attached.add(element);
        if (!this.silent)
            this.play(element);
        return element;
    }
    detach(element) {
        const elements = element ? [element] : [...this.attached];
        for (const e of elements) {
            this.attached.delete(e);
            e.srcObject = null;
        }
        return elements;
    }
    setSilent(silent) {
        if (this.mediaStreamTrack.kind !== 'audio' || silent === this.silent)
            return;
        this.silent = silent;
        for (const element of this.attached) {
            if (silent)
                element.srcObject = null;
            else
                this.play(element);
        }
    }
    play(element) {
        element.srcObject = new MediaStream([this.mediaStreamTrack]);
        void element.play?.()?.catch?.(() => { });
    }
}
