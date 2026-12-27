// A call recorded and its screenshots taken on the user's own computer (components/calls/local-capture.ts and
// capture.tsx): the call laid out on a frame, its sounds, the recorder's life with the call, and the controls the call
// screens draw for it, as the app allows them (the context's localCapture).
import React, { createRef } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi, setUiUsers } from '../../src/index.ts';
import { CallRecorder, callLive, callPiecesOf, callSoundsOf, type CallLocalCapture, type CallParticipant } from '../../src/calls.ts';
import { fakeCall, fakeTrack, participant } from '../../src/testing.ts';
import CallView from '../../src/components/calls/call-screen.tsx';

// A browser track, and the room client's track around it.
const media = ( id: string, kind = 'video' ) => ( { id, kind, readyState: 'live', stop: vi.fn(), getSettings: () => ( {} ) } as unknown as MediaStreamTrack );
const track = ( id: string, kind = 'video' ) => ( { ...fakeTrack(), mediaStreamTrack: media( id, kind ) } );

// The browser's parts a recording takes, stood in.
const DomStream = globalThis.MediaStream;
class FakeStream extends DomStream {
    readonly tracks: MediaStreamTrack[];
    constructor( tracks: MediaStreamTrack[] = [] ) {
        super();
        this.tracks = tracks;
    }
    getVideoTracks() { return this.tracks.filter( ( t ) => t.kind === 'video' ); }
    getAudioTracks() { return this.tracks.filter( ( t ) => t.kind === 'audio' ); }
}

class FakeRecorder extends EventTarget {
    static made: FakeRecorder[] = [];
    static types = [ 'video/webm;codecs=vp9,opus', 'audio/webm;codecs=opus' ];
    static isTypeSupported( type: string ) { return FakeRecorder.types.includes( type ); }
    state: 'inactive' | 'recording' = 'inactive';
    ondataavailable: ( ( e: { data: Blob } ) => void ) | null = null;
    onerror: ( () => void ) | null = null;
    constructor( readonly stream: FakeStream, readonly options: MediaRecorderOptions ) {
        super();
        FakeRecorder.made.push( this );
    }
    start() { this.state = 'recording'; }
    stop() {
        this.state = 'inactive';
        this.ondataavailable?.( { data: new Blob( [ 'last' ] ) } );
        this.dispatchEvent( new Event( 'stop' ) );
    }
}

class FakeContext {
    // Whether the browser lets it run; held suspended, its clock stands still.
    static running = true;
    readonly sources: MediaStream[] = [];
    state: AudioContextState = FakeContext.running ? 'running' : 'suspended';
    private time = 0;
    get currentTime() { return this.state === 'running' ? ( this.time += 0.01 ) : this.time; }
    createMediaStreamDestination() { return { stream: new FakeStream( [ media( 'mix', 'audio' ) ] ) }; }
    createMediaStreamSource( stream: MediaStream ) {
        this.sources.push( stream );
        return { connect: vi.fn(), disconnect: vi.fn() };
    }
    async resume() {}
    async close() { this.state = 'closed'; }
}

function fakeCanvas() {
    const context = {
        fillStyle: '', strokeStyle: '', lineWidth: 0, font: '', textAlign: '', textBaseline: '',
        save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), arc: vi.fn(), fill: vi.fn(), clip: vi.fn(),
        fillRect: vi.fn(), stroke: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(), measureText: ( text: string ) => ( { width: text.length * 7 } ),
    };
    const canvas = {
        width: 0, height: 0,
        getContext: () => context,
        captureStream: vi.fn( () => new FakeStream( [ media( 'canvas' ) ] ) ),
        toBlob: ( done: ( blob: Blob | null ) => void ) => done( new Blob( [ 'png' ], { type: 'image/png' } ) ),
    };
    return canvas as unknown as HTMLCanvasElement & { captureStream: ReturnType<typeof vi.fn> };
}

beforeEach( () => {
    FakeRecorder.made = [];
    FakeContext.running = true;
    vi.stubGlobal( 'MediaStream', FakeStream );
    vi.stubGlobal( 'MediaRecorder', FakeRecorder );
    vi.stubGlobal( 'AudioContext', FakeContext );
    ( HTMLCanvasElement.prototype as unknown as { captureStream: unknown } ).captureStream = function() { return new FakeStream( [ media( 'canvas' ) ] ); };
    Object.defineProperty( navigator, 'mediaDevices', {
        configurable: true,
        value: { enumerateDevices: async () => [], getUserMedia: vi.fn( async () => { throw new Error( 'no device' ); } ) },
    } );
    configureUi( { translate: ( text ) => text, currentUserId: () => 42 } );
    setUiUsers( [ [ 34, { name: 'Ann' } ], [ 42, { name: 'Ben' } ] ] );
} );

