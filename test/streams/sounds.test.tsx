import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import type {EasyStreamState, Tile} from "@wordplus/realtime-client/streams";
import {fakeClient} from "./fake.tsx";

// One tap is enough for every sound of a stream: a sound that comes later plays in an element made in the tap, as
// Safari refuses one made after it. What Safari allows was tried on iPhones in the simulator. Here, that each sound
// gets such an element, and only from a tap that may turn the sound on.

let made : HTMLAudioElement[] = [];
let clicked : Array<( e : MouseEvent ) => void> = [];
let App : typeof import( "../../src/components/streams/index.ts" ).EasyStreamApp;

beforeEach( async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    made = [];
    clicked = [];
    vi.spyOn( HTMLMediaElement.prototype, 'load' ).mockImplementation( function( this : HTMLMediaElement ){
        if( this instanceof HTMLAudioElement && ! made.includes( this ) ) made.push( this );
    } );
    // the page's own clicks, told apart from a person's by isTrusted, which a test's event never has
    const listen = document.addEventListener.bind( document );
    vi.spyOn( document, 'addEventListener' ).mockImplementation( ( ( type : string, fn : ( e : Event ) => void, options? : unknown ) => {
        if( type === 'click' && options === true ) clicked.push( fn as ( e : MouseEvent ) => void );
        listen( type, fn, options as boolean );
    } ) as typeof document.addEventListener );
    const unlisten = document.removeEventListener.bind( document );
    vi.spyOn( document, 'removeEventListener' ).mockImplementation( ( ( type : string, fn : ( e : Event ) => void, options? : unknown ) => {
        clicked = clicked.filter( ( x ) => x !== fn );
        unlisten( type, fn, options as boolean );
    } ) as typeof document.removeEventListener );
    // the spares are the page's, kept between streams: a page of its own for each test
    vi.resetModules();
    App = ( await import( "../../src/components/streams/index.ts" ) ).EasyStreamApp;
} );

afterEach( () => {
    cleanup();
    vi.restoreAllMocks();
} );

const track = ( id : string ) => ( { attach: vi.fn(), detach: vi.fn(), sid: 'TR_' + id, mediaStreamTrack: { id } } ) as unknown as NonNullable<Tile['camera']>;
const host = ( ...audio : Array<ReturnType<typeof track>> ) : Tile => ( {
    identity: 'u:1', name: 'Maya Lee', role: 'host', local: false, camera: track( 'v' ), screen: null, audio, micMuted: false, speaking: false, encoder: false
} );
const live = ( tiles : Tile[], patch : Partial<EasyStreamState> = {} ) : Partial<EasyStreamState> => ( {
    stream: { id: 's', state: 'live', started_at: Date.now() - 65_000, ended_at: null }, media: 'live', tiles, ...patch
} );
const sounds = () => [ ...document.querySelectorAll( '.wplus-live-stream-audio audio' ) ] as HTMLAudioElement[];
const person = () => act( () => { clicked.forEach( ( fn ) => fn( { isTrusted: true } as MouseEvent ) ); } );

