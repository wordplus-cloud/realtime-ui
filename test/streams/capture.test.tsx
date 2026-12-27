import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import type {Tile} from "@wordplus/realtime-client/streams";
import {
    Compositor, EasyStreamApp, fileName, frameFor, initialsOf, LocalRecorder, piecesOf, recordingType, screenshot, SoundMix, soundsOf, type StreamRecording
} from "../../src/components/streams/index.ts";
import {pictureOnly} from "../../src/components/capture/media-capture.ts";
import {mostOf} from "../../src/components/streams/local-capture.ts";
import {fakeClient} from "./fake.tsx";

// The stream on the host's own computer (local-capture.ts, capture.tsx): the stage drawn as viewers see it, a
// screenshot of it, and a recording saved on the computer, neither through the cloud.

// An administrator hosts, told what streams cost; `member` hosts too and is told nothing of it.
const host = { identity: 'u:1', role: 'host' as const, name: 'Host', chat: 'write' as const, mod: true, cost: true };
const member = { ...host, cost: false };
const live = { id: 's', state: 'live' as const, started_at: Date.now() - 60_000, ended_at: null };
const ended = { id: 's', state: 'ended' as const, started_at: Date.now() - 60_000, ended_at: Date.now() };
const flush = () => act( async () => {} );

// A picture's or a sound's media, as the browser gives it, and the room client's track around it.
const media = ( id : string, kind = 'video', settings : MediaTrackSettings = {} ) => (
    { id, kind, readyState: 'live', stop: vi.fn(), getSettings: () => settings } as unknown as MediaStreamTrack
);
const track = ( m : MediaStreamTrack ) => ( { mediaStreamTrack: m, attach: vi.fn(), detach: vi.fn() } ) as unknown as NonNullable<Tile['camera']>;
// A picture or a sound of a stream watched in chunks, as the client's chunk session gives it: played in an element, its
// browser track a name alone.
const inChunks = ( element : HTMLMediaElement | null ) => ( { sid: 'chunks-TR_V1', mediaStreamTrack: { id: 'chunks-TR_V1' }, element, attach: vi.fn(), detach: vi.fn() } ) as unknown as NonNullable<Tile['camera']>;
const tile = ( identity : string, patch : Partial<Tile> = {} ) : Tile => ( {
    identity, name: identity, avatar: null, role: 'guest', local: false, camera: track( media( identity + ':camera' ) ), screen: null, audio: [],
    micMuted: false, speaking: false, encoder: false, ...patch
} );
const grid = { mode: 'grid' as const, identity: null };
const frame = { w: 1280, h: 720 };

// The browser's parts a recording takes, stood in: a media stream (happy-dom's, which a video's srcObject takes alone,
// with the tracks given kept), a recorder of one type, a sound mixer, a canvas.
const DomStream = globalThis.MediaStream;
class FakeStream extends DomStream {
    readonly tracks : MediaStreamTrack[];
    constructor( tracks : MediaStreamTrack[] = [] ){
        super();
        this.tracks = tracks;
    }
    getVideoTracks(){ return this.tracks.filter( ( t ) => t.kind === 'video' ); }
    getAudioTracks(){ return this.tracks.filter( ( t ) => t.kind === 'audio' ); }
}

class FakeRecorder extends EventTarget {
    static made : FakeRecorder[] = [];
    static types = [ 'video/webm;codecs=vp9,opus' ];
    static isTypeSupported( type : string ){ return FakeRecorder.types.includes( type ); }
    state : 'inactive' | 'recording' = 'inactive';
    slice = 0;
    ondataavailable : ( ( e : { data : Blob } ) => void ) | null = null;
    onerror : ( () => void ) | null = null;
    constructor( readonly stream : FakeStream, readonly options : MediaRecorderOptions ){
        super();
        FakeRecorder.made.push( this );
    }
    start( slice : number ){ this.state = 'recording'; this.slice = slice; }
    piece( text : string ){ this.ondataavailable?.( { data: new Blob( [ text ] ) } ); }
    stop(){
        this.state = 'inactive';
        this.piece( 'last' );
        this.dispatchEvent( new Event( 'stop' ) );
    }
}

const mixed = media( 'mix', 'audio' );
class FakeContext {
    static made : FakeContext[] = [];
    // Whether it runs: from the start, once resume() has waited `later` ms, or never (held suspended by the browser).
    static starts : 'running' | 'later' | 'never' = 'running';
    static later = 100;
    readonly sources : Array<{ stream : FakeStream, connect : ReturnType<typeof vi.fn>, disconnect : ReturnType<typeof vi.fn> }> = [];
    closed = false;
    state : AudioContextState = FakeContext.starts === 'running' ? 'running' : 'suspended';
    private time = 0;
    // Its clock moves while it runs.
    get currentTime(){ return this.state === 'running' ? ( this.time += 0.01 ) : this.time; }
    readonly destination = { stream: new FakeStream( [ mixed ] ) };
    readonly constants : Array<{ offset : { value : number }, connect : ReturnType<typeof vi.fn>, disconnect : ReturnType<typeof vi.fn>, start : ReturnType<typeof vi.fn> }> = [];
    constructor(){ FakeContext.made.push( this ); }
    createMediaStreamDestination(){ return this.destination; }
    createConstantSource(){
        const node = { offset: { value: 1 }, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn() };
        this.constants.push( node );
        return node;
    }
    createMediaStreamSource( stream : FakeStream ){
        const node = { stream, connect: vi.fn(), disconnect: vi.fn() };
        this.sources.push( node );
        return node;
    }
    async resume(){
        if( FakeContext.starts === 'later' ) setTimeout( () => { if( ! this.closed ) this.state = 'running'; }, FakeContext.later );
    }
    async close(){ this.closed = true; this.state = 'closed'; }
}