afterEach( () => {
    cleanup();
    vi.unstubAllGlobals();
    delete ( HTMLCanvasElement.prototype as unknown as { captureStream?: unknown } ).captureStream;
    window.localStorage.clear();
} );

const people = ( ...list: Array<[ string, Partial<CallParticipant> ]> ) => new Map<string, CallParticipant>( list.map( ( [ key, extra ] ) => [ key, participant( key, extra ) ] ) );
const frame = { w: 1280, h: 720 };

describe( 'the call on a frame', () => {
    it( 'puts everyone in the biggest 16:9 tiles that fit, in the order they came, named once there are two', () => {
        const one = callPiecesOf( fakeCall( { participants: people( [ 'me', { video: track( 'me:camera' ) } ] ) } ), frame );
        expect( one ).toHaveLength( 1 );
        expect( one[0] ).toMatchObject( { key: 'me', named: false, screen: false } );
        expect( one[0]!.w / one[0]!.h ).toBeCloseTo( 16 / 9, 1 );

        const two = callPiecesOf( fakeCall( { participants: people( [ 'me', {} ], [ 'user_34', { video: track( '34' ) } ] ) } ), frame );
        expect( two.map( ( p ) => p.key ) ).toEqual( [ 'me', 'user_34' ] );
        expect( two[0]!.y ).toBe( two[1]!.y );
        expect( two[0]!.x + two[0]!.w ).toBeLessThan( two[1]!.x );
        expect( two.every( ( p ) => p.named ) ).toBe( true );
    } );

    it( 'shows a shared screen whole in the main area, the cameras in a strip beside it', () => {
        const call = fakeCall( { participants: people( [ 'me', { video: track( 'me' ) } ], [ 'user_34', { video: track( '34' ), screen: track( '34:screen' ) } ] ) } );
        const pieces = callPiecesOf( call, frame );
        expect( pieces[0] ).toMatchObject( { key: 'user_34', screen: true, contain: true, named: false } );
        expect( pieces.slice( 1 ).map( ( p ) => p.key ) ).toEqual( [ 'me', 'user_34' ] );
        expect( pieces[1]!.x ).toBeGreaterThan( pieces[0]!.x + pieces[0]!.w );
    } );

    it( 'keeps 25 past it, those with a picture first', () => {
        const list: Array<[ string, Partial<CallParticipant> ]> = Array.from( { length: 30 }, ( _, i ) => [ 'user_' + i, i >= 26 ? { video: track( 'v' + i ) } : {} ] );
        const pieces = callPiecesOf( fakeCall( { participants: people( ...list ) } ), frame );
        expect( pieces ).toHaveLength( 25 );
        expect( pieces.slice( 0, 4 ).map( ( p ) => p.key ) ).toEqual( [ 'user_26', 'user_27', 'user_28', 'user_29' ] );
    } );
} );

describe( 'the sound of a recording', () => {
    it( 'mixes everyone, a shared screen too, and never the user\'s own microphone while it is muted', () => {
        const sounds = ( muted: boolean ) => callSoundsOf( fakeCall( {
            myMicMuted: muted,
            participants: people( [ 'me', { audio: track( 'my-mic', 'audio' ) } ], [ 'user_34', { audio: track( 'ann', 'audio' ), screenAudio: track( 'ann-screen', 'audio' ) } ] ),
        } ) ).map( ( t ) => t.id );
        expect( sounds( false ) ).toEqual( [ 'my-mic', 'ann', 'ann-screen' ] );
        expect( sounds( true ) ).toEqual( [ 'ann', 'ann-screen' ] );
    } );
} );

// A call between two that runs directly holds the other side alone in its people: the user is drawn and heard from
// their own camera and microphone all the same, named as the app says.
describe( 'a call between two with no tile of the user\'s own', () => {
    const direct = ( over: Parameters<typeof fakeCall>[0] = {} ) => fakeCall( {
        participants: people( [ 'user_34', { name: 'Ann', video: track( 'ann-camera' ), audio: track( 'ann', 'audio' ) } ] ),
        myCameraTrack: track( 'my-camera' ) as never,
        myMicrophoneTrack: track( 'my-mic', 'audio' ) as never,
        localCapture: { record: true, screenshot: true, self: { name: 'Ben' } },
        ...over,
    } );

    it( 'draws the user first, from their own camera, by the name the app gives', () => {
        const pieces = callPiecesOf( direct(), frame );
        expect( pieces.map( ( p ) => [ p.key, p.person.name, p.named ] ) ).toEqual( [ [ 'me', 'Ben', true ], [ 'user_34', 'Ann', true ] ] );
    } );

    it( 'hears the user\'s own microphone, and not while it is muted', () => {
        expect( callSoundsOf( direct() ).map( ( t ) => t.id ) ).toEqual( [ 'my-mic', 'ann' ] );
        expect( callSoundsOf( direct( { myMicMuted: true } ) ).map( ( t ) => t.id ) ).toEqual( [ 'ann' ] );
    } );
} );

