// The others asked before a call is recorded on the user's computer (the context's localCapture with `tell: 'ask'`,
// components/calls/capture-ask.tsx): only a yes puts someone in the file, the card of whoever records, the question to
// the others, and an answer taken back.
import React, { createRef } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi, setUiUsers } from '../../src/index.ts';
import { callHasPicture, callPiecesOf, callSoundsOf, recordedIn, type CallLocalCapture, type CallParticipant } from '../../src/calls.ts';
import { fakeCall, fakeTrack, participant } from '../../src/testing.ts';
import CallView from '../../src/components/calls/call-screen.tsx';

const media = ( id: string, kind = 'video' ) => ( { id, kind, readyState: 'live', stop: vi.fn(), getSettings: () => ( {} ) } as unknown as MediaStreamTrack );
const track = ( id: string, kind = 'video' ) => ( { ...fakeTrack(), mediaStreamTrack: media( id, kind ) } );
const people = ( ...list: Array<[ string, Partial<CallParticipant> ]> ) => new Map<string, CallParticipant>( list.map( ( [ key, extra ] ) => [ key, participant( key, extra ) ] ) );
const ann = { name: 'Ann', video: track( 'ann-camera' ), audio: track( 'ann', 'audio' ), screen: track( 'ann-screen' ), screenAudio: track( 'ann-screen-sound', 'audio' ) };
const cara = { name: 'Cara', video: track( 'cara-camera' ), audio: track( 'cara', 'audio' ) };
const me = { name: 'Ben', video: track( 'me' ), audio: track( 'mic', 'audio' ) };
const three = () => people( [ 'me', me ], [ 'user_34', ann ], [ 'user_35', cara ] );
const two = () => people( [ 'me', me ], [ 'user_34', ann ] );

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
    static isTypeSupported() { return true; }
    state: 'inactive' | 'recording' = 'inactive';
    ondataavailable: ( ( e: { data: Blob } ) => void ) | null = null;
    onerror: ( () => void ) | null = null;
    constructor() {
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
// The sounds mixed in now, by their track's id: connected and not disconnected since.
let mixed: string[] = [];
class FakeContext {
    state: AudioContextState = 'running';
    private time = 0;
    get currentTime() { return ( this.time += 0.01 ); }
    createMediaStreamDestination() { return { stream: new FakeStream( [ media( 'mix', 'audio' ) ] ) }; }
    createMediaStreamSource( stream: FakeStream ) {
        const id = stream.getAudioTracks()[0]!.id;
        return { connect: () => { mixed.push( id ); }, disconnect: () => { mixed = mixed.filter( ( one ) => one !== id ); } };
    }
    async resume() {}
    async close() { this.state = 'closed'; }
}

let download: ReturnType<typeof vi.spyOn>;
const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach( () => {
    FakeRecorder.made = [];
    mixed = [];
    vi.stubGlobal( 'MediaStream', FakeStream );
    vi.stubGlobal( 'MediaRecorder', FakeRecorder );
    vi.stubGlobal( 'AudioContext', FakeContext );
    ( HTMLCanvasElement.prototype as unknown as { captureStream: unknown } ).captureStream = function() { return new FakeStream( [ media( 'canvas' ) ] ); };
    Object.defineProperty( navigator, 'mediaDevices', {
        configurable: true,
        value: { enumerateDevices: async () => [], getUserMedia: vi.fn( async () => { throw new Error( 'no device' ); } ) },
    } );
    download = vi.spyOn( HTMLAnchorElement.prototype, 'click' ).mockImplementation( () => {} );
    URL.createObjectURL = vi.fn( () => 'blob:recording' );
    URL.revokeObjectURL = vi.fn();
    configureUi( { translate: ( text ) => text, currentUserId: () => 42 } );
    setUiUsers( [ [ 34, { name: 'Ann' } ], [ 35, { name: 'Cara' } ], [ 42, { name: 'Ben' } ] ] );
} );
afterEach( () => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    download.mockRestore();
    URL.createObjectURL = urls.create;
    URL.revokeObjectURL = urls.revoke;
    delete ( HTMLCanvasElement.prototype as unknown as { captureStream?: unknown } ).captureStream;
    window.localStorage.clear();
} );