// A canvas whose drawing is kept: what was drawn where, and the texts.
function fakeCanvas(){
    const drawn : Array<{ source : unknown, x : number, y : number, w : number, h : number }> = [];
    const texts : string[] = [];
    const context = {
        fillStyle: '', font: '', textAlign: '', textBaseline: '', shadowColor: '', shadowBlur: 0, shadowOffsetY: 0, globalAlpha: 1,
        save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), arc: vi.fn(), fill: vi.fn(), clip: vi.fn(), fillRect: vi.fn(),
        scale: vi.fn(), setTransform: vi.fn(),
        drawImage: ( source : unknown, x : number, y : number, w : number, h : number ) => { drawn.push( { source, x, y, w, h } ); },
        fillText: ( text : string ) => { texts.push( text ); },
        measureText: ( text : string ) => ( { width: text.length * 7 } )
    };
    const picture = media( 'canvas', 'video' );
    const canvas = {
        width: 0, height: 0,
        getContext: () => context,
        captureStream: vi.fn( () => new FakeStream( [ picture ] ) ),
        toBlob: ( done : ( blob : Blob | null ) => void ) => done( new Blob( [ 'png' ], { type: 'image/png' } ) )
    };
    return { canvas: canvas as unknown as HTMLCanvasElement, context, drawn, texts, picture };
}

// Video elements that play at once, at `size`.
function playingVideos( size = { width: 1280, height: 720 } ){
    const proto = HTMLMediaElement.prototype;
    const video = HTMLVideoElement.prototype;
    const kept = [ [ proto, 'readyState' ], [ video, 'videoWidth' ], [ video, 'videoHeight' ], [ proto, 'play' ] ] as const;
    const had = kept.map( ( [ target, key ] ) => Object.getOwnPropertyDescriptor( target, key ) );
    Object.defineProperty( proto, 'readyState', { configurable: true, get: () => 4 } );
    Object.defineProperty( video, 'videoWidth', { configurable: true, get: () => size.width } );
    Object.defineProperty( video, 'videoHeight', { configurable: true, get: () => size.height } );
    Object.defineProperty( proto, 'play', { configurable: true, value: () => Promise.resolve() } );
    return () => kept.forEach( ( [ target, key ], i ) => {
        if( had[i] ) Object.defineProperty( target, key, had[i]! );
        else delete ( target as unknown as Record<string, unknown> )[ key ];
    } );
}

beforeEach( () => {
    window.localStorage.clear();
    FakeRecorder.made = [];
    FakeRecorder.types = [ 'video/webm;codecs=vp9,opus' ];
    FakeContext.made = [];
    FakeContext.starts = 'running';
    FakeContext.later = 100;
    vi.stubGlobal( 'MediaStream', FakeStream );
    vi.stubGlobal( 'MediaRecorder', FakeRecorder );
    vi.stubGlobal( 'AudioContext', FakeContext );
    ( HTMLCanvasElement.prototype as unknown as { captureStream : unknown } ).captureStream = function(){ return new FakeStream( [ media( 'canvas' ) ] ); };
} );
afterEach( () => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete ( HTMLCanvasElement.prototype as unknown as { captureStream? : unknown } ).captureStream;
} );