describe( 'a recording on the user\'s computer', () => {
    const recording = ( over: Parameters<typeof fakeCall>[0] = {} ) => {
        const showTiles = vi.fn();
        const hold = vi.fn();
        const download = vi.fn();
        const canvas = fakeCanvas();
        const call = fakeCall( {
            showTiles, localCapture: { record: true, screenshot: true, hold, title: 'Team' },
            participants: people( [ 'me', { video: track( 'me' ), audio: track( 'mic', 'audio' ) } ], [ 'user_34', { video: track( '34' ), audio: track( 'ann', 'audio' ) } ] ),
            ...over,
        } );
        const recorder = new CallRecorder( call, 'private', { download, savePicker: null, canvas: () => canvas, now: () => new Date( 2026, 11, 12, 10, 0, 0 ).getTime() } );
        return { call, recorder, showTiles, hold, download, canvas };
    };

    it( 'records the call laid out, with everyone\'s sound, its pictures received and held while it records, and downloads the file', async () => {
        const { recorder, showTiles, hold, download, canvas } = recording();
        await recorder.start();
        expect( recorder.getState() ).toMatchObject( { state: 'on', error: null } );
        const made = FakeRecorder.made[0]!;
        expect( made.options ).toMatchObject( { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 5_000_000 } );
        expect( made.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'canvas', 'mix' ] );
        expect( [ canvas.width, canvas.height ] ).toEqual( [ 1280, 720 ] );
        expect( showTiles ).toHaveBeenLastCalledWith( 'local-recording', [ 'me', 'user_34' ] );
        expect( hold ).toHaveBeenLastCalledWith( [ 'me', 'user_34' ] );

        await recorder.stop();
        expect( showTiles ).toHaveBeenLastCalledWith( 'local-recording', [] );
        expect( hold ).toHaveBeenLastCalledWith( null );
        expect( download ).toHaveBeenCalledTimes( 1 );
        expect( download.mock.calls[0]![1] ).toBe( 'Team 2026-12-12 10-00-00.webm' );
        expect( recorder.getState() ).toMatchObject( { state: 'off', saved: 'Team 2026-12-12 10-00-00.webm' } );
    } );

    it( 'abandons a pending save picker when its call screen goes away', async () => {
        const { call, canvas, hold } = recording();
        const file = { write: vi.fn(), close: vi.fn(), abort: vi.fn( async () => {} ) };
        let choose!: () => void;
        const picked = new Promise<void>( resolve => { choose = resolve; } );
        const recorder = new CallRecorder( call, 'private', {
            canvas: () => canvas,
            savePicker: async () => {
                await picked;
                return { createWritable: async () => file };
            },
        } );
        const pending = recorder.start();
        expect( recorder.getState().state ).toBe( 'starting' );
        await recorder.stop();
        choose();
        await pending;
        expect( recorder.getState() ).toMatchObject( { state: 'off', saved: null, error: null } );
        expect( file.abort ).toHaveBeenCalledTimes( 1 );
        expect( hold ).not.toHaveBeenCalled();
        expect( FakeRecorder.made ).toHaveLength( 0 );
    } );

    it( 'saves itself as the call ends', async () => {
        const { call, recorder, download } = recording();
        await recorder.start();
        recorder.update( { ...call, action: null }, 'private' );
        recorder.changed();
        await vi.waitFor( () => expect( download ).toHaveBeenCalledTimes( 1 ) );
        expect( recorder.getState().state ).toBe( 'off' );
    } );

    // A group chat has no action (Better Messages' has none): it goes from joined until disconnected, and its screen
    // gone ends it too.
    it( 'goes on in a group chat once joined, and saves itself as its screen goes', async () => {
        const { call, recorder, download } = recording( { action: null, connectionState: 'connected' } );
        expect( callLive( call, 'group-video' ) ).toBe( true );
        expect( callLive( { ...call, connectionState: 'reconnecting' }, 'group-audio' ) ).toBe( true );
        expect( callLive( { ...call, connectionState: 'connecting' }, 'group-video' ) ).toBe( false );
        expect( callLive( call, 'private' ) ).toBe( false );
        expect( callLive( call, null ) ).toBe( false );

        recorder.update( call, 'group-video' );
        await recorder.start();
        expect( recorder.getState().state ).toBe( 'on' );
        recorder.update( call, null );
        recorder.changed();
        await vi.waitFor( () => expect( download ).toHaveBeenCalledTimes( 1 ) );
    } );

    it( 'records the sound alone of an audio call with no picture', async () => {
        const { call, recorder, download, canvas } = recording( {
            callInfo: { ...fakeCall().callInfo, type: 'audio' },
            participants: people( [ 'me', { audio: track( 'mic', 'audio' ) } ], [ 'user_34', { audio: track( 'ann', 'audio' ) } ] ),
        } );
        void call;
        await recorder.start();
        const made = FakeRecorder.made[0]!;
        expect( made.options.mimeType ).toBe( 'audio/webm;codecs=opus' );
        expect( made.options.videoBitsPerSecond ).toBeUndefined();
        expect( made.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'mix' ] );
        expect( canvas.captureStream ).not.toHaveBeenCalled();
        await recorder.stop();
        expect( download.mock.calls[0]![1] ).toBe( 'Team 2026-12-12 10-00-00.webm' );
    } );

    // An audio call whose sound never starts has nothing to keep.
    it( 'does not start recording an audio call where the browser holds the sound suspended, and says so', async () => {
        FakeContext.running = false;
        const { call, download } = recording( {
            callInfo: { ...fakeCall().callInfo, type: 'audio' },
            participants: people( [ 'me', { audio: track( 'mic', 'audio' ) } ], [ 'user_34', { audio: track( 'ann', 'audio' ) } ] ),
        } );
        const recorder = new CallRecorder( call, 'private', { download, savePicker: null, soundWait: 100 } );
        await recorder.start();
        expect( recorder.getState() ).toMatchObject( { state: 'off', error: 'The recording could not start. Try again.', notice: null } );
        expect( FakeRecorder.made ).toHaveLength( 0 );
        expect( download ).not.toHaveBeenCalled();
    } );
} );