const frame = { w: 1280, h: 720 };
const ask = ( consent: CallLocalCapture[ 'consent' ] ): CallLocalCapture => ( { record: true, screenshot: true, tell: 'ask', consent } );

describe( 'who is in a recording the others are asked about', () => {
    const inFile = ( localCapture: CallLocalCapture ) => {
        const call = fakeCall( { participants: three(), localCapture } );
        const included = recordedIn( call );
        return {
            drawn: [ ...new Set( callPiecesOf( call, frame, included ).map( ( p ) => p.key + ( p.screen ? ':screen' : '' ) ) ) ],
            heard: callSoundsOf( call, included ).map( ( t ) => t.id ),
        };
    };

    it( 'has the user alone until someone says yes: a no, no answer and any other answer are left out', () => {
        const alone = { drawn: [ 'me' ], heard: [ 'mic' ] };
        expect( inFile( ask( null ) ) ).toEqual( alone );
        expect( inFile( ask( {} ) ) ).toEqual( alone );
        expect( inFile( ask( { user_34: 'no' } ) ) ).toEqual( alone );
        expect( inFile( ask( { user_34: true as never, user_35: 'maybe' as never } ) ) ).toEqual( alone );
        // The answer of someone who is not in the call is nobody's here.
        expect( inFile( ask( { user_36: 'yes' } ) ) ).toEqual( alone );
    } );

    it( 'has whoever agreed whole, their screen and its sound too, and nothing of the others', () => {
        expect( inFile( ask( { user_34: 'yes', user_35: 'no' } ) ) ).toEqual( { drawn: [ 'user_34:screen', 'me', 'user_34' ], heard: [ 'mic', 'ann', 'ann-screen-sound' ] } );
        expect( inFile( ask( { user_35: 'yes' } ) ) ).toEqual( { drawn: [ 'me', 'user_35' ], heard: [ 'mic', 'cara' ] } );
    } );

    it( 'has everyone where the site does not ask, whatever an answer says', () => {
        for ( const tell of [ undefined, 'none', 'recording', 'all' ] as const ) {
            expect( inFile( { record: true, screenshot: true, tell, consent: { user_34: 'no' } } ).heard, String( tell ) ).toEqual( [ 'mic', 'ann', 'ann-screen-sound', 'cara' ] );
        }
    } );

    it( 'finds no picture in an audio call where the one who shares a screen is left out, and leaves a screenshot everyone', () => {
        const call = fakeCall( { participants: people( [ 'me', {} ], [ 'user_34', { screen: track( 'ann-screen' ) } ] ), localCapture: ask( { user_34: 'no' } ) } );
        expect( callHasPicture( call, recordedIn( call ) ) ).toBe( false );
        expect( callHasPicture( call ) ).toBe( true );
        expect( callPiecesOf( call, frame ).map( ( p ) => p.key ) ).toEqual( [ 'user_34', 'me', 'user_34' ] );
    } );
} );