describe( 'the stage on a frame', () => {
    it( 'lays out a grid as the player does: one alone and whole, two side by side, then two columns of rows, names once there are two', () => {
        const [ one ] = piecesOf( [ tile( 'a' ) ], grid, frame );
        expect( one ).toMatchObject( { x: 0, y: 0, w: 1280, h: 720, contain: true, named: false, screen: false } );

        const two = piecesOf( [ tile( 'a' ), tile( 'b' ) ], grid, frame );
        expect( two.map( ( p ) => [ p.x, p.y, p.w, p.h, p.contain, p.named ] ) ).toEqual( [ [ 0, 0, 638, 720, false, true ], [ 642, 0, 638, 720, false, true ] ] );

        const three = piecesOf( [ tile( 'a' ), tile( 'b' ), tile( 'c' ) ], grid, frame );
        expect( three.map( ( p ) => [ p.x, p.y, p.w, p.h ] ) ).toEqual( [ [ 0, 0, 638, 358 ], [ 642, 0, 638, 358 ], [ 0, 362, 638, 358 ] ] );

        // The site showing no names; an encoder's picture whole beside a camera.
        expect( piecesOf( [ tile( 'a' ), tile( 'b' ) ], grid, frame, { names: false } ).some( ( p ) => p.named ) ).toBe( false );
        expect( piecesOf( [ tile( 'a', { encoder: true } ), tile( 'b' ) ], grid, frame ).map( ( p ) => p.contain ) ).toEqual( [ true, false ] );
        expect( piecesOf( [], grid, frame ) ).toEqual( [] );
    } );

    it( 'puts the one who spoke last large beside a strip of the others, and the one in the spotlight alone', () => {
        const people = [ tile( 'a' ), tile( 'b' ), tile( 'c' ) ];
        const speaker = piecesOf( people, { mode: 'speaker', identity: null }, frame, { speaker: 'b' } );
        expect( speaker.map( ( p ) => [ p.tile.identity, p.x, p.y, p.w, p.h, p.named ] ) ).toEqual( [
            [ 'b', 0, 0, 994, 720, true ], [ 'a', 998, 200, 282, 158, true ], [ 'c', 998, 362, 282, 158, true ]
        ] );
        // Nobody spoke yet: the first.
        expect( piecesOf( people, { mode: 'speaker', identity: null }, frame )[0]!.tile.identity ).toBe( 'a' );

        const shared = media( 'c:screen' );
        const spotlit = piecesOf( [ ...people.slice( 0, 2 ), tile( 'c', { screen: track( shared ) } ) ], { mode: 'spotlight', identity: 'c' }, frame );
        expect( spotlit ).toHaveLength( 1 );
        expect( spotlit[0] ).toMatchObject( { screen: true, contain: true, named: false, w: 1280, h: 720 } );
    } );

    it( 'shows a shared screen whole with its sharer\'s camera in a corner, where the host put it, or large beside the cameras of the others', () => {
        const sharer = tile( 'a', { screen: track( media( 'a:screen' ) ) } );
        const [ screenPiece, corner ] = piecesOf( [ sharer ], grid, frame );
        expect( screenPiece ).toMatchObject( { screen: true, contain: true, w: 1280, h: 720 } );
        expect( corner ).toMatchObject( { corner: true, screen: false, x: 984, y: 548, w: 282, h: 158, named: false } );
        // Left where the logo takes the bottom right, and where the host moved it.
        expect( piecesOf( [ sharer ], grid, frame, { cornerSide: 'left' } )[1] ).toMatchObject( { x: 14, y: 548 } );
        expect( piecesOf( [ sharer ], { ...grid, corner: { x: 0, y: 0 } }, frame )[1] ).toMatchObject( { x: 0, y: 0 } );
        // The screen alone, its sharer without a camera.
        expect( piecesOf( [ { ...sharer, camera: null } ], grid, frame ) ).toHaveLength( 1 );

        const beside = piecesOf( [ sharer, tile( 'b' ) ], grid, frame );
        expect( beside.map( ( p ) => [ p.tile.identity, p.screen, p.x, p.w ] ) ).toEqual( [ [ 'a', true, 0, 994 ], [ 'a', false, 998, 282 ], [ 'b', false, 998, 282 ] ] );
        expect( beside[0]!.named ).toBe( false );
        expect( beside[2]!.named ).toBe( true );
    } );

    it( 'takes the shape of the one picture alone, no bigger than what the stream sends, and 16:9 for several', () => {
        expect( frameFor( null, 1080 ) ).toEqual( { w: 1920, h: 1080 } );
        expect( frameFor( null, 720 ) ).toEqual( { w: 1280, h: 720 } );
        expect( frameFor( { w: 2560, h: 1440 }, 1080 ) ).toEqual( { w: 1920, h: 1080 } );
        expect( frameFor( { w: 1080, h: 1920 }, 720 ) ).toEqual( { w: 720, h: 1280 } );
        expect( frameFor( { w: 640, h: 480 }, 1080 ) ).toEqual( { w: 640, h: 480 } );
        // Odd sizes made even, as video takes them.
        expect( frameFor( { w: 641, h: 361 }, 1080 ) ).toEqual( { w: 642, h: 362 } );
    } );

    it( 'records no bigger than the camera sends, Ultra HD included, or than OBS may send, Full HD at most', () => {
        const at = ( state : object ) => mostOf( fakeClient( state ).client.getState() );
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_x' };
        expect( [ at( {} ), at( { sendQuality: '1080p' } ), at( { sendQuality: '1440p' } ), at( { sendQuality: '2160p' } ) ] ).toEqual( [ 720, 1080, 1440, 2160 ] );
        // From OBS, the best the site allows within Full HD, whatever is chosen.
        expect( at( { encoder, sendQuality: '1080p', topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' } } ) ).toBe( 1080 );
        expect( at( { encoder, sendQuality: '720p', topQuality: '1080p', allowed: { quality: '1080p', detail: 'standard' } } ) ).toBe( 1080 );
        expect( at( { encoder, sendQuality: '720p', sendDetail: 'high', allowed: { quality: '1440p', detail: 'high' } } ) ).toBe( 1080 );
        expect( at( { encoder, sendQuality: '720p', topQuality: '720p', allowed: { quality: '720p', detail: 'high' } } ) ).toBe( 720 );
        // Where nothing is said of what may be chosen, the best the cloud takes.
        expect( [ at( { encoder } ), at( { encoder, topQuality: '1080p' } ) ] ).toEqual( [ 720, 1080 ] );
        expect( frameFor( null, at( { sendQuality: '1440p' } ) ) ).toEqual( { w: 2560, h: 1440 } );
    } );

    it( 'names a file by the title of the stream, the day and the time, with nothing a file system refuses', () => {
        const at = new Date( 2026, 11, 11, 8, 5, 3 );
        expect( fileName( 'My show: part 1/2', at, 'mp4' ) ).toBe( 'My show part 1 2 2026-12-11 08-05-03.mp4' );
        expect( fileName( '   ', at, 'png' ) ).toBe( 'Live stream 2026-12-11 08-05-03.png' );
        expect( fileName( undefined, at, 'webm' ) ).toBe( 'Live stream 2026-12-11 08-05-03.webm' );
        expect( initialsOf( 'Maya Johnson Smith' ) ).toBe( 'MJ' );
        expect( initialsOf( '' ) ).toBe( '?' );
    } );

    it( 'records MP4 where the browser does, WebM otherwise, and nothing where it cannot record a canvas', () => {
        const recorder = ( ...types : string[] ) => ( { isTypeSupported: ( t : string ) => types.includes( t ) } ) as unknown as typeof MediaRecorder;
        expect( recordingType( recorder( 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm' ) ) ).toEqual( { mime: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' } );
        expect( recordingType( recorder( 'video/webm;codecs=vp8,opus' ) ) ).toEqual( { mime: 'video/webm;codecs=vp8,opus', extension: 'webm' } );
        expect( recordingType( recorder() ) ).toBeNull();
        // A browser with no MediaRecorder at all.
        vi.stubGlobal( 'MediaRecorder', undefined );
        expect( recordingType() ).toBeNull();
        ( HTMLCanvasElement.prototype as unknown as { captureStream? : unknown } ).captureStream = undefined;
        expect( recordingType( recorder( 'video/webm' ) ) ).toBeNull();
    } );
} );

describe( 'drawing the stage', () => {
    it( 'draws each picture as it goes out, whole or filling its tile and never mirrored, a person without one by their initials, and names', () => {
        const restore = playingVideos( { width: 640, height: 480 } );
        try {
            const { canvas, drawn, texts } = fakeCanvas();
            Object.assign( canvas, { width: 1280, height: 720 } );
            const compositor = new Compositor( canvas );
            const { client } = fakeClient( { tiles: [ tile( 'a', { local: true, name: 'Host' } ) ] } );

            // The host alone: whole in the frame, as wide as 4:3 takes, at its own size (no mirror's negative width).
            compositor.draw( client.getState(), {} );
            expect( drawn ).toHaveLength( 1 );
            expect( drawn[0] ).toMatchObject( { x: 160, y: 0, w: 960, h: 720 } );
            expect( texts ).toEqual( [] );

            // With a guest whose camera is off: the host fills their tile, the guest is their initials, both named.
            drawn.length = 0;
            client.getState().tiles.push( tile( 'b', { name: 'Maya Johnson', camera: null } ) );
            compositor.draw( client.getState(), {} );
            expect( drawn ).toHaveLength( 1 );
            expect( drawn[0]!.w ).toBeGreaterThan( 638 );
            expect( texts ).toEqual( [ 'Host', 'MJ', 'Maya Johnson' ] );
            expect( compositor.pictureSize( client.getState() ) ).toBeNull();
            compositor.stop();
        } finally {
            restore();
        }
    } );
} );

describe( 'the sound of a recording', () => {
    it( 'mixes what the host sends with everyone else on the stage, following them as they come and go, on one track', () => {
        const mix = new SoundMix( FakeContext as unknown as typeof AudioContext );
        const context = FakeContext.made[0]!;
        expect( mix.track ).toBe( mixed );

        const own = media( 'mic', 'audio' );
        const guest = media( 'guest', 'audio' );
        const { client } = fakeClient( { tiles: [ tile( 'b', { audio: [ track( guest ) ] } ) ] } );
        Object.assign( client, { sendingSound: () => [ own ] } );
        const sounds = soundsOf( client as never, client.getState() );
        expect( sounds ).toEqual( [ own, guest ] );

        mix.follow( sounds );
        expect( context.sources.map( ( s ) => s.stream.tracks[0] ) ).toEqual( [ own, guest ] );
        expect( context.sources.every( ( s ) => s.connect.mock.calls.length === 1 ) ).toBe( true );

        // The guest gone: theirs let go, the host's kept as it was.
        mix.follow( [ own ] );
        expect( context.sources[1]!.disconnect ).toHaveBeenCalled();
        expect( context.sources[0]!.disconnect ).not.toHaveBeenCalled();
        mix.follow( [ own ] );
        expect( context.sources ).toHaveLength( 2 );

        mix.stop();
        expect( context.closed ).toBe( true );
    } );

    it( 'carries silence while nobody is heard: a source of it plays into the track from the start, so the picture is never held for sound', () => {
        const mix = new SoundMix( FakeContext as unknown as typeof AudioContext );
        const context = FakeContext.made.at( -1 )!;
        expect( context.constants ).toHaveLength( 1 );
        const silence = context.constants[0]!;
        expect( silence.offset.value ).toBe( 0 );
        expect( silence.connect ).toHaveBeenCalledWith( context.destination );
        expect( silence.start ).toHaveBeenCalled();

        // Everyone heard leaves, and the silence still plays.
        mix.follow( [ media( 'mic', 'audio' ) ] );
        mix.follow( [] );
        expect( silence.disconnect ).not.toHaveBeenCalled();

        mix.stop();
        expect( silence.disconnect ).toHaveBeenCalled();
    } );
} );

describe( 'a recording on the host\'s computer', () => {
    let restore = () => {};
    beforeEach( () => { restore = playingVideos(); } );
    afterEach( () => restore() );

    const recording = ( patch : Record<string, unknown> = {} ) => {
        const made = fakeClient( { you: host, stream: live, tiles: [ tile( 'u:1', { local: true } ) ] } );
        const holdPictures = vi.fn();
        Object.assign( made.client, { holdPictures, sendingSound: () => [ media( 'mic', 'audio' ) ] } );
        const download = vi.fn();
        const { canvas } = fakeCanvas();
        const recorder = new LocalRecorder( made.asClient, { download, savePicker: null, canvas: () => canvas, now: () => new Date( 2026, 11, 11, 9, 0, 0 ).getTime(), ...patch } );
        return { ...made, recorder, holdPictures, download, canvas };
    };

    it( 'records the stage and its sounds until stopped, holding the pictures while hidden, and downloads the file', async () => {
        const { recorder, holdPictures, download, canvas } = recording();
        await recorder.start( 'Morning show' );
        expect( recorder.getState() ).toMatchObject( { state: 'on', error: null } );
        const made = FakeRecorder.made[0]!;
        expect( made.options ).toMatchObject( { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 5_000_000 } );
        expect( made.slice ).toBe( 1000 );
        // The canvas's picture and the mixed sound.
        expect( made.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'canvas', 'mix' ] );
        expect( canvas.captureStream ).toHaveBeenCalledWith( 30 );
        // A stream at 720p is recorded at 720p.
        expect( [ canvas.width, canvas.height ] ).toEqual( [ 1280, 720 ] );
        expect( holdPictures ).toHaveBeenLastCalledWith( true );
        // Closing the page asks first while it records, the file not saved yet.
        const leaving = () => {
            const event = new Event( 'beforeunload', { cancelable: true } );
            window.dispatchEvent( event );
            return event.defaultPrevented;
        };
        expect( leaving() ).toBe( true );

        made.piece( 'one' );
        await recorder.stop();
        expect( leaving() ).toBe( false );
        expect( holdPictures ).toHaveBeenLastCalledWith( false );
        expect( download ).toHaveBeenCalledTimes( 1 );
        const [ blob, name ] = download.mock.calls[0]!;
        expect( name ).toBe( 'Morning show 2026-12-11 09-00-00.webm' );
        expect( await ( blob as Blob ).text() ).toBe( 'onelast' );
        expect( ( blob as Blob ).type ).toBe( 'video/webm' );
        expect( recorder.getState() ).toMatchObject( { state: 'off', saved: name, error: null } );
    } );

    it( 'takes a studio that watches in chunks to the room first, and records what comes there from its first frame', async () => {
        const { recorder, holdPictures, update } = recording();
        update( { chunks: true, tiles: [ tile( 'u:2', { camera: inChunks( document.createElement( 'video' ) ), audio: [ inChunks( document.createElement( 'audio' ) ) ] } ) ] } );
        const started = recorder.start( 'Morning show' );
        await vi.waitFor( () => expect( holdPictures ).toHaveBeenCalledWith( true ) );
        // the chunks gone, the room not joined yet
        update( { chunks: false, tiles: [] } );
        await new Promise( ( resolve ) => setTimeout( resolve, 120 ) );
        expect( FakeRecorder.made ).toEqual( [] );
        update( { tiles: [ tile( 'u:2', { audio: [ track( media( 'their mic', 'audio' ) ) ] } ) ] } );
        await started;
        expect( recorder.getState() ).toMatchObject( { state: 'on', error: null } );
        expect( FakeContext.made[0]!.sources.map( ( s ) => s.stream.tracks[0]!.id ) ).toEqual( [ 'mic', 'their mic' ] );
        await recorder.stop();
        expect( holdPictures ).toHaveBeenLastCalledWith( false );
    } );

    it( 'lets such a studio go back to the chunks where the stream ends before it recorded', async () => {
        const { recorder, holdPictures, update } = recording();
        update( { chunks: true, tiles: [ tile( 'u:2', { camera: inChunks( document.createElement( 'video' ) ) } ) ] } );
        const started = recorder.start( 'Morning show' );
        await vi.waitFor( () => expect( holdPictures ).toHaveBeenCalledWith( true ) );
        update( { chunks: false, tiles: [], stream: ended } );
        await started;
        expect( FakeRecorder.made ).toEqual( [] );
        expect( recorder.getState().state ).toBe( 'off' );
        expect( holdPictures ).toHaveBeenLastCalledWith( false );
    } );

    it( 'saves itself as the stream ends', async () => {
        const { recorder, update, download } = recording();
        await recorder.start();
        update( { stream: ended } );
        await vi.waitFor( () => expect( download ).toHaveBeenCalledTimes( 1 ) );
        expect( recorder.getState().state ).toBe( 'off' );
    } );

    it( 'writes into the file the host picked as it records, and starts nothing when the host closes the question', async () => {
        const written : string[] = [];
        const file = { write: vi.fn( async ( b : Blob ) => { written.push( await b.text() ); } ), close: vi.fn( async () => {} ), abort: vi.fn( async () => {} ) };
        const savePicker = vi.fn( async () => ( { createWritable: async () => file } ) );
        FakeRecorder.types = [ 'video/mp4;codecs=avc1.640028,mp4a.40.2' ];
        const { recorder, download } = recording( { savePicker } );

        await recorder.start( 'Show' );
        expect( savePicker ).toHaveBeenCalledWith( { suggestedName: 'Show 2026-12-11 09-00-00.mp4', types: [ { description: 'Video', accept: { 'video/mp4': [ '.mp4' ] } } ] } );
        FakeRecorder.made[0]!.piece( 'a' );
        await vi.waitFor( () => expect( written ).toEqual( [ 'a' ] ) );
        await recorder.stop();
        expect( written ).toEqual( [ 'a', 'last' ] );
        expect( file.close ).toHaveBeenCalledTimes( 1 );
        expect( download ).not.toHaveBeenCalled();

        const closed = recording( { savePicker: vi.fn( async () => { throw Object.assign( new Error( 'no' ), { name: 'AbortError' } ); } ) } );
        await closed.recorder.start();
        expect( closed.recorder.getState() ).toMatchObject( { state: 'off', error: null } );
        expect( FakeRecorder.made ).toHaveLength( 1 );
    } );

    it( 'says the file could not be written, and keeps what it has', async () => {
        const file = { write: vi.fn( async () => { throw new Error( 'disk full' ); } ), close: vi.fn( async () => {} ), abort: vi.fn( async () => {} ) };
        const { recorder } = recording( { savePicker: async () => ( { createWritable: async () => file } ) } );
        await recorder.start();
        FakeRecorder.made[0]!.piece( 'a' );
        await vi.waitFor( () => expect( recorder.getState().state ).toBe( 'off' ) );
        expect( recorder.getState().error ).toBe( 'Recording stopped early. What was recorded until then is saved.' );
        expect( file.close ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'starts nothing once the stream is no longer live', async () => {
        const { recorder, update } = recording();
        update( { stream: ended } );
        await recorder.start();
        expect( recorder.getState() ).toMatchObject( { state: 'off', error: null } );
        expect( FakeRecorder.made ).toHaveLength( 0 );
    } );

    // Sound the browser never starts would hold the picture back for good (Chrome's MP4 recorder kept about a second
    // of it, and no sound track): the picture is recorded alone, and the host told.
    it( 'records the picture alone where the browser holds the sound suspended, and says so until it is saved', async () => {
        FakeContext.starts = 'never';
        FakeRecorder.types = [ 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9' ];
        const { recorder, download } = recording( { soundWait: 100 } );
        await recorder.start( 'Show' );
        expect( recorder.getState() ).toMatchObject( { state: 'on', error: null, notice: 'Recording without sound: the browser did not start sound on this page.' } );
        const made = FakeRecorder.made[0]!;
        expect( made.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'canvas' ] );
        expect( made.options.mimeType ).toBe( 'video/webm;codecs=vp9' );
        expect( made.options.audioBitsPerSecond ).toBeUndefined();
        expect( FakeContext.made[0]!.closed ).toBe( true );

        await recorder.stop();
        expect( download ).toHaveBeenCalledTimes( 1 );
        expect( recorder.getState() ).toMatchObject( { state: 'off', saved: 'Show 2026-12-11 09-00-00.webm', error: null, notice: null } );
    } );

    it( 'records with sound once it starts within the wait', async () => {
        FakeContext.starts = 'later';
        const { recorder } = recording( { soundWait: 2000 } );
        await recorder.start();
        expect( recorder.getState() ).toMatchObject( { state: 'on', notice: null } );
        expect( FakeRecorder.made[0]!.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'canvas', 'mix' ] );
        expect( FakeContext.made[0]!.closed ).toBe( false );
        await recorder.stop();
    } );

    // Firefox took a second to start its sound with a microphone open: past 1.5 s, the old wait, the recording lost it.
    it( 'waits for a sound slow to start as long as Firefox may take, and records it', async () => {
        FakeContext.starts = 'later';
        FakeContext.later = 1700;
        const { recorder } = recording();
        await recorder.start();
        expect( recorder.getState() ).toMatchObject( { state: 'on', notice: null } );
        expect( FakeRecorder.made[0]!.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'canvas', 'mix' ] );
        await recorder.stop();
    } );

    it( 'starts its sound in the press, before the question of where to save, and lets it go when the question is closed', async () => {
        let answer! : () => void;
        const savePicker = vi.fn( () => new Promise<never>( ( _, reject ) => {
            answer = () => reject( Object.assign( new Error( 'no' ), { name: 'AbortError' } ) );
        } ) );
        const { recorder } = recording( { savePicker } );
        const starting = recorder.start();
        expect( FakeContext.made ).toHaveLength( 1 );
        expect( FakeContext.made[0]!.closed ).toBe( false );
        answer();
        await starting;
        expect( FakeContext.made[0]!.closed ).toBe( true );
        expect( recorder.getState() ).toMatchObject( { state: 'off', error: null } );
    } );

    it( 'saves nothing and says nothing when the stream ends while it waits for the sound', async () => {
        FakeContext.starts = 'never';
        const { recorder, update, download } = recording( { soundWait: 300 } );
        const starting = recorder.start();
        await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );
        update( { stream: ended } );
        await starting;
        expect( recorder.getState() ).toMatchObject( { state: 'off', error: null, notice: null } );
        expect( FakeRecorder.made ).toHaveLength( 0 );
        expect( download ).not.toHaveBeenCalled();
    } );
} );

describe( 'the picture without its sound', () => {
    it( 'is recorded as the same type without the sound\'s codec, where the browser records that', () => {
        const all = [ 'video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8' ];
        const Recorder = { isTypeSupported: ( type : string ) => all.includes( type ) } as unknown as typeof MediaRecorder;
        expect( pictureOnly( 'video/mp4;codecs=avc1.640028,mp4a.40.2', Recorder ) ).toBe( 'video/mp4;codecs=avc1.640028' );
        expect( pictureOnly( 'video/mp4;codecs=avc1,mp4a.40.2', Recorder ) ).toBe( 'video/mp4;codecs=avc1' );
        expect( pictureOnly( 'video/webm;codecs=vp9,opus', Recorder ) ).toBe( 'video/webm;codecs=vp9' );
        expect( pictureOnly( 'video/webm;codecs=vp8,opus', Recorder ) ).toBe( 'video/webm;codecs=vp8' );
        // No codec named, or the picture's own codec alone not taken: the type as it was.
        expect( pictureOnly( 'video/mp4', Recorder ) ).toBe( 'video/mp4' );
        expect( pictureOnly( 'video/webm', Recorder ) ).toBe( 'video/webm' );
        const none = { isTypeSupported: () => false } as unknown as typeof MediaRecorder;
        expect( pictureOnly( 'video/webm;codecs=vp9,opus', none ) ).toBe( 'video/webm;codecs=vp9,opus' );
    } );
} );

describe( 'a screenshot', () => {
    it( 'saves the stage as a PNG at the size of the one picture on it', async () => {
        const restore = playingVideos( { width: 1920, height: 1080 } );
        try {
            const { client, asClient } = fakeClient( { you: host, stream: live, tiles: [ tile( 'u:1', { local: true } ) ] } );
            void client;
            const { canvas, drawn } = fakeCanvas();
            const download = vi.fn();
            const name = await screenshot( asClient, {}, 'Show', { canvas: () => canvas, download, now: () => new Date( 2026, 11, 11, 9, 0, 0 ).getTime() } );
            expect( name ).toBe( 'Show 2026-12-11 09-00-00.png' );
            expect( [ canvas.width, canvas.height ] ).toEqual( [ 1920, 1080 ] );
            expect( drawn.at( -1 ) ).toMatchObject( { x: 0, y: 0, w: 1920, h: 1080 } );
            expect( download.mock.calls[0]![1] ).toBe( name );
            expect( ( download.mock.calls[0]![0] as Blob ).type ).toBe( 'image/png' );
        } finally {
            restore();
        }
    } );

    it( 'takes the frame of a stream watched in chunks from the video that plays it, and leaves that video playing', async () => {
        const restore = playingVideos( { width: 1280, height: 720 } );
        try {
            const video = document.createElement( 'video' );
            const pause = vi.spyOn( video, 'pause' );
            const { asClient } = fakeClient( { you: host, stream: live, chunks: true, tiles: [ tile( 'u:2', { camera: inChunks( video ) } ) ] } );
            const { canvas, drawn, texts } = fakeCanvas();
            await screenshot( asClient, {}, 'Show', { canvas: () => canvas, download: vi.fn(), now: () => Date.now() } );
            expect( [ canvas.width, canvas.height ] ).toEqual( [ 1280, 720 ] );
            expect( drawn.at( -1 ) ).toMatchObject( { source: video, x: 0, y: 0, w: 1280, h: 720 } );
            expect( texts ).toEqual( [] );
            expect( pause ).not.toHaveBeenCalled();
        } finally {
            restore();
        }
    } );
} );

describe( 'the studio', () => {
    const studio = () => fakeClient( { you: host, stream: live, devices: { camera: true, microphone: true }, tiles: [ tile( 'u:1', { local: true } ) ] } );
    // The site's recording, as the page hands it over, for a host who may start it.
    const siteRecording = ( patch : Partial<StreamRecording> = {} ) : StreamRecording => (
        { state: 'off', can: true, watch: 'everyone', start: vi.fn( async () => {} ), stop: vi.fn( async () => {} ), ...patch }
    );
    // The confirm the site's recording asks, answered yes.
    const confirmYes = async () => {
        const buttons = document.querySelectorAll<HTMLButtonElement>( '.wplus-live-stream-dialog button' );
        await act( async () => { fireEvent.click( buttons[ buttons.length - 1 ]! ); } );
    };
    // A downloaded file's name, kept instead of saved.
    const downloads = () => {
        const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = vi.fn( () => 'blob:recording' );
        URL.revokeObjectURL = vi.fn();
        const clicked : string[] = [];
        const click = vi.spyOn( HTMLAnchorElement.prototype, 'click' ).mockImplementation( function( this : HTMLAnchorElement ){ clicked.push( this.download ); } );
        return { clicked, restore: () => {
            click.mockRestore();
            URL.createObjectURL = urls.create;
            URL.revokeObjectURL = urls.revoke;
        } };
    };
    // The buttons along the studio's bar, by their names.
    const bar = () => [ ...document.querySelectorAll<HTMLElement>( '.wplus-live-stream-studio__bar button' ) ].map( ( b ) => b.getAttribute( 'aria-label' ) ?? b.textContent ?? '' );

    let restore = () => {};
    beforeEach( () => { restore = playingVideos(); } );
    afterEach( () => restore() );

    it( 'offers one Record where the site records too, opening the two, and Screenshot over the picture, not in the bar', async () => {
        const files = downloads();
        try {
            const { asClient, update } = studio();
            const { rerender } = render( <EasyStreamApp client={ asClient } recording={ siteRecording() } /> );
            await flush();
            // Screenshot is the picture's, beside its full screen.
            expect( document.querySelector( '.wplus-live-stream-bar' )?.contains( screen.getByRole( 'button', { name: 'Screenshot' } ) ) ).toBe( true );
            expect( bar().filter( ( name ) => /Record|Screenshot/.test( name ) ) ).toEqual( [ 'Record' ] );

            // On the site: asked first, then the page starts it.
            const record = screen.getByRole( 'button', { name: 'Record' } );
            expect( record.getAttribute( 'aria-haspopup' ) ).toBe( 'menu' );
            await act( async () => { fireEvent.click( record ); } );
            expect( screen.getByRole( 'menuitem', { name: /^Record on the site/ } ).textContent ).toContain( 'It takes 10 credits a minute.' );
            expect( screen.getByRole( 'menuitem', { name: /^Record to computer/ } ).textContent ).toContain( 'It takes no credits.' );
            // A transcript takes as much again, so the menu says both together.
            rerender( <EasyStreamApp client={ asClient } recording={ siteRecording( { transcript: true } ) } /> );
            expect( screen.getByRole( 'menuitem', { name: /^Record on the site/ } ).textContent ).toContain( 'It takes 20 credits a minute.' );
            rerender( <EasyStreamApp client={ asClient } recording={ siteRecording() } /> );
            // A host who is no administrator reads where each is kept, and nothing of credits.
            await act( async () => { update( { you: member } ); } );
            expect( screen.getByRole( 'menuitem', { name: /^Record on the site/ } ).textContent ).toMatch( /Kept on the site\.$/ );
            expect( screen.getByRole( 'menuitem', { name: /^Record to computer/ } ).textContent ).toMatch( /Saved as a file on this computer\.$/ );
            await act( async () => { update( { you: host } ); } );
            await act( async () => { fireEvent.click( screen.getByRole( 'menuitem', { name: /^Record on the site/ } ) ); } );
            expect( screen.getByText( 'Start recording?' ) ).toBeTruthy();
            await confirmYes();

            // The site records, and this computer then too, each with its REC among the figures.
            const site = siteRecording( { state: 'on', since: Math.floor( Date.now() / 1000 ) - 5 } );
            rerender( <EasyStreamApp client={ asClient } recording={ site } /> );
            await flush();
            await act( async () => { fireEvent.click( screen.getByRole( 'button', { name: 'Record' } ) ); } );
            expect( screen.getByRole( 'menuitem', { name: 'Stop recording on the site' } ) ).toBeTruthy();
            await act( async () => { fireEvent.click( screen.getByRole( 'menuitem', { name: /^Record to computer/ } ) ); } );
            await flush();
            const chip = await screen.findByRole( 'button', { name: /^Recording to this computer, 0:0\d\. Stop recording$/ } );
            expect( chip.closest( '.wplus-live-stream-studio__status' ) ).toBeTruthy();
            expect( document.querySelectorAll( '.wplus-live-stream-studio__status .wplus-live-stream-chip--rec' ) ).toHaveLength( 2 );
            // The bar keeps one Record, red while either records.
            expect( bar().filter( ( name ) => /Record/.test( name ) ) ).toEqual( [ 'Record' ] );
            expect( document.querySelector( '.wplus-live-stream-studio__record-menu--on' ) ).toBeTruthy();

            // Stopped from its menu: saved, and said where.
            await act( async () => { fireEvent.click( screen.getByRole( 'button', { name: 'Record' } ) ); } );
            await act( async () => { fireEvent.click( screen.getByRole( 'menuitem', { name: 'Stop recording to this computer' } ) ); } );
            await flush();
            expect( files.clicked ).toHaveLength( 1 );
            expect( files.clicked[0] ).toMatch( /^Live stream \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.webm$/ );
            expect( document.querySelector( '.wplus-live-stream-studio__capture-note' )?.textContent ).toContain( 'Your recording is saved on this computer as ' + files.clicked[0] );
            expect( screen.queryByRole( 'button', { name: /^Recording to this computer/ } ) ).toBeNull();
            await act( async () => { fireEvent.click( screen.getByRole( 'button', { name: 'Close' } ) ); } );
            expect( document.querySelector( '.wplus-live-stream-studio__capture-note' ) ).toBeNull();
            expect( site.start ).not.toHaveBeenCalled();
        } finally {
            files.restore();
        }
    } );

    it( 'stops a recording on this computer from its REC chip', async () => {
        const files = downloads();
        try {
            const { asClient } = studio();
            render( <EasyStreamApp client={ asClient } recording={ siteRecording() } /> );
            await flush();
            await act( async () => { fireEvent.click( screen.getByRole( 'button', { name: 'Record' } ) ); } );
            await act( async () => { fireEvent.click( screen.getByRole( 'menuitem', { name: /^Record to computer/ } ) ); } );
            await flush();
            await act( async () => { fireEvent.click( await screen.findByRole( 'button', { name: /^Recording to this computer/ } ) ); } );
            await flush();
            expect( files.clicked ).toHaveLength( 1 );
        } finally {
            files.restore();
        }
    } );

    it( 'offers Record to computer alone, no wider than Record, where the site does not record, counting in the bar', async () => {
        const files = downloads();
        try {
            const { asClient } = studio();
            render( <EasyStreamApp client={ asClient } /> );
            await flush();
            const record = screen.getByRole( 'button', { name: 'Record to computer' } );
            expect( record.getAttribute( 'aria-haspopup' ) ).toBeNull();
            expect( record.textContent ).toBe( 'Record' );

            await act( async () => { fireEvent.click( record ); } );
            await flush();
            // Counting in the bar, with no chip beside it.
            const stop = await screen.findByRole( 'button', { name: /^Recording to this computer, 0:0\d\. Stop recording$/ } );
            expect( stop.closest( '.wplus-live-stream-studio__bar' ) ).toBeTruthy();
            expect( screen.getAllByRole( 'button', { name: /^Recording to this computer/ } ) ).toHaveLength( 1 );
            await act( async () => { fireEvent.click( stop ); } );
            await flush();
            expect( files.clicked ).toHaveLength( 1 );
        } finally {
            files.restore();
        }
    } );

    it( 'keeps the site\'s Record as it was where the browser cannot record, and offers neither before going live', async () => {
        const { asClient, update } = fakeClient( { you: host, devices: { camera: true, microphone: true }, tiles: [ tile( 'u:1', { local: true } ) ] } );
        render( <EasyStreamApp client={ asClient } recording={ siteRecording() } /> );
        await flush();
        expect( screen.queryByRole( 'button', { name: /^Record/ } ) ).toBeNull();
        // Previewing, the picture can be taken.
        expect( screen.getByRole( 'button', { name: 'Screenshot' } ) ).toBeTruthy();

        vi.stubGlobal( 'MediaRecorder', undefined );
        await act( async () => { update( { stream: live } ); } );
        const record = screen.getByRole( 'button', { name: 'Record' } );
        expect( record.getAttribute( 'aria-haspopup' ) ).toBeNull();
        expect( screen.queryByRole( 'button', { name: 'Record to computer' } ) ).toBeNull();
    } );

    it( 'offers no screenshot without a picture, nor to a viewer', async () => {
        const { asClient, update } = studio();
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        expect( screen.getByRole( 'button', { name: 'Screenshot' } ) ).toBeTruthy();
        await act( async () => { update( { tiles: [ tile( 'u:1', { local: true, camera: null } ) ] } ); } );
        expect( screen.queryByRole( 'button', { name: 'Screenshot' } ) ).toBeNull();
        // in chunks, once its video is there
        await act( async () => { update( { chunks: true, tiles: [ tile( 'u:2', { camera: inChunks( document.createElement( 'video' ) ) } ) ] } ); } );
        expect( screen.getByRole( 'button', { name: 'Screenshot' } ) ).toBeTruthy();
        await act( async () => { update( { you: { ...host, role: 'viewer' as const, mod: false }, tiles: [ tile( 'u:1' ) ] } ); } );
        expect( screen.queryByRole( 'button', { name: 'Screenshot' } ) ).toBeNull();
    } );
} );