describe( 'the call screens', () => {
    const draw = ( call: ReturnType<typeof fakeCall>, layout: 'private' | 'group-video' | 'group-audio' ) =>
        render( <CallView call={ { ...call, wrapper: createRef<HTMLDivElement>() as never } } layout={ layout } /> );
    const group = () => people( [ 'me', { video: track( 'me' ) } ], [ 'user_34', { name: 'Ann', video: track( '34' ) } ] );
    // The dock's More opened, and what it and the dock hold.
    const controls = async ( container: HTMLElement ) => {
        const more = container.querySelector<HTMLElement>( '.wplus-call-more' );
        if ( more ) await act( async () => { fireEvent.click( more ); } );
        return {
            record: document.querySelector( '.wplus-call-record-local' ),
            screenshot: document.querySelector( '.wplus-call-screenshot' ),
        };
    };

    it( 'offers Record on This Computer and Take Screenshot in every call where the app allows them, and neither where it does not', async () => {
        for ( const layout of [ 'group-video', 'private', 'group-audio' ] as const ) {
            const allowed: CallLocalCapture = { record: true, screenshot: true };
            // A group chat as Better Messages draws it: joined, with no action.
            const joined = layout === 'private' ? {} : { action: null, connectionState: 'connected' as const };
            const { container, unmount } = draw( fakeCall( { participants: group(), localCapture: allowed, ...joined } ), layout );
            await act( async () => {} );
            const found = await controls( container );
            expect( found.record, layout ).not.toBeNull();
            expect( found.screenshot, layout ).not.toBeNull();
            unmount();

            const none = draw( fakeCall( { participants: group() } ), layout );
            await act( async () => {} );
            const missing = await controls( none.container );
            expect( missing.record, layout ).toBeNull();
            expect( missing.screenshot, layout ).toBeNull();
            none.unmount();
        }
    } );

    it( 'offers no screenshot of a call with no picture', async () => {
        const audio = people( [ 'me', { audio: track( 'mic', 'audio' ) } ], [ 'user_34', { audio: track( 'ann', 'audio' ) } ] );
        const { container } = draw( fakeCall( { participants: audio, callInfo: { ...fakeCall().callInfo, type: 'audio' }, localCapture: { record: true, screenshot: true } } ), 'group-audio' );
        await act( async () => {} );
        const found = await controls( container );
        expect( found.record ).not.toBeNull();
        expect( found.screenshot ).toBeNull();
    } );

    it( 'shows who else records the call on their computer, by name, and a screenshot someone took', async () => {
        const call = fakeCall( { participants: group(), localCapture: { record: false, screenshot: false, recording: [ 'user_34' ], screenshots: [] } } );
        const { container, rerender } = draw( call, 'group-video' );
        await act( async () => {} );
        const pill = container.querySelector( '.wplus-call-rec-pill--others' );
        expect( pill?.getAttribute( 'aria-label' ) ).toBe( 'Ann is recording this call on their computer' );
        expect( pill?.textContent ).toContain( 'Ann' );

        rerender( <CallView call={ { ...call, localCapture: { ...call.localCapture!, screenshots: [ { id: '1', key: 'user_34' } ] }, wrapper: createRef<HTMLDivElement>() as never } } layout="group-video" /> );
        await act( async () => {} );
        expect( container.querySelector( '.wplus-call-capture-notes' )?.textContent ).toContain( 'Ann took a screenshot' );
    } );

    it( 'records from More, counts in the bar, tells the others where the app asks, and stops from the count', async () => {
        const announce = vi.fn();
        const download = vi.spyOn( HTMLAnchorElement.prototype, 'click' ).mockImplementation( () => {} );
        const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = vi.fn( () => 'blob:recording' );
        URL.revokeObjectURL = vi.fn();
        try {
            const call = fakeCall( { participants: group(), localCapture: { record: true, screenshot: false, tell: 'recording', announce } } );
            const { container } = draw( call, 'group-video' );
            await act( async () => {} );
            const { record } = await controls( container );
            await act( async () => { fireEvent.click( record as HTMLElement ); } );
            await vi.waitFor( () => expect( container.querySelector( '.wplus-call-rec-pill--local' ) ).not.toBeNull(), { timeout: 4000 } );
            expect( announce ).toHaveBeenLastCalledWith( 'recording' );

            await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-rec-pill--local' )! ); } );
            await vi.waitFor( () => expect( container.querySelector( '.wplus-call-rec-pill--local' ) ).toBeNull() );
            expect( announce ).toHaveBeenLastCalledWith( 'stopped' );
            await vi.waitFor( () => expect( download ).toHaveBeenCalled() );
        } finally {
            download.mockRestore();
            URL.createObjectURL = urls.create;
            URL.revokeObjectURL = urls.revoke;
        }
    } );

    // A browser that refuses to make the recording an AudioContext (one that cannot open its sound hardware), told as
    // one that holds the sound, with no wait.
    it( 'says a recording goes on without sound where the browser gives the page none, the note closed by its ×, the count still stopping it', async () => {
        vi.stubGlobal( 'AudioContext', class { constructor() { throw new DOMException( 'no sound hardware', 'NotSupportedError' ); } } );
        const download = vi.spyOn( HTMLAnchorElement.prototype, 'click' ).mockImplementation( () => {} );
        const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = vi.fn( () => 'blob:recording' );
        URL.revokeObjectURL = vi.fn();
        const note = () => [ ...document.querySelectorAll( '.wplus-call-capture-note' ) ].find( ( n ) => n.textContent?.includes( 'Recording without sound' ) ) ?? null;
        try {
            const call = fakeCall( { participants: group(), localCapture: { record: true, screenshot: false } } );
            const { container } = draw( call, 'group-video' );
            await act( async () => {} );
            const { record } = await controls( container );
            await act( async () => { fireEvent.click( record as HTMLElement ); } );
            await vi.waitFor( () => expect( container.querySelector( '.wplus-call-rec-pill--local' ) ).not.toBeNull(), { timeout: 4000 } );
            expect( note() ).not.toBeNull();
            expect( FakeRecorder.made.at( -1 )!.stream.tracks.map( ( t ) => t.id ) ).toEqual( [ 'canvas' ] );

            await act( async () => { fireEvent.click( note()!.querySelector( '.wplus-call-capture-note-close' )! ); } );
            expect( note() ).toBeNull();
            expect( container.querySelector( '.wplus-call-rec-pill--local' ) ).not.toBeNull();

            await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-rec-pill--local' )! ); } );
            await vi.waitFor( () => expect( download ).toHaveBeenCalled() );
            expect( note() ).toBeNull();
        } finally {
            download.mockRestore();
            URL.createObjectURL = urls.create;
            URL.revokeObjectURL = urls.revoke;
        }
    } );
} );