type Layout = 'private' | 'group-video';
describe( 'the recorder, asking', () => {
    const app = ( layout: Layout, participants = three() ) => {
        const asked = vi.fn();
        const announce = vi.fn();
        const wrapper = createRef<HTMLDivElement>() as never;
        let consent: CallLocalCapture[ 'consent' ] = null;
        let now = participants;
        const going = layout === 'private' ? { action: 'call_in_progress' as const } : { action: null, connectionState: 'connected' as const };
        const view = ( extra: Parameters<typeof fakeCall>[0] = {} ) => <CallView layout={ layout } call={ {
            ...fakeCall( { participants: now, ...going, localCapture: { ...ask( consent ), ask: asked, announce }, ...extra } ), wrapper,
        } } />;
        const drawn = render( view() );
        const q = ( selector: string ) => drawn.container.querySelector<HTMLElement>( selector );
        const press = ( selector: string ) => act( async () => { fireEvent.click( ( q( selector ) ?? document.querySelector( selector ) )! ); } );
        return {
            ...drawn, asked, announce, q, press,
            answers: ( next: CallLocalCapture[ 'consent' ], who = now ) => act( async () => { consent = next; now = who; drawn.rerender( view() ); } ),
            again: ( extra: Parameters<typeof fakeCall>[0] ) => act( async () => { drawn.rerender( view( extra ) ); } ),
            record: async () => {
                await act( async () => {} );
                if ( q( '.wplus-call-more' ) ) await press( '.wplus-call-more' );
                await press( '.wplus-call-record-local' );
            },
            on: () => vi.waitFor( () => expect( q( '.wplus-call-rec-pill--local' ) ).not.toBeNull(), { timeout: 4000 } ),
            start: () => q( '.wplus-call-capture-ask-start' ),
            said: () => q( '.wplus-call-capture-ask-said' )?.textContent,
        };
    };

    it( 'asks and records nothing by the press on Record, in a call between two until the other person agreed', async () => {
        const call = app( 'private', two() );
        await call.record();
        expect( call.asked.mock.calls ).toEqual( [ [ true ] ] );
        expect( call.said() ).toBe( 'Waiting for Ann to allow the recording.' );
        expect( call.start()!.getAttribute( 'aria-disabled' ) ).toBe( 'true' );
        await call.press( '.wplus-call-capture-ask-start' );
        await call.answers( { user_34: 'no' } );
        expect( call.said() ).toBe( 'Ann does not allow the recording.' );
        await call.press( '.wplus-call-capture-ask-start' );
        expect( FakeRecorder.made ).toHaveLength( 0 );
        expect( call.announce ).not.toHaveBeenCalled();

        await call.answers( { user_34: 'yes' } );
        expect( call.said() ).toBe( 'Ann allows the recording. You can start it now.' );
        // Their answer starts nothing by itself.
        expect( FakeRecorder.made ).toHaveLength( 0 );
        await call.press( '.wplus-call-capture-ask-start' );
        await call.on();
        expect( mixed ).toEqual( [ 'mic', 'ann', 'ann-screen-sound' ] );
        expect( call.announce ).toHaveBeenLastCalledWith( 'recording' );
        expect( call.q( '.wplus-call-capture-ask' ) ).toBeNull();
        // The question stands while it records, for whoever joins.
        expect( call.asked ).toHaveBeenCalledTimes( 1 );

        await call.press( '.wplus-call-rec-pill--local' );
        await vi.waitFor( () => expect( call.asked ).toHaveBeenLastCalledWith( false ) );
        expect( call.announce ).toHaveBeenLastCalledWith( 'stopped' );
    } );

    it( 'stops a call between two as the other person takes their yes back, saves it and says so', async () => {
        const call = app( 'private', two() );
        await call.record();
        await call.answers( { user_34: 'yes' } );
        await call.press( '.wplus-call-capture-ask-start' );
        await call.on();
        await call.answers( { user_34: 'no' } );
        await vi.waitFor( () => expect( download ).toHaveBeenCalledTimes( 1 ) );
        expect( call.q( '.wplus-call-rec-pill--local' ) ).toBeNull();
        expect( call.q( '.wplus-call-capture-notes' )!.textContent ).toContain( 'Ann no longer allows the recording, so it stopped.' );
        expect( call.asked ).toHaveBeenLastCalledWith( false );
    } );

    it( 'starts a group\'s before everyone answered, without those who have not agreed, and follows each answer', async () => {
        const call = app( 'group-video' );
        await call.record();
        expect( call.said() ).toBe( '0 of 2 agreed. Only people who agree are in the recording.' );
        await call.answers( { user_35: 'yes' } );
        expect( [ ...call.container.querySelectorAll( '.wplus-call-capture-ask-people > li' ) ].map( ( li ) => [ li.querySelector( '.wplus-call-capture-ask-name' )!.textContent, li.getAttribute( 'data-answer' ) ] ) )
            .toEqual( [ [ 'Ann', 'none' ], [ 'Cara', 'yes' ] ] );
        await call.press( '.wplus-call-capture-ask-start' );
        await call.on();
        expect( mixed ).toEqual( [ 'mic', 'cara' ] );
        expect( call.q( '.wplus-call-capture-notes' )!.textContent ).toContain( 'Not in your recording: Ann' );

        await call.answers( { user_35: 'yes', user_34: 'yes' } );
        expect( [ ...mixed ].sort() ).toEqual( [ 'ann', 'ann-screen-sound', 'cara', 'mic' ] );
        await call.answers( { user_35: 'no', user_34: 'yes' } );
        expect( [ ...mixed ].sort() ).toEqual( [ 'ann', 'ann-screen-sound', 'mic' ] );
        // Someone leaving it goes on.
        expect( call.q( '.wplus-call-rec-pill--local' ) ).not.toBeNull();
        expect( call.q( '.wplus-call-capture-notes' )!.textContent ).toContain( 'Not in your recording: Cara' );
    } );

    it( 'leaves whoever joins a recording out until they agree, and starts at once where nobody else is there', async () => {
        const call = app( 'group-video', people( [ 'me', me ] ) );
        await call.record();
        await call.on();
        expect( call.asked.mock.calls ).toEqual( [ [ true ] ] );
        expect( mixed ).toEqual( [ 'mic' ] );
        await call.answers( {}, two() );
        expect( mixed ).toEqual( [ 'mic' ] );
        await call.answers( { user_34: 'yes' } );
        expect( mixed ).toContain( 'ann' );
    } );

    it( 'takes the question back by Cancel, as the call ends and as its screen goes', async () => {
        const cancelled = app( 'group-video' );
        await cancelled.record();
        await cancelled.press( '.wplus-call-capture-ask-cancel' );
        expect( cancelled.asked.mock.calls ).toEqual( [ [ true ], [ false ] ] );
        expect( cancelled.q( '.wplus-call-capture-ask' ) ).toBeNull();
        cancelled.unmount();
        expect( cancelled.asked ).toHaveBeenCalledTimes( 2 );

        const ended = app( 'group-video' );
        await ended.record();
        await ended.again( { connectionState: 'disconnected' } );
        expect( ended.asked ).toHaveBeenLastCalledWith( false );
        ended.unmount();

        const gone = app( 'group-video' );
        await gone.record();
        gone.unmount();
        expect( gone.asked.mock.calls ).toEqual( [ [ true ], [ false ] ] );
        expect( FakeRecorder.made ).toHaveLength( 0 );
    } );

    it( 'says why an answer may never come, once it has waited a while', async () => {
        const call = app( 'private', two() );
        await act( async () => {} );
        vi.useFakeTimers();
        await call.record();
        expect( call.q( '.wplus-call-capture-ask-late' ) ).toBeNull();
        await act( async () => { vi.advanceTimersByTime( 20_100 ); } );
        expect( call.q( '.wplus-call-capture-ask-late' )?.textContent ).toContain( 'mobile app' );
        await call.answers( { user_34: 'yes' } );
        expect( call.q( '.wplus-call-capture-ask-late' ) ).toBeNull();
    } );
} );