describe( 'one tap for every sound of a stream', () => {
    it( 'plays a sound that comes after Turn sound on in an element made in that tap', () => {
        const voice = track( 'a' );
        const { asClient, client, update } = fakeClient( live( [ host( voice ) ], { audioBlocked: true } ) );
        render( <App client={ asClient } /> );
        const [ first ] = sounds();
        expect( made ).not.toContain( first );

        let before = -1;
        client.startAudio.mockImplementation( async () => { before = made.length; } );
        fireEvent.click( screen.getByText( 'Turn sound on' ) );
        expect( before, 'the spares were not made in the tap itself, before the engine starts the sound' ).toBeGreaterThan( 0 );

        // a tab shared with its sound, a while later
        const tab = track( 'tab' );
        update( { audioBlocked: false, tiles: [ host( voice, tab ) ] } );
        expect( sounds() ).toHaveLength( 2 );
        expect( sounds()[0], 'the voice playing was moved to another element' ).toBe( first );
        expect( made ).toContain( sounds()[1] );
        expect( tab.attach ).toHaveBeenCalledWith( sounds()[1] );
        expect( sounds()[1].autoplay ).toBe( true );
    } );

    it( 'plays every sound in one made in the tap as the stream moves to WebRTC', () => {
        const { asClient, update } = fakeClient( live( [ host( track( 'chunks' ) ) ], { audioBlocked: true } ) );
        render( <App client={ asClient } /> );
        fireEvent.click( screen.getByText( 'Turn sound on' ) );

        update( { audioBlocked: false, tiles: [ host( track( 'voice' ), track( 'tab' ) ) ] } );
        expect( sounds() ).toHaveLength( 2 );
        for( const sound of sounds() ) expect( made ).toContain( sound );
    } );

    it( 'keeps the element of a sound that ended for a later one, as new, however many come', () => {
        const voice = track( 'a' );
        const { asClient, update } = fakeClient( live( [ host( voice ) ], { audioBlocked: true } ) );
        render( <App client={ asClient } /> );
        fireEvent.click( screen.getByText( 'Turn sound on' ) );

        for( let i = 0; i < 20; i++ ){
            const tab = track( 'tab' + i );
            update( { audioBlocked: false, tiles: [ host( voice, tab ) ] } );
            const [ , sound ] = sounds();
            expect( made, 'sharing number ' + ( i + 1 ) ).toContain( sound );
            expect( [ sound.volume, sound.muted, sound.playbackRate, sound.autoplay ] ).toEqual( [ 1, false, 1, true ] );
            // what the player and the engine leave on it
            sound.playbackRate = 1.05;
            sound.autoplay = false;
            let at : string | undefined;
            ( tab.detach as ReturnType<typeof vi.fn> ).mockImplementation( () => { at = sound.parentElement?.tagName; } );
            update( { tiles: [ host( voice ) ] } );
            expect( at, 'the element went back with its track still on it' ).toBe( 'SPAN' );
            expect( sounds() ).toHaveLength( 1 );
        }
    } );

    it( 'plays a sound in a new element where no tap made one, as before', () => {
        const { asClient, update } = fakeClient( live( [ host( track( 'a' ) ) ] ) );
        render( <App client={ asClient } /> );
        update( { tiles: [ host( track( 'a' ), track( 'b' ) ) ] } );
        expect( sounds() ).toHaveLength( 2 );
        expect( made ).toEqual( [] );
    } );

    it( 'makes up the spares at any click of the person\'s once the sound was turned on, and never before', () => {
        const voice = track( 'a' );
        const { asClient, update } = fakeClient( live( [ host( voice ) ] ) );
        render( <App client={ asClient } /> );
        // a click before the browser refused the host's sound, and one in the chat while it is refused: no guest's sound
        // may start beside the host's, silent
        person();
        update( { audioBlocked: true } );
        person();
        expect( made ).toEqual( [] );

        fireEvent.click( screen.getByText( 'Turn sound on' ) );
        update( { audioBlocked: false } );
        const enough = made.length;
        expect( enough ).toBeGreaterThan( 0 );
        person();
        expect( made, 'more were made though none was used' ).toHaveLength( enough );

        update( { tiles: [ host( voice, track( 'b' ) ) ] } );
        expect( made ).toContain( sounds()[1] );
        fireEvent.click( document.body ); // a script's
        expect( made ).toHaveLength( enough );
        person();
        expect( made ).toHaveLength( enough + 1 );

        // refused again, where the spares ran out: only Turn sound on makes more
        update( { audioBlocked: true, tiles: [ host( voice, track( 'b' ), track( 'c' ) ) ] } );
        person();
        expect( made ).toHaveLength( enough + 1 );
    } );
} );