describe( 'someone asked', () => {
    const asked = ( layout: Layout, localCapture: Partial<CallLocalCapture>, endCall = vi.fn( async () => {} ) ) => {
        const answer = vi.fn();
        const wrapper = createRef<HTMLDivElement>() as never;
        const view = ( over: Partial<CallLocalCapture> ) => <CallView layout={ layout } call={ {
            ...fakeCall( {
                participants: layout === 'private' ? two() : three(), endCall: endCall as never,
                ...( layout === 'private' ? { action: 'call_in_progress' as const } : { action: null, connectionState: 'connected' as const } ),
                localCapture: { record: false, screenshot: false, tell: 'ask', answer, ...over },
            } ), wrapper,
        } } />;
        const drawn = render( view( localCapture ) );
        const button = ( label: string ) => [ ...drawn.container.querySelectorAll<HTMLElement>( '.wplus-call-dialog-button' ) ].find( ( b ) => b.textContent === label );
        return { ...drawn, answer, endCall, button, dialog: () => drawn.container.querySelector<HTMLElement>( '.wplus-call-dialog' ), again: ( over: Partial<CallLocalCapture> ) => act( async () => { drawn.rerender( view( over ) ); } ) };
    };
    const question = ( answer: 'yes' | 'no' | null = null, id = 'a', key = 'user_34' ) => ( { id, key, answer } );

    it( 'answers with a yes, a no or by leaving the call, with no button focused as it opens', async () => {
        const call = asked( 'private', { asked: [ question() ] } );
        expect( call.dialog()!.textContent ).toContain( 'Ann wants to record this call and save it on their computer.' );
        expect( document.activeElement ).toBe( call.dialog() );
        fireEvent.click( call.button( 'Allow' )! );
        fireEvent.click( call.button( 'Do Not Allow' )! );
        expect( call.answer.mock.calls ).toEqual( [ [ 'a', true ], [ 'a', false ] ] );
        fireEvent.click( call.button( 'Leave Call' )! );
        expect( call.endCall ).toHaveBeenCalledTimes( 1 );
        // Escape is no answer.
        fireEvent.keyDown( document, { key: 'Escape' } );
        expect( call.dialog() ).not.toBeNull();
        await call.again( { asked: [ question( 'yes' ) ] } );
        expect( call.dialog() ).toBeNull();
    } );

    it( 'may stay in a group without being recorded, and takes several people\'s questions one after another', async () => {
        const call = asked( 'group-video', { asked: [ question( null, 'a', 'user_34' ), question( null, 'b', 'user_35' ) ] } );
        expect( call.dialog()!.textContent ).toContain( 'Ann wants to record' );
        fireEvent.click( call.button( 'Leave Me Out' )! );
        expect( call.answer ).toHaveBeenLastCalledWith( 'a', false );
        await call.again( { asked: [ question( 'no', 'a', 'user_34' ), question( null, 'b', 'user_35' ) ] } );
        expect( call.dialog()!.textContent ).toContain( 'Cara wants to record' );
        fireEvent.click( call.button( 'I Agree' )! );
        expect( call.answer ).toHaveBeenLastCalledWith( 'b', true );
    } );

    it( 'changes the answer from the recorder\'s REC, which says whether they are in it', async () => {
        const call = asked( 'group-video', { asked: [ question( 'yes' ) ], recording: [ 'user_34' ] } );
        expect( call.dialog() ).toBeNull();
        const pill = () => call.container.querySelector<HTMLElement>( '.wplus-call-rec-pill--others' )!;
        expect( pill().getAttribute( 'aria-label' ) ).toContain( 'You are in the recording.' );
        await act( async () => { fireEvent.click( pill() ); } );
        expect( call.dialog()!.textContent ).toContain( 'You agreed to be in the recording that Ann makes' );
        await act( async () => { fireEvent.click( call.button( 'Cancel' )! ); } );
        expect( call.dialog() ).toBeNull();
        expect( call.answer ).not.toHaveBeenCalled();

        await act( async () => { fireEvent.click( pill() ); } );
        await act( async () => { fireEvent.click( call.button( 'Leave Me Out' )! ); } );
        expect( call.answer ).toHaveBeenLastCalledWith( 'a', false );
        await call.again( { asked: [ question( 'no' ) ], recording: [ 'user_34' ] } );
        expect( call.dialog() ).toBeNull();
        expect( pill().getAttribute( 'aria-label' ) ).toContain( 'You are not in the recording.' );
        expect( pill().getAttribute( 'data-mine' ) ).toBe( 'no' );
    } );

    it( 'is never shown a question the app takes no answer to', () => {
        expect( asked( 'group-video', { asked: [ question() ], answer: undefined } ).dialog() ).toBeNull();
    } );
} );
