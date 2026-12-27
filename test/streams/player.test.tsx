import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {CHOICE_KBPS, type EasyStreamState, type Tile} from "@wordplus/realtime-client/streams";
import {EasyStreamApp} from "../../src/components/streams/index.ts";
import {googleCalendarUrl, icsFile} from "../../src/components/streams/calendar.ts";
import {clock, until} from "../../src/components/streams/format.ts";
import {base, fakeClient} from "./fake.tsx";

// The player: its controls on the picture, what it remembers in the browser, its keys, and the screen
// for each moment of a stream.

beforeEach( () => { window.localStorage.clear(); window.sessionStorage.clear(); } );
afterEach( () => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
} );

const track = ( id : string ) => ( { attach: vi.fn(), detach: vi.fn(), sid: 'TR_' + id, mediaStreamTrack: { id } } ) as unknown as NonNullable<Tile['camera']>;

const hostTile = () : Tile => ( {
    identity: 'u:1', name: 'Maya Lee', role: 'host', local: false, camera: track( 'v' ), screen: null, audio: [ track( 'a' ) ],
    micMuted: false, speaking: false, encoder: false
} );

const live = ( patch : Partial<EasyStreamState> = {} ) : Partial<EasyStreamState> => ( {
    stream: { id: 's', state: 'live', started_at: Date.now() - 65_000, ended_at: null },
    media: 'live',
    tiles: [ hostTile() ],
    ...patch
} );

const stage = () => document.querySelector( '.wplus-live-stream-stage' ) as HTMLElement;
const audio = () => document.querySelector( '.wplus-live-stream-audio audio' ) as HTMLAudioElement;

describe( 'the player', () => {
    it( 'puts its controls on the picture: sound, the time on air, settings, the chat and the Live badge', () => {
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } title="Launch" /> );

        expect( screen.getByText( 'Live' ).className ).toContain( 'wplus-live-stream-badge--live' );
        expect( screen.getByLabelText( 'Time on air' ).textContent ).toBe( '1:05' );
        expect( screen.getByLabelText( 'Settings' ) ).toBeTruthy();
        expect( screen.getByLabelText( 'Hide chat' ) ).toBeTruthy();

        // Muting, and the volume, on the stream's sound, kept for the next visit.
        fireEvent.click( screen.getByLabelText( 'Mute' ) );
        expect( audio().muted ).toBe( true );
        expect( screen.getByLabelText( 'Unmute' ) ).toBeTruthy();
        expect( window.localStorage.getItem( 'wordplus-stream:muted' ) ).toBe( 'true' );

        fireEvent.change( screen.getByLabelText( 'Volume' ), { target: { value: '0.3' } } );
        expect( [ audio().volume, audio().muted ] ).toEqual( [ 0.3, false ] );
        expect( window.localStorage.getItem( 'wordplus-stream:volume' ) ).toBe( '0.3' );
    } );

    it.each( [
        [ 'button', 0.4 ], [ 'm', 0.4 ], [ 'slider', 0.65 ], [ 'ArrowUp', 0.1 ]
    ] as const )( 'turns blocked sound on with one press of the volume control (%s)', ( control, level ) => {
        window.localStorage.setItem( 'wordplus-stream:volume', '0.4' );
        const { asClient, client, update } = fakeClient( live( { audioBlocked: true } ) );
        render( <EasyStreamApp client={ asClient } /> );
        const slider = screen.getByLabelText( 'Volume' ) as HTMLInputElement;

        expect( slider.value ).toBe( '0' );
        const unmute = screen.getByLabelText( 'Unmute' );
        if( control === 'button' ) fireEvent.click( unmute );
        else if( control === 'slider' ) fireEvent.change( slider, { target: { value: String( level ) } } );
        else fireEvent.keyDown( stage(), { key: control } );

        expect( client.startAudio ).toHaveBeenCalledTimes( 1 );
        update( { audioBlocked: false } );
        expect( screen.getByLabelText( 'Mute' ) ).toBeTruthy();
        expect( [ audio().muted, audio().volume, slider.value ] ).toEqual( [ false, level, String( level ) ] );
        expect( window.localStorage.getItem( 'wordplus-stream:muted' ) ).toBe( 'false' );
        fireEvent.keyDown( stage(), { key: 'm' } );
        expect( audio().muted ).toBe( true );
        expect( client.startAudio ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'keeps the chosen volume while blocked until the viewer asks for sound', () => {
        window.localStorage.setItem( 'wordplus-stream:volume', '0.4' );
        const { asClient, client } = fakeClient( live( { audioBlocked: true } ) );
        render( <EasyStreamApp client={ asClient } /> );
        fireEvent.keyDown( stage(), { key: 'ArrowDown' } );
        fireEvent.keyDown( screen.getByPlaceholderText( 'Say something…' ), { key: 'm' } );
        expect( client.startAudio ).not.toHaveBeenCalled();
        expect( window.localStorage.getItem( 'wordplus-stream:volume' ) ).toBe( '0.4' );
        expect( window.localStorage.getItem( 'wordplus-stream:muted' ) ).toBeNull();
    } );

    it( 'takes no press on its controls from the tap that wakes them, and their own taps as before (from a support report)', () => {
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } title="Launch" /> );
        const mute = screen.getByLabelText( 'Mute' );

        // At rest the bar takes no touch: it lands on the picture, and the click on the button woken under the finger.
        fireEvent.pointerDown( stage(), { pointerType: 'touch' } );
        fireEvent.click( mute );
        expect( audio().muted, 'a tap meant to show the controls muted the stream' ).toBe( false );

        fireEvent.pointerDown( mute, { pointerType: 'touch' } );
        fireEvent.click( mute );
        expect( audio().muted ).toBe( true );
    } );

    it( 'remembers the volume in this browser, and the hidden chat for the visit alone', () => {
        window.localStorage.setItem( 'wordplus-stream:volume', '0.4' );
        window.sessionStorage.setItem( 'wordplus-stream:chat-hidden', 'true' );
        const { asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } /> );

        expect( audio().volume ).toBe( 0.4 );
        expect( container.querySelector( '.wplus-live-stream-app__side' ) ).toBeNull();

        fireEvent.click( screen.getByLabelText( 'Show chat' ) );
        expect( container.querySelector( '.wplus-live-stream-app__side' ) ).toBeTruthy();
        expect( window.sessionStorage.getItem( 'wordplus-stream:chat-hidden' ) ).toBe( 'false' );
        expect( window.localStorage.getItem( 'wordplus-stream:chat-hidden' ) ).toBeNull();
    } );

    it( 'shows the chat a version before hid for good, and forgets that', () => {
        window.localStorage.setItem( 'wordplus-stream:chat-hidden', 'true' );
        const { asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } /> );

        expect( container.querySelector( '.wplus-live-stream-app__side' ) ).toBeTruthy();
        expect( window.localStorage.getItem( 'wordplus-stream:chat-hidden' ) ).toBeNull();
    } );

    it( 'takes no stored volume that is not one', () => {
        window.localStorage.setItem( 'wordplus-stream:volume', '"loud"' );
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );

        expect( audio().volume ).toBe( 1 );
    } );

    it( 'answers its keys on the player, but not while someone types in the chat', () => {
        const { asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } /> );

        fireEvent.keyDown( stage(), { key: 'm' } );
        expect( audio().muted ).toBe( true );
        fireEvent.keyDown( stage(), { key: 'M' } );
        expect( audio().muted ).toBe( false );

        fireEvent.keyDown( stage(), { key: 'ArrowDown' } );
        expect( audio().volume ).toBe( 0.9 );

        fireEvent.keyDown( screen.getByPlaceholderText( 'Say something…' ), { key: 'c' } );
        expect( container.querySelector( '.wplus-live-stream-app__side' ) ).toBeTruthy();

        fireEvent.keyDown( stage(), { key: 'c' } );
        expect( container.querySelector( '.wplus-live-stream-app__side' ) ).toBeNull();
    } );

    it( 'caps the picture\'s quality from its settings, shows what arrives, and keeps the choice', async () => {
        const { client, asClient } = fakeClient( live() );
        const { unmount } = render( <EasyStreamApp client={ asClient } /> );

        // What arrives, as the main picture's size says.
        const video = document.querySelector( '.wplus-live-stream-video' ) as HTMLVideoElement;
        Object.defineProperty( video, 'videoHeight', { configurable: true, value: 720 } );
        fireEvent( video, new Event( 'resize' ) );

        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        const menu = screen.getByRole( 'menu' );
        expect( menu.textContent ).toContain( '720p' );
        expect( screen.getByRole( 'menuitemradio', { name: /Auto/ } ).getAttribute( 'aria-checked' ) ).toBe( 'true' );
        // What Auto does, so 720p of a 1080p stream isn't a surprise.
        expect( screen.getByRole( 'menuitemradio', { name: /Auto/ } ).textContent ).toContain( 'Follows the size of the player and your connection' );

        fireEvent.click( screen.getByRole( 'menuitemradio', { name: /Low/ } ) );
        expect( client.setQuality ).toHaveBeenCalledWith( 'low' );
        expect( screen.queryByRole( 'menu' ) ).toBeNull();
        expect( window.localStorage.getItem( 'wordplus-stream:quality' ) ).toBe( '"low"' );
        unmount();

        // The next visit starts at it.
        const next = fakeClient( live() );
        render( <EasyStreamApp client={ next.asClient } /> );
        expect( next.client.setQuality ).toHaveBeenCalledWith( 'low' );
    } );

    it( 'watches as far behind live as the stream says, which its viewer is offered nothing to change', () => {
        const near = fakeClient( live() );
        render( <EasyStreamApp client={ near.asClient } /> ).unmount();
        expect( near.client.setDelay ).not.toHaveBeenCalled();

        const { client, asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } delay={ 10 } /> );
        expect( client.setDelay.mock.calls ).toEqual( [ [ 10 ] ] );
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        expect( screen.getByRole( 'menu' ).textContent ).not.toContain( 'Delay' );
        expect( screen.queryByRole( 'slider', { name: 'Delay' } ) ).toBeNull();
    } );

    it( 'keeps Auto\'s room for the height that arrives while its menu is open, so the menu keeps its size', () => {
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );

        // Open before any picture's size is known: Auto's height has its place, empty.
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        const auto = screen.getByRole( 'menuitemradio', { name: /Auto/ } );
        const hint = auto.querySelector( '.wplus-live-stream-menu__hint' );
        expect( hint?.textContent ).toBe( '' );

        // The picture arrives: the same place says it.
        const video = document.querySelector( '.wplus-live-stream-video' ) as HTMLVideoElement;
        Object.defineProperty( video, 'videoHeight', { configurable: true, value: 540 } );
        act( () => { fireEvent( video, new Event( 'resize' ) ); } );
        expect( auto.querySelector( '.wplus-live-stream-menu__hint' ) ).toBe( hint );
        expect( hint?.textContent ).toBe( '540p' );

        // Another choice has no height beside Auto.
        fireEvent.click( screen.getByRole( 'menuitemradio', { name: /Low/ } ) );
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        expect( screen.getByRole( 'menuitemradio', { name: /Auto/ } ).querySelector( '.wplus-live-stream-menu__hint' ) ).toBeNull();
    } );

    it( 'offers each layer the host sends by its height up to 720p, High included, the smallest saving data, and words where the sender gives no sizes', () => {
        const { client, update, asClient } = fakeClient( live() );
        client.pictureLayers.mockReturnValue( [ { quality: 'high', width: 1280, height: 720 }, { quality: 'medium', width: 960, height: 540 }, { quality: 'low', width: 640, height: 360 } ] );
        render( <EasyStreamApp client={ asClient } /> );

        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        const choices = screen.getAllByRole( 'menuitemradio' ).map( ( c ) => c.textContent );
        expect( choices ).toEqual( [ 'AutoFollows the size of the player and your connection', '720p', '540p', '360pSaves data' ] );
        // The layers asked of the picture the stage shows.
        expect( client.pictureLayers ).toHaveBeenCalledWith( expect.objectContaining( { sid: 'TR_v' } ) );

        fireEvent.click( screen.getByRole( 'menuitemradio', { name: '720p' } ) );
        expect( client.setQuality ).toHaveBeenCalledWith( 'high' );
        expect( window.localStorage.getItem( 'wordplus-stream:quality' ) ).toBe( '"high"' );

        // Full HD is not a viewer's to choose: Auto brings it to a player that needs it. One chosen before shows as
        // 720p, which the engine sends instead.
        client.pictureLayers.mockReturnValue( [ { quality: 'high', width: 1920, height: 1080 }, { quality: 'medium', width: 1280, height: 720 }, { quality: 'low', width: 640, height: 360 } ] );
        update( {} );
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        expect( screen.getAllByRole( 'menuitemradio' ).map( ( c ) => c.textContent ) ).toEqual( [ 'AutoFollows the size of the player and your connection', '720p', '360pSaves data' ] );
        expect( screen.getByRole( 'menuitemradio', { name: '720p' } ).getAttribute( 'aria-checked' ) ).toBe( 'true' );
        fireEvent.click( screen.getByRole( 'menuitemradio', { name: '720p' } ) );
        expect( client.setQuality ).toHaveBeenLastCalledWith( 'medium' );

        // Ultra HD goes out with Full HD under it, which can be chosen there.
        client.pictureLayers.mockReturnValue( [ { quality: 'high', width: 3840, height: 2160 }, { quality: 'medium', width: 1920, height: 1080 }, { quality: 'low', width: 640, height: 360 } ] );
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        expect( screen.getAllByRole( 'menuitemradio' ).map( ( c ) => c.textContent ) ).toEqual( [ 'AutoFollows the size of the player and your connection', '1080p', '360pSaves data' ] );
        fireEvent.click( screen.getByRole( 'menuitemradio', { name: '1080p' } ) );
        expect( client.setQuality ).toHaveBeenLastCalledWith( 'medium' );

        // OBS over WHIP says no sizes: its layers by a word.
        client.pictureLayers.mockReturnValue( [ { quality: 'high', width: 0, height: 0 }, { quality: 'low', width: 0, height: 0 } ] );
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        expect( screen.getAllByRole( 'menuitemradio' ).map( ( c ) => c.textContent ) ).toEqual( [ 'AutoFollows the size of the player and your connection', 'High', 'LowSaves data' ] );
        expect( screen.getByRole( 'menuitemradio', { name: 'High' } ).getAttribute( 'aria-checked' ) ).toBe( 'true' );
    } );

    it( 'shows its statistics from the menu or i, copies them for a support request, and closes them on Escape', async () => {
        const writeText = vi.fn( async ( _text : string ) => {} );
        vi.stubGlobal( 'navigator', { clipboard: { writeText }, userAgent: 'Test browser', language: 'en' } );
        const { client, asClient } = fakeClient( live() );
        client.playbackStats.mockReturnValue( {
            at: 1,
            server: { url: 'wss://bhs.rtc.example', node: 'ND_bhs_1', region: 'bhs', version: '1.0.15' },
            video: {
                codec: 'H264', width: 1280, height: 720, fps: 30, kbps: 1840, layer: 'high', layers: [ { quality: 'high', width: 1280, height: 720 }, { quality: 'low', width: 640, height: 360 } ],
                lossPct: 0.4, jitterMs: 12, bufferMs: 1000, dropped: 3, freezes: 1, frozenMs: 400, nacks: 5, plis: 1, decoder: 'VideoToolbox', hardware: true
            },
            audio: { codec: 'opus', kbps: 32, lossPct: 0, jitterMs: 4, bufferMs: 1000, concealedPct: 0.1 },
            transport: { protocol: 'udp', relayed: true, relayProtocol: 'tls', rttMs: 140 },
            session: { startupMs: 1200, watchedMs: 65_000, stalls: 2, stalledMs: 3100, reconnects: 1, rejoins: 0, errors: 0 },
            events: [ { at: Date.now() - 1000, kind: 'joined', detail: 'wss://bhs.rtc.example' }, { at: Date.now(), kind: 'stalled' }, { at: Date.now(), kind: 'hold', detail: '2000' } ]
        } );
        render( <EasyStreamApp client={ asClient } /> );

        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        fireEvent.click( screen.getByRole( 'menuitem', { name: 'Statistics' } ) );
        const panel = screen.getByRole( 'region', { name: 'Statistics' } );
        expect( document.activeElement ).toBe( panel );
        const row = ( label : string ) => [ ...panel.querySelectorAll( '.wplus-live-stream-stats__row' ) ].find( ( r ) => r.querySelector( 'dt' )?.textContent === label )?.querySelector( 'dd' )?.textContent;
        expect( row( 'Resolution' ) ).toBe( '1280×720' );
        expect( row( 'Layer' ) ).toBe( '720p, of 720p, 360p sent' );
        expect( row( 'Frame rate' ) ).toBe( '30 fps' );
        expect( row( 'Codec' ) ).toBe( 'H264, VideoToolbox, in hardware' );
        expect( row( 'Transport' ) ).toBe( 'UDP, through a relay (TLS)' );
        expect( row( 'Delay after the server' ) ).toBe( '1,070 ms' );
        expect( row( 'Server' ) ).toBe( 'ND_bhs_1, bhs' );
        expect( row( 'Picture in' ) ).toBe( '1.2 s' );
        expect( row( 'Stalls' ) ).toBe( '2, 3.1 s in all' );
        expect( panel.querySelector( '.wplus-live-stream-stats__events' )?.textContent ).toContain( 'Picture stopped' );
        // The viewer's buffer moving with its connection: its new length.
        expect( panel.querySelector( '.wplus-live-stream-stats__events' )?.textContent ).toMatch( /Buffer\W*2 s/ );

        await act( async () => { fireEvent.click( screen.getByRole( 'button', { name: 'Copy' } ) ); } );
        const copied = JSON.parse( writeText.mock.calls[0]![0] );
        expect( copied ).toMatchObject( { browser: 'Test browser', stream: 's', media: 'live', quality: 'auto', playback: { video: { kbps: 1840 } } } );
        expect( screen.getByRole( 'button', { name: 'Copied' } ) ).toBeTruthy();

        fireEvent.keyDown( panel, { key: 'Escape' } );
        expect( screen.queryByRole( 'region', { name: 'Statistics' } ) ).toBeNull();
        expect( document.activeElement ).toBe( stage() );

        // i opens them again, and closes them.
        fireEvent.keyDown( stage(), { key: 'i' } );
        expect( screen.getByRole( 'region', { name: 'Statistics' } ) ).toBeTruthy();
        fireEvent.keyDown( stage(), { key: 'i' } );
        expect( screen.queryByRole( 'region', { name: 'Statistics' } ) ).toBeNull();
    } );

    it( 'shows a viewer in chunks how far behind live, the node and HTTPS, its freezes, round trip and rating, without the rows HTTPS has nothing for', () => {
        const { client, asClient } = fakeClient( { ...live(), chunks: true, connection: 'poor' } );
        client.playbackStats.mockReturnValue( {
            at: 1,
            server: { url: 'https://n-5c03a.de.rtc.example', node: 'n-5c03a.de.rtc.example', region: null, version: null },
            video: {
                codec: 'H264', width: 1280, height: 720, fps: 30, kbps: 2400, layer: 'medium',
                layers: [ { quality: 'high', width: 1920, height: 1080 }, { quality: 'medium', width: 1280, height: 720 }, { quality: 'low', width: 640, height: 360 } ],
                lossPct: 0, jitterMs: 0, bufferMs: 1200, dropped: 3, freezes: 2, frozenMs: 900, nacks: 0, plis: 0, decoder: null, hardware: null
            },
            audio: { codec: 'opus', kbps: 64, lossPct: 0, jitterMs: 0, bufferMs: 1200, concealedPct: 0 },
            transport: { protocol: 'https', relayed: false, relayProtocol: null, rttMs: 34 },
            chunks: { origin: 'n-5c03a.de.rtc.example', behindMs: 1650, aheadMs: 1200 },
            session: { startupMs: 1900, watchedMs: 65_000, stalls: 1, stalledMs: 800, reconnects: 0, rejoins: 0, errors: 0 },
            events: [ { at: Date.now() - 1000, kind: 'joined', detail: 'chunks n-5c03a.de.rtc.example' } ]
        } );
        render( <EasyStreamApp client={ asClient } /> );
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        fireEvent.click( screen.getByRole( 'menuitem', { name: 'Statistics' } ) );
        const panel = screen.getByRole( 'region', { name: 'Statistics' } );
        const row = ( label : string ) => [ ...panel.querySelectorAll( '.wplus-live-stream-stats__row' ) ].find( ( r ) => r.querySelector( 'dt' )?.textContent === label )?.querySelector( 'dd' )?.textContent;
        const labels = [ ...panel.querySelectorAll( '.wplus-live-stream-stats__row dt' ) ].map( ( d ) => d.textContent );

        expect( row( 'Layer' ) ).toBe( '720p, of 1080p, 720p, 360p sent' );
        expect( row( 'Buffer' ) ).toBe( '1,200 ms' );
        expect( row( 'Transport' ) ).toBe( 'HTTPS' );
        expect( row( 'Server' ) ).toBe( 'n-5c03a.de.rtc.example' );
        expect( row( 'Behind live' ) ).toBe( '1.7 s' );
        expect( row( 'Picture in' ) ).toBe( '1.9 s' );
        expect( row( 'Stalls' ) ).toBe( '1, 0.8 s in all' );
        expect( row( 'Freezes' ) ).toBe( '2, 0.9 s in all' );
        expect( row( 'Round trip' ) ).toBe( '34 ms' );
        expect( row( 'Rated' ) ).toBe( 'Weak connection' );
        for( const gone of [ 'Packet loss', 'Jitter', 'Repairs asked', 'Concealed', 'Delay after the server' ] ){
            expect( labels, gone ).not.toContain( gone );
        }
    } );

    // 2026-12-24, "when I share the screen and camera at the same time the statistic shows only 1 video/audio stream".
    it( 'shows every picture and every sound that arrives in its statistics, and whose each is once several people send', () => {
        const { client, asClient } = fakeClient( { ...live(), tiles: [ { ...hostTile(), name: 'Anna' }, { ...hostTile(), identity: 'u:2', name: 'Ben' } ] } );
        const picture = ( from : string, source : string, height : number, kbps : number ) => ( {
            from, source, codec: 'H264', width: height * 16 / 9, height, fps: 30, kbps, layer: null, layers: [],
            lossPct: 0, jitterMs: 3, bufferMs: 0, dropped: 0, freezes: 0, frozenMs: 0, nacks: 0, plis: 0, decoder: null, hardware: null
        } );
        const sound = ( from : string, source : string, kbps : number ) => ( { from, source, codec: 'opus', kbps, lossPct: 0, jitterMs: 2, bufferMs: 0, concealedPct: 0 } );
        const says = ( videos : ReturnType<typeof picture>[], sounds : ReturnType<typeof sound>[] ) => client.playbackStats.mockReturnValue( {
            at: 1, server: null, video: videos[ 0 ], audio: sounds[ 0 ], videos, sounds, transport: null, events: [],
            session: { startupMs: 900, watchedMs: 1000, stalls: 0, stalledMs: 0, reconnects: 0, rejoins: 0, errors: 0 }
        } );
        const both = [ picture( 'u:1', 'screen', 1080, 6000 ), picture( 'u:1', 'camera', 360, 500 ) ], heard = [ sound( 'u:1', 'microphone', 48 ), sound( 'u:1', 'screen', 96 ) ];
        const sections = () => Object.fromEntries( [ ...document.querySelectorAll( '.wplus-live-stream-stats__section' ) ].map( ( s ) => [
            s.querySelector( 'h3' )!.textContent!, [ ...s.querySelectorAll( '.wplus-live-stream-stats__row' ) ].find( ( r ) => r.querySelector( 'dt' )!.textContent === 'Bitrate' )?.querySelector( 'dd' )?.textContent
        ] ).filter( ( [ , rate ] ) => rate ) );

        says( both, heard );
        render( <EasyStreamApp client={ asClient } /> );
        fireEvent.keyDown( stage(), { key: 'i' } );
        expect( sections() ).toEqual( { 'Picture · Screen': '6,000 kbps', 'Picture · Camera': '500 kbps', 'Sound · Microphone': '48 kbps', 'Sound · Screen': '96 kbps' } );

        says( [ ...both, picture( 'u:2', 'camera', 720, 1500 ) ], [ heard[ 0 ]!, sound( 'u:2', 'microphone', 40 ), heard[ 1 ]! ] );
        fireEvent.keyDown( stage(), { key: 'i' } );
        fireEvent.keyDown( stage(), { key: 'i' } );
        expect( sections() ).toEqual( {
            'Picture · Screen · Anna': '6,000 kbps', 'Picture · Camera · Anna': '500 kbps', 'Picture · Camera · Ben': '1,500 kbps',
            'Sound · Microphone · Anna': '48 kbps', 'Sound · Microphone · Ben': '40 kbps', 'Sound · Screen · Anna': '96 kbps'
        } );
    } );

    it( 'shows a spinner while the picture stopped, and says when the browser is offline', () => {
        const { update, asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );
        expect( document.querySelector( '.wplus-live-stream-buffering' ) ).toBeNull();

        update( { stalled: true } );
        expect( document.querySelector( '.wplus-live-stream-buffering' )?.getAttribute( 'role' ) ).toBe( 'status' );
        expect( screen.getByText( 'The picture stopped. Waiting for it.' ) ).toBeTruthy();

        // Offline says so, in place of the spinner and of reconnecting.
        update( { offline: true, media: 'reconnecting' } );
        expect( screen.getByText( 'You are offline' ) ).toBeTruthy();
        expect( screen.queryByText( 'Reconnecting…' ) ).toBeNull();
        expect( document.querySelector( '.wplus-live-stream-buffering' ) ).toBeNull();

        update( { offline: false, media: 'live', stalled: false } );
        expect( screen.queryByText( 'You are offline' ) ).toBeNull();
    } );

    it( 'says when the connection is too slow for the picture, the sound going on, with Try again and the sound held back', () => {
        const { client, update, asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );
        const said = 'Your connection is too slow for the picture right now. The sound goes on.';
        expect( screen.queryByText( said ) ).toBeNull();

        const stage = () => document.querySelector( '.wplus-live-stream-stage' )!;
        expect( stage().classList.contains( 'wplus-live-stream-stage--slow' ) ).toBe( false );
        update( { tooSlow: true } );
        expect( screen.getByText( said ).closest( '[role="status"]' ) ).toBeTruthy();
        // the stage marked, so the person's circle and name under the message are hidden
        expect( stage().classList.contains( 'wplus-live-stream-stage--slow' ) ).toBe( true );
        fireEvent.click( screen.getByRole( 'button', { name: 'Try again' } ) );
        expect( client.retryPicture ).toHaveBeenCalledTimes( 1 );
        expect( screen.queryByText( said ) ).toBeNull();
        expect( stage().classList.contains( 'wplus-live-stream-stage--slow' ) ).toBe( false );

        // With the sound held back by the browser, turning it on is beside Try again, not over it.
        update( { tooSlow: true, audioBlocked: true } );
        const box = screen.getByText( said ).closest( '.wplus-live-stream-slow' ) as HTMLElement;
        fireEvent.click( within( box ).getByRole( 'button', { name: 'Turn sound on' } ) );
        expect( client.startAudio ).toHaveBeenCalled();
        expect( document.querySelector( '.wplus-live-stream-unmute' ) ).toBeNull();

        // Offline says that instead.
        update( { offline: true } );
        expect( screen.queryByText( said ) ).toBeNull();
    } );

    it( 'shows a picture on its way after Try again in chunks as loading, never a black picture with nothing said or Try again doing nothing', () => {
        const { update, asClient } = fakeClient( { ...live(), chunks: true, tooSlow: true } );
        render( <EasyStreamApp client={ asClient } /> );
        const said = 'Your connection is too slow for the picture right now. The sound goes on.';
        const loading = () => screen.queryByText( 'Loading…' )?.closest( '.wplus-live-stream-buffering' ) ?? null;
        expect( loading() ).toBeNull();

        fireEvent.click( screen.getByRole( 'button', { name: 'Try again' } ) );
        expect( screen.queryByText( said ) ).toBeNull();
        expect( screen.queryByRole( 'button', { name: 'Try again' } ) ).toBeNull();
        expect( loading() ).toBeTruthy();
        expect( loading()!.getAttribute( 'role' ) ).toBe( 'status' );

        // a stall says its own, too slow again says that
        update( { stalled: true } );
        expect( screen.getAllByRole( 'status' ).filter( ( s ) => s.classList.contains( 'wplus-live-stream-buffering' ) ) ).toHaveLength( 1 );
        expect( loading() ).toBeNull();
        update( { stalled: false, tooSlow: true } );
        expect( loading() ).toBeNull();
        expect( screen.getByText( said ) ).toBeTruthy();

        // moving: nothing over it
        update( { tooSlow: false, pictureComing: false } );
        expect( loading() ).toBeNull();
        expect( document.querySelector( '.wplus-live-stream-buffering' ) ).toBeNull();
    } );

    it( 'says Live however far behind a viewer in chunks plays, with nothing to press', () => {
        const { update, asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );
        const badge = () => document.querySelector( '.wplus-live-stream-badge--live' );
        expect( badge() ).toBeTruthy();

        // the delay a slow connection needs to play smoothly, and one its stalls built: Live all the same
        for( const behind of [ 2.5, 4.3, 3.4, 9, 27 ] ){
            update( { chunks: true, behind } );
            expect( badge() ).toBeTruthy();
            expect( badge()!.tagName ).toBe( 'SPAN' );
        }
        expect( document.querySelector( '.wplus-live-stream-top button' ) ).toBeNull();

        // where the site hid the Live badge: nothing
        cleanup();
        const hidden = fakeClient( { ...live(), chunks: true, behind: 7.4 } );
        render( <EasyStreamApp client={ hidden.asClient } appearance={ { liveBadge: false } } /> );
        expect( document.querySelector( '.wplus-live-stream-badge--live' ) ).toBeNull();
        expect( document.querySelector( '.wplus-live-stream-top button' ) ).toBeNull();
    } );

    it( 'closes its menu on Escape, giving focus back to its button', () => {
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );

        const button = screen.getByLabelText( 'Settings' );
        fireEvent.click( button );
        fireEvent.keyDown( screen.getByRole( 'menu' ), { key: 'Escape' } );

        expect( screen.queryByRole( 'menu' ) ).toBeNull();
        expect( document.activeElement ).toBe( button );
    } );

    it( 'goes full screen with its chat where the browser lets it, the title over the picture', async () => {
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        const request = vi.fn( async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } );
        Element.prototype.requestFullscreen = request as any;

        try {
            const { asClient } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } title="Launch" appearance={ { chat: 'over' } } /> );
            expect( container.querySelector( '.wplus-live-stream-theme' )!.className ).not.toContain( 'wplus-live-stream-theme--chat-on-picture' );

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );

            const root = container.querySelector( '.wplus-live-stream-theme' )!;
            expect( request.mock.contexts[0] ).toBe( root );
            expect( root.className ).toContain( 'wplus-live-stream-theme--full' );
            expect( root.className, 'the chat over the picture, where the site chose that' ).toContain( 'wplus-live-stream-theme--chat-on-picture' );
            expect( screen.getByLabelText( 'Exit full screen' ) ).toBeTruthy();
            expect( container.querySelector( '.wplus-live-stream-top__title' )?.textContent ).toBe( 'Launch' );
            expect( container.querySelector( '.wplus-live-stream-app__side' ), 'the chat goes with it' ).toBeTruthy();
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
        }
    } );

    it( 'keeps a viewer\'s reactions in full screen, which hides the line under the player that has them: a menu in its bar, open for more', async () => {
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        Element.prototype.requestFullscreen = async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } as any;

        try {
            const { client, update, asClient } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } /> );
            const bar = () => container.querySelector( '.wplus-live-stream-bar' )!;

            // On the page they are under the player, and the bar has none.
            expect( screen.getByLabelText( 'Heart' ) ).toBeTruthy();
            expect( bar().querySelector( '[aria-label="Reactions"]' ) ).toBeNull();

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            const button = bar().querySelector<HTMLButtonElement>( 'button[aria-label="Reactions"]' )!;
            expect( button ).toBeTruthy();
            fireEvent.click( button );
            const menu = screen.getByRole( 'menu' );
            const heart = [ ...menu.querySelectorAll<HTMLButtonElement>( '[role="menuitem"]' ) ].find( ( b ) => b.getAttribute( 'aria-label' ) === 'Heart' )!;
            fireEvent.click( heart );
            fireEvent.click( heart );
            expect( client.react ).toHaveBeenCalledTimes( 2 );
            expect( client.react ).toHaveBeenCalledWith( '❤️' );
            expect( screen.getByRole( 'menu' ), 'open for more' ).toBe( menu );
            fireEvent.keyDown( menu, { key: 'Escape' } );
            expect( screen.queryByRole( 'menu' ) ).toBeNull();

            // None while the stream takes none, and none for its host.
            update( { reactionsOn: false } );
            expect( bar().querySelector( '[aria-label="Reactions"]' ) ).toBeNull();
            update( { reactionsOn: true, you: { ...base.you!, role: 'host' } } );
            expect( bar().querySelector( '[aria-label="Reactions"]' ) ).toBeNull();
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
        }
    } );

    it( 'fills the window on a desktop, not the screen: lifted over the whole page, which stays still under it, until Escape after a menu in it', async () => {
        vi.stubGlobal( 'matchMedia', ( query : string ) => ( { matches: query === '(hover: hover) and (pointer: fine)', media: query, addEventListener(){}, removeEventListener(){} } ) );
        const request = vi.fn();
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Element.prototype.requestFullscreen = request as any;
        const proto = HTMLElement.prototype as any;
        const saved = { show: proto.showPopover, hide: proto.hidePopover };
        const lifted : Element[] = [];
        proto.showPopover = function( this : Element ){ lifted.push( this ); };
        proto.hidePopover = function( this : Element ){ if( lifted.includes( this ) ) lifted.splice( lifted.indexOf( this ), 1 ); };

        try {
            const { asClient } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } title="Launch" /> );
            const root = container.querySelector( '.wplus-live-stream-theme' )!;

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );

            expect( request, 'not the screen' ).not.toHaveBeenCalled();
            expect( lifted ).toEqual( [ root ] );
            expect( [ root.getAttribute( 'popover' ), root.hasAttribute( 'data-wplus-live-stream-window' ) ] ).toEqual( [ 'manual', true ] );
            expect( root.className ).toContain( 'wplus-live-stream-theme--full' );
            expect( document.documentElement.style.overflow ).toBe( 'hidden' );
            expect( document.body.style.position, 'a desktop page is left where it is' ).toBe( '' );
            expect( container.querySelector( '.wplus-live-stream-top__title' )?.textContent ).toBe( 'Launch' );
            expect( container.querySelector( '.wplus-live-stream-app__side' ), 'the chat goes with it' ).toBeTruthy();

            // Escape closes a menu open in it first, and only then leaves it.
            fireEvent.click( screen.getByLabelText( 'Settings' ) );
            fireEvent.keyDown( screen.getByRole( 'menu' ), { key: 'Escape' } );
            expect( screen.queryByRole( 'menu' ) ).toBeNull();
            expect( root.className ).toContain( 'wplus-live-stream-theme--full' );

            await act( async () => { fireEvent.keyDown( document.activeElement ?? document.body, { key: 'Escape' } ); } );
            expect( root.className ).not.toContain( 'wplus-live-stream-theme--full' );
            expect( lifted ).toEqual( [] );
            expect( [ root.hasAttribute( 'popover' ), root.hasAttribute( 'data-wplus-live-stream-window' ) ] ).toEqual( [ false, false ] );
            expect( document.documentElement.style.overflow ).toBe( '' );

            // Its button, and f, both ways.
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            expect( lifted ).toEqual( [ root ] );
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
            expect( lifted ).toEqual( [] );
            await act( async () => { fireEvent.keyDown( stage(), { key: 'f' } ); } );
            expect( lifted ).toEqual( [ root ] );
            await act( async () => { fireEvent.keyDown( stage(), { key: 'f' } ); } );
            expect( lifted ).toEqual( [] );
            expect( request ).not.toHaveBeenCalled();
        } finally {
            proto.showPopover = saved.show;
            proto.hidePopover = saved.hide;
            delete ( document as any ).fullscreenEnabled;
            delete ( Element.prototype as any ).requestFullscreen;
        }
    } );

    it( 'lifts what the page opens on its body over the player while it fills the window, a reaction strip of a chat beside it, and puts it back after', async () => {
        vi.stubGlobal( 'matchMedia', ( query : string ) => ( { matches: query === '(hover: hover) and (pointer: fine)', media: query, addEventListener(){}, removeEventListener(){} } ) );
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        const proto = HTMLElement.prototype as any;
        const saved = { show: proto.showPopover, hide: proto.hidePopover };
        const lifted : Element[] = [];
        proto.showPopover = function( this : Element ){ lifted.push( this ); };
        proto.hidePopover = function( this : Element ){ if( lifted.includes( this ) ) lifted.splice( lifted.indexOf( this ), 1 ); };
        const made : HTMLElement[] = [];
        const opened = ( position : string, own = false ) => {
            const el = document.createElement( 'div' );
            el.style.position = position;
            if( own ) el.setAttribute( 'popover', 'auto' );
            document.body.appendChild( el );
            made.push( el );
            return el;
        };
        const settle = () => act( async () => { await new Promise( ( done ) => setTimeout( done, 0 ) ); } );
        const before = opened( 'fixed' );

        try {
            const { asClient } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } title="Launch" /> );
            const root = container.querySelector( '.wplus-live-stream-theme' )!;

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            expect( lifted ).toEqual( [ root ] );

            // Opened over it: the strip, fixed to the window, after the player. What is not fixed, and what lifts itself, stay.
            const strip = opened( 'fixed' );
            const inline = opened( 'static' );
            const own = opened( 'fixed', true );
            await settle();
            expect( lifted ).toEqual( [ root, strip ] );
            expect( [ strip.getAttribute( 'popover' ), strip.hasAttribute( 'data-wplus-live-stream-lifted' ) ] ).toEqual( [ 'manual', true ] );
            expect( [ inline.hasAttribute( 'popover' ), own.getAttribute( 'popover' ), own.hasAttribute( 'data-wplus-live-stream-lifted' ) ] ).toEqual( [ false, 'auto', false ] );
            expect( before.hasAttribute( 'popover' ), 'what was open before is left' ).toBe( false );

            // Back on the page: the strip among the page's elements again, and what opens then stays there.
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
            expect( lifted ).toEqual( [] );
            expect( [ strip.hasAttribute( 'popover' ), strip.hasAttribute( 'data-wplus-live-stream-lifted' ) ] ).toEqual( [ false, false ] );
            const after = opened( 'fixed' );
            await settle();
            expect( after.hasAttribute( 'popover' ) ).toBe( false );
        } finally {
            proto.showPopover = saved.show;
            proto.hidePopover = saved.hide;
            delete ( document as any ).fullscreenEnabled;
            for( const el of made ) el.remove();
        }
    } );

    it( 'keeps the way out of full screen over the screen after the end, and the chat\'s button over any screen while the chat is hidden', async () => {
        vi.stubGlobal( 'matchMedia', ( query : string ) => ( { matches: query === '(pointer: coarse)', media: query, addEventListener(){}, removeEventListener(){} } ) );
        const proto = HTMLElement.prototype as any;
        const saved = { show: proto.showPopover, hide: proto.hidePopover };
        proto.showPopover = vi.fn();
        proto.hidePopover = vi.fn();
        const ended = { stream: { id: 's', state: 'ended' as const, started_at: Date.now() - 600_000, ended_at: Date.now() }, media: 'idle' as const, tiles: [] };

        try {
            const { asClient, update } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } title="Launch" /> );
            const root = container.querySelector( '.wplus-live-stream-theme' )!;

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            update( ended );
            expect( screen.getByText( 'This stream has ended' ) ).toBeTruthy();
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
            expect( root.className ).not.toContain( 'wplus-live-stream-theme--full' );
            // On the page, the screen alone.
            expect( screen.queryByLabelText( 'Full screen' ) ).toBeNull();
            cleanup();

            // The chat hidden before: its button over the screen brings it back.
            window.sessionStorage.setItem( 'wordplus-stream:chat-hidden', 'true' );
            const again = fakeClient( ended );
            const { container : page } = render( <EasyStreamApp client={ again.asClient } title="Launch" /> );
            expect( page.querySelector( '.wplus-live-stream-app__side' ) ).toBeNull();
            fireEvent.click( screen.getByLabelText( 'Show chat' ) );
            expect( page.querySelector( '.wplus-live-stream-app__side' ) ).toBeTruthy();
        } finally {
            proto.showPopover = saved.show;
            proto.hidePopover = saved.hide;
        }
    } );

    it( 'fills the window on an iPhone too, with its controls and chat, not iOS\'s video player with the picture alone; before popovers, that player', async () => {
        vi.stubGlobal( 'matchMedia', ( query : string ) => ( { matches: query === '(pointer: coarse)', media: query, addEventListener(){}, removeEventListener(){} } ) );
        const proto = HTMLElement.prototype as any;
        const saved = { show: proto.showPopover, hide: proto.hidePopover };
        const lifted : Element[] = [];
        proto.showPopover = function( this : Element ){ lifted.push( this ); };
        proto.hidePopover = function( this : Element ){ if( lifted.includes( this ) ) lifted.splice( lifted.indexOf( this ), 1 ); };
        const native = vi.fn();
        ( HTMLVideoElement.prototype as any ).webkitEnterFullscreen = native;
        // The page scrolled down to the player.
        const scrollY = Object.getOwnPropertyDescriptor( window, 'scrollY' );
        Object.defineProperty( window, 'scrollY', { configurable: true, value: 300 } );
        const scrolled = vi.fn();
        vi.stubGlobal( 'scrollTo', scrolled );

        try {
            const { asClient } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } title="Launch" /> );
            const root = container.querySelector( '.wplus-live-stream-theme' )!;

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            expect( lifted ).toEqual( [ root ] );
            expect( native ).not.toHaveBeenCalled();
            expect( root.className ).toContain( 'wplus-live-stream-theme--full' );
            expect( container.querySelector( '.wplus-live-stream-app__side' ), 'the chat goes with it' ).toBeTruthy();
            // The page under it held where it was, with nothing the keyboard can scroll: Safari scrolled it as the
            // keyboard rose for the chat's field, and the full screen slid down and back up with it.
            expect( [ document.body.style.position, document.body.style.top ] ).toEqual( [ 'fixed', '-300px' ] );
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
            expect( lifted ).toEqual( [] );
            // Given back where it was.
            expect( [ document.body.style.position, document.body.style.top ] ).toEqual( [ '', '' ] );
            expect( scrolled ).toHaveBeenCalledWith( 0, 300 );
            expect( document.documentElement.style.getPropertyValue( 'scroll-behavior' ) ).toBe( '' );

            // The picture alone in iOS's player, the whole screen, from the player's settings: once the picture has
            // loaded, and from the page or the filled window alike, which stays as it was.
            const offered = () => {
                fireEvent.click( screen.getByRole( 'button', { name: 'Settings' } ) );
                const item = screen.queryByRole( 'menuitem', { name: 'Full screen, picture only' } );
                if( ! item ) fireEvent.click( screen.getByRole( 'button', { name: 'Settings' } ) );
                return item;
            };
            const video = stage().querySelector( 'video' ) as HTMLVideoElement & { webkitSupportsFullscreen? : boolean };
            Object.defineProperty( video, 'webkitSupportsFullscreen', { configurable: true, value: false } );
            expect( offered(), 'not before the picture loads' ).toBeNull();
            Object.defineProperty( video, 'webkitSupportsFullscreen', { configurable: true, value: true } );
            // Opened outside act(), which would hold the menu back until it ends.
            const fromPage = offered()!;
            await act( async () => { fireEvent.click( fromPage ); } );
            expect( native ).toHaveBeenCalledTimes( 1 );
            expect( native.mock.contexts[0] ).toBe( video );
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            const fromWindow = offered()!;
            await act( async () => { fireEvent.click( fromWindow ); } );
            expect( native ).toHaveBeenCalledTimes( 2 );
            expect( lifted ).toEqual( [ root ] );
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
            native.mockClear();

            // A browser that puts the player itself full screen (an iPad's, a desktop's) never offers it.
            Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
            expect( offered() ).toBeNull();
            delete ( document as any ).fullscreenEnabled;

            // iOS before 17, without popovers.
            delete proto.showPopover;
            delete proto.hidePopover;
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            expect( native ).toHaveBeenCalledTimes( 1 );
            expect( root.className ).not.toContain( 'wplus-live-stream-theme--full' );
        } finally {
            proto.showPopover = saved.show;
            proto.hidePopover = saved.hide;
            delete ( HTMLVideoElement.prototype as any ).webkitEnterFullscreen;
            if( scrollY ) Object.defineProperty( window, 'scrollY', scrollY );
            else delete ( window as any ).scrollY;
        }
    } );

    it( 'plays the picture and the sound again as iOS pauses them: leaving its full screen, picture-in-picture, the background', () => {
        vi.useFakeTimers();
        const played : HTMLMediaElement[] = [];
        vi.spyOn( HTMLMediaElement.prototype, 'play' ).mockImplementation( function ( this : HTMLMediaElement ){
            played.push( this );
            return Promise.resolve();
        } );
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );

        // Both attached (a stream on each) and paused by the system.
        const video = stage().querySelector( 'video' ) as HTMLVideoElement;
        const sound = audio();
        let hidden = false;
        Object.defineProperty( document, 'hidden', { configurable: true, get: () => hidden } );
        for( const element of [ video, sound ] ){
            Object.defineProperty( element, 'srcObject', { configurable: true, writable: true, value: {} } );
            Object.defineProperty( element, 'paused', { configurable: true, get: () => true } );
        }
        const after = ( event : string, target : Element | Document ) => {
            played.length = 0;
            fireEvent( target, new Event( event ) );
            act( () => { vi.advanceTimersByTime( 100 ); } );
            return [ ...played ];
        };

        try {
            // The iPhone's full screen closed: its picture plays again, a moment later.
            expect( after( 'webkitendfullscreen', video ) ).toEqual( [ video ] );
            expect( after( 'leavepictureinpicture', video ) ).toEqual( [ video ] );
            expect( after( 'pause', sound ) ).toEqual( [ sound ] );

            // Out of sight, nothing is played; back in sight, everything is.
            hidden = true;
            expect( after( 'pause', video ) ).toEqual( [] );
            hidden = false;
            expect( after( 'visibilitychange', document ) ).toEqual( expect.arrayContaining( [ video, sound ] ) );

            // Detached, it is left as it is.
            ( video as any ).srcObject = null;
            expect( after( 'pause', video ) ).toEqual( [] );
        } finally {
            delete ( document as any ).hidden;
        }
    } );

    it( 'hides its controls once the pointer rests, and shows them on the next move', () => {
        vi.useFakeTimers();
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );
        const bar = () => document.querySelector( '.wplus-live-stream-bar' )!;

        fireEvent.pointerMove( stage(), { pointerType: 'mouse' } );
        expect( bar().className ).not.toContain( 'wplus-live-stream-bar--hidden' );

        act( () => { vi.advanceTimersByTime( 3100 ); } );
        expect( bar().className ).toContain( 'wplus-live-stream-bar--hidden' );

        fireEvent.pointerMove( stage(), { pointerType: 'mouse' } );
        expect( bar().className ).not.toContain( 'wplus-live-stream-bar--hidden' );
    } );

    it( 'lets its controls rest while the stage holds a tap\'s focus or a button a mouse\'s, and keeps them for a keyboard\'s or for focus in an open menu', () => {
        // The stage takes keys, so a tap on the picture gives it the focus: that held the controls up for good, and the next
        // tap could not hide them (seen in a phone's full screen).
        vi.useFakeTimers();
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );
        const hidden = () => document.querySelector( '.wplus-live-stream-bar' )!.className.includes( 'wplus-live-stream-bar--hidden' );
        const matches = Element.prototype.matches;
        let keyboard = false;
        const spy = vi.spyOn( Element.prototype, 'matches' ).mockImplementation( function( this : Element, selector : string ){
            return selector === ':focus-visible' ? keyboard : matches.call( this, selector );
        } );
        const tap = () => {
            fireEvent.pointerDown( stage(), { pointerType: 'touch' } );
            act( () => { stage().focus(); } );
            fireEvent.pointerUp( stage(), { pointerType: 'touch' } );
        };

        try {
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden() ).toBe( true );
            tap();
            expect( document.activeElement ).toBe( stage() );
            expect( hidden(), 'a tap shows them' ).toBe( false );
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden(), 'and they rest, the stage keeping the focus' ).toBe( true );
            tap();
            expect( hidden() ).toBe( false );
            tap();
            expect( hidden(), 'the next tap hides them' ).toBe( true );

            // A keyboard's focus on the stage keeps them.
            act( () => { stage().blur(); } );
            keyboard = true;
            act( () => { stage().focus(); } );
            act( () => { vi.advanceTimersByTime( 10_000 ); } );
            expect( hidden() ).toBe( false );

            // A button pressed with a mouse keeps its focus in most browsers: that held them up until a click elsewhere
            // (Full screen, pressed to open the full screen, kept them over the picture there).
            const settings = () => screen.getByLabelText( 'Settings' );
            act( () => { stage().blur(); } );
            keyboard = false;
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden() ).toBe( true );
            fireEvent.pointerMove( stage(), { pointerType: 'mouse' } );
            act( () => { settings().focus(); } );
            expect( hidden() ).toBe( false );
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden(), 'a mouse\'s focus on a button' ).toBe( true );

            // A keyboard's focus on it keeps them.
            act( () => { settings().blur(); } );
            keyboard = true;
            act( () => { settings().focus(); } );
            act( () => { vi.advanceTimersByTime( 10_000 ); } );
            expect( hidden(), 'a keyboard\'s' ).toBe( false );

            // And focus in a menu of theirs, which would hide with them, whatever gave it: one opened with a mouse.
            act( () => { settings().blur(); } );
            keyboard = false;
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden() ).toBe( true );
            fireEvent.pointerMove( stage(), { pointerType: 'mouse' } );
            fireEvent.click( settings() );
            expect( screen.getByRole( 'menu' ).contains( document.activeElement ) ).toBe( true );
            act( () => { vi.advanceTimersByTime( 10_000 ); } );
            expect( hidden(), 'a menu open' ).toBe( false );
        } finally {
            spy.mockRestore();
        }
    } );

    it( 'keeps its controls while the mouse rests on them, and hides them once it leaves or a touch takes over', () => {
        vi.useFakeTimers();
        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } /> );
        const bar = () => document.querySelector( '.wplus-live-stream-bar' )!;
        const hidden = () => bar().className.includes( 'wplus-live-stream-bar--hidden' );
        // The bar along the bottom of a 640 by 360 picture.
        vi.spyOn( bar(), 'getBoundingClientRect' ).mockReturnValue( { left: 0, right: 640, top: 316, bottom: 360, x: 0, y: 316, width: 640, height: 44 } as DOMRect );
        const onBar = { pointerType: 'mouse', clientX: 600, clientY: 338 };
        const onPicture = { pointerType: 'mouse', clientX: 320, clientY: 180 };

        // Resting on the settings, it stays however long.
        fireEvent.pointerMove( screen.getByLabelText( 'Settings' ), onBar );
        act( () => { vi.advanceTimersByTime( 10_000 ); } );
        expect( hidden() ).toBe( false );

        // Back on the picture, it goes as it rests there.
        fireEvent.pointerMove( stage(), onPicture );
        act( () => { vi.advanceTimersByTime( 3100 ); } );
        expect( hidden() ).toBe( true );

        // Out of the player from the bar, at once.
        fireEvent.pointerMove( stage(), onBar );
        expect( hidden() ).toBe( false );
        fireEvent.pointerLeave( stage(), onBar );
        expect( hidden() ).toBe( true );

        // A touch: the mouse left resting on the bar keeps it no longer.
        fireEvent.pointerMove( stage(), onBar );
        fireEvent.pointerDown( stage(), { pointerType: 'touch' } );
        fireEvent.pointerUp( stage(), { pointerType: 'touch' } );
        expect( hidden() ).toBe( true );
        fireEvent.pointerDown( stage(), { pointerType: 'touch' } );
        fireEvent.pointerUp( stage(), { pointerType: 'touch' } );
        expect( hidden() ).toBe( false );
        act( () => { vi.advanceTimersByTime( 3100 ); } );
        expect( hidden() ).toBe( true );
    } );

    it( 'rests the controls while a mouse is on the chat laid over the picture as it rests anywhere, never bringing them back from there, and counts one on the chat beside it as gone', async () => {
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        const toggle = vi.fn( async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } );
        Element.prototype.requestFullscreen = toggle as any;
        document.exitFullscreen = vi.fn( async () => {
            full = null;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;

        try {
            vi.useFakeTimers();
            const { asClient } = fakeClient( live() );
            const { container } = render( <EasyStreamApp client={ asClient } appearance={ { chat: 'over' } } /> );
            const hidden = () => document.querySelector( '.wplus-live-stream-bar' )!.className.includes( 'wplus-live-stream-bar--hidden' );
            const chat = () => container.querySelector( '.wplus-live-stream-app__side .wplus-live-stream-chat' ) as HTMLElement;
            const mouse = { pointerType: 'mouse', clientX: 80, clientY: 300 };

            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            expect( container.querySelector( '.wplus-live-stream-theme' )!.className ).toContain( 'wplus-live-stream-theme--chat-on-picture' );

            // From the picture onto the chat over it, they showing: they rest as the mouse rests anywhere, so that someone
            // reading the chat has the picture without them (they stayed up for as long as the mouse was on the chat),
            // and moves on the chat never bring them back, as the chat goes down into their room once they rest.
            fireEvent.pointerMove( stage(), mouse );
            fireEvent.pointerLeave( stage(), { ...mouse, relatedTarget: chat() } );
            fireEvent.pointerMove( chat(), mouse );
            expect( hidden() ).toBe( false );
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden(), 'shown, they rest while the mouse is on the chat' ).toBe( true );
            fireEvent.pointerMove( chat(), mouse );
            act( () => { vi.advanceTimersByTime( 10_000 ); } );
            expect( hidden() ).toBe( true );

            // Back on the picture its first move brings them back, they go as it rests there, and onto the chat again they
            // stay down as it moves.
            fireEvent.pointerOut( chat(), { ...mouse, relatedTarget: stage() } );
            expect( hidden() ).toBe( true );
            fireEvent.pointerMove( stage(), mouse );
            expect( hidden() ).toBe( false );
            act( () => { vi.advanceTimersByTime( 3100 ); } );
            expect( hidden() ).toBe( true );
            fireEvent.pointerLeave( stage(), { ...mouse, relatedTarget: chat() } );
            for( let i = 0; i < 4; i++ ){
                fireEvent.pointerMove( chat(), mouse );
                act( () => { vi.advanceTimersByTime( 1000 ); } );
            }
            expect( hidden(), 'resting, they stay down while the mouse moves on the chat' ).toBe( true );

            // A move on the picture brings them back, and out of the player from the chat hides them at once.
            fireEvent.pointerOut( chat(), { ...mouse, relatedTarget: stage() } );
            fireEvent.pointerMove( stage(), mouse );
            expect( hidden() ).toBe( false );
            fireEvent.pointerLeave( stage(), { ...mouse, relatedTarget: chat() } );
            fireEvent.pointerMove( chat(), mouse );
            fireEvent.pointerOut( chat(), { ...mouse, relatedTarget: document.body } );
            expect( hidden() ).toBe( true );

            // A touch on the chat leaves the controls as they are.
            fireEvent.pointerMove( chat(), { pointerType: 'touch' } );
            expect( hidden() ).toBe( true );

            // The chat beside the picture: leaving the picture for it is leaving the picture.
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
            expect( container.querySelector( '.wplus-live-stream-theme' )!.className ).not.toContain( 'wplus-live-stream-theme--chat-on-picture' );
            fireEvent.pointerMove( stage(), mouse );
            expect( hidden() ).toBe( false );
            fireEvent.pointerLeave( stage(), { ...mouse, relatedTarget: chat() } );
            expect( hidden() ).toBe( true );
            fireEvent.pointerMove( chat(), mouse );
            expect( hidden() ).toBe( true );
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
            delete ( document as any ).exitFullscreen;
        }
    } );

    it( 'keeps the controls up while the chat over the picture is typed in on a computer once a move on the picture brought them back, never bringing them back itself, and not on a phone', async () => {
        // The stylesheet lowers that chat into the controls' room while they rest: the field moved under the words. Its
        // focus, which stays after a message is sent, keeps nothing up.
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        Element.prototype.requestFullscreen = vi.fn( async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;
        document.exitFullscreen = vi.fn( async () => {
            full = null;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;

        try {
            vi.useFakeTimers();
            for( const phone of [ false, true ] ){
                const { asClient } = fakeClient( live() );
                // A phone's full screen has the chat over an upright picture alone, held upright as its preview is.
                const { container, unmount } = render( <EasyStreamApp client={ asClient } appearance={ phone ? { chat: 'over', shape: '9:16' } : { chat: 'over' } } phone={ phone } /> );
                const hidden = () => container.querySelector( '.wplus-live-stream-bar' )!.className.includes( 'wplus-live-stream-bar--hidden' );
                const field = () => container.querySelector( '.wplus-live-stream-app__side textarea, .wplus-live-stream-app__side input' ) as HTMLElement;

                await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
                expect( container.querySelector( '.wplus-live-stream-theme' )!.className ).toContain( 'wplus-live-stream-theme--chat-on-picture' );
                fireEvent.pointerMove( stage(), { pointerType: 'mouse', clientX: 80, clientY: 300 } );
                fireEvent.focusIn( field() );
                // The field's focus rests them at once (the next test), and a move on the picture brings them back.
                expect( hidden() ).toBe( true );
                fireEvent.pointerMove( stage(), { pointerType: 'mouse', clientX: 80, clientY: 300 } );
                expect( hidden() ).toBe( false );
                // A key every two seconds, for longer than the controls stay for a mouse.
                for( let i = 0; i < 5; i++ ){
                    act( () => { vi.advanceTimersByTime( 2000 ); } );
                    fireEvent.keyDown( field(), { key: 'a' } );
                }
                expect( hidden(), phone ? 'a phone' : 'a computer' ).toBe( phone );

                if( ! phone ){
                    // A pause, the focus still in the field as after a message is sent: they go, the chat into their room.
                    act( () => { vi.advanceTimersByTime( 3100 ); } );
                    expect( hidden() ).toBe( true );
                    // And typing again leaves them down, the chat where it is.
                    fireEvent.keyDown( field(), { key: 'b' } );
                    expect( hidden() ).toBe( true );
                    // A key on the picture's own controls is not the chat's.
                    fireEvent.pointerMove( stage(), { pointerType: 'mouse', clientX: 80, clientY: 300 } );
                    act( () => { vi.advanceTimersByTime( 2000 ); } );
                    fireEvent.keyDown( container.querySelector( '.wplus-live-stream-stage' )!, { key: 'x' } );
                    act( () => { vi.advanceTimersByTime( 1100 ); } );
                    expect( hidden() ).toBe( true );
                }

                await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
                unmount();
            }
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
            delete ( document as any ).exitFullscreen;
        }
    } );

    it( 'rests the controls at once as the chat\'s field over the picture takes the focus, on a phone and on a computer', async () => {
        // Someone writing in the chat has the picture without them: on a computer they stayed up while the mouse was on
        // the chat and the field was typed in. And the chat goes down into their room at the click: over an upright
        // picture a phone's chat stands on them while they show, and as they rested a moment after the field was tapped,
        // it fell under the words being typed.
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        Element.prototype.requestFullscreen = vi.fn( async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;
        document.exitFullscreen = vi.fn( async () => {
            full = null;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;

        try {
            vi.useFakeTimers();
            for( const phone of [ true, false ] ){
                const { asClient } = fakeClient( live() );
                const { container, unmount } = render( <EasyStreamApp client={ asClient } appearance={ phone ? { chat: 'over', shape: '9:16' } : { chat: 'over' } } phone={ phone } /> );
                const hidden = () => container.querySelector( '.wplus-live-stream-bar' )!.className.includes( 'wplus-live-stream-bar--hidden' );
                const field = () => container.querySelector( '.wplus-live-stream-app__side textarea, .wplus-live-stream-app__side input' ) as HTMLElement;

                await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
                expect( container.querySelector( '.wplus-live-stream-theme' )!.className ).toContain( 'wplus-live-stream-theme--chat-on-picture' );
                expect( hidden(), 'showing as the full screen opens' ).toBe( false );
                fireEvent.focusIn( field() );
                expect( hidden(), phone ? 'a phone' : 'a computer' ).toBe( true );
                // Shown again, by a tap on the picture or a move of the mouse on it, a focus elsewhere in the chat, not a
                // field, leaves them as they are.
                if( phone ) fireEvent.pointerUp( stage(), { pointerType: 'touch' } );
                else fireEvent.pointerMove( stage(), { pointerType: 'mouse', clientX: 80, clientY: 300 } );
                expect( hidden() ).toBe( false );
                fireEvent.focusIn( container.querySelector( '.wplus-live-stream-app__side' )! );
                expect( hidden() ).toBe( false );
                // A Better Messages room's field in the chat's place, which is editable rather than an input: the same.
                const editable = document.createElement( 'div' );
                editable.setAttribute( 'contenteditable', 'true' );
                Object.defineProperty( editable, 'isContentEditable', { value: true } );
                container.querySelector( '.wplus-live-stream-app__side' )!.append( editable );
                fireEvent.focusIn( editable );
                expect( hidden(), 'a Better Messages room' ).toBe( true );

                await act( async () => { fireEvent.click( screen.getByLabelText( 'Exit full screen' ) ); } );
                unmount();
            }
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
            delete ( document as any ).exitFullscreen;
        }
    } );

    it( 'warns of a weak connection, says when it reconnects, and offers sound the browser held back', () => {
        const { client, update, asClient } = fakeClient( live( { connection: 'poor' } ) );
        render( <EasyStreamApp client={ asClient } /> );

        const chip = screen.getByText( 'Weak connection' );
        expect( chip.classList.contains( 'wplus-live-stream-top__weak--lost' ) ).toBe( false );
        update( { connection: 'lost' } );
        expect( screen.getByText( 'Weak connection' ).classList.contains( 'wplus-live-stream-top__weak--lost' ) ).toBe( true );

        // the picture said too slow for the connection: that message alone, in the middle
        update( { connection: 'poor', tooSlow: true } );
        expect( screen.queryByText( 'Weak connection' ) ).toBeNull();
        update( { tooSlow: false } );
        expect( screen.getByText( 'Weak connection' ) ).toBeTruthy();

        update( { connection: 'good', media: 'reconnecting' } );
        expect( screen.queryByText( 'Weak connection' ) ).toBeNull();
        expect( screen.getByText( 'Reconnecting…' ) ).toBeTruthy();

        update( { media: 'live', audioBlocked: true } );
        fireEvent.click( screen.getByText( 'Turn sound on' ) );
        expect( client.startAudio ).toHaveBeenCalled();
    } );

    it( 'shares the page: a copied link where there is no share sheet', async () => {
        const writeText = vi.fn( async () => {} );
        vi.stubGlobal( 'navigator', { ...navigator, share: undefined, clipboard: { writeText } } );

        const { asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } url="https://site.example/launch/" /> );

        await act( async () => { fireEvent.click( screen.getByText( 'Share' ) ); } );
        expect( writeText ).toHaveBeenCalledWith( 'https://site.example/launch/' );
        expect( screen.getByText( 'Link copied' ) ).toBeTruthy();
    } );
} );

describe( 'the screen for each moment', () => {
    it( 'counts down to a start within the week, and offers it to calendars', () => {
        vi.useFakeTimers( { now: Date.UTC( 2026, 9, 8, 12 ) } );
        const { asClient } = fakeClient();
        render( <EasyStreamApp client={ asClient } title="Launch" scheduled={ Date.now() + ( 2 * 86400 + 3 * 3600 + 5 ) * 1000 } /> );

        expect( screen.getByRole( 'timer' ).textContent ).toBe( '02days03hours00minutes05seconds' );
        act( () => { vi.advanceTimersByTime( 4000 ); } );
        expect( screen.getByRole( 'timer' ).textContent, 'one of each, in the singular' ).toBe( '02days03hours00minutes01second' );
        expect( screen.getByText( /^Starts / ) ).toBeTruthy();
        vi.useRealTimers();

        fireEvent.click( screen.getByText( 'Add to calendar' ) );
        expect( screen.getByRole( 'menuitem', { name: 'Google Calendar' } ) ).toBeTruthy();
        expect( screen.getByRole( 'menuitem', { name: /\.ics/ } ) ).toBeTruthy();
    } );

    it( 'shows only the date of a start further off, and says so once its time has passed', () => {
        const { update, asClient } = fakeClient();
        const { rerender } = render( <EasyStreamApp client={ asClient } scheduled={ Date.now() + 30 * 86400 * 1000 } /> );

        expect( screen.queryByRole( 'timer' ) ).toBeNull();
        expect( screen.getByText( /^Starts / ) ).toBeTruthy();

        rerender( <EasyStreamApp client={ asClient } scheduled={ Date.now() - 60_000 } /> );
        update( {} );
        expect( screen.getByText( 'Starting any moment now' ) ).toBeTruthy();
        expect( screen.queryByText( 'Add to calendar' ) ).toBeNull();
    } );

    it( 'says how long a stream ran once it has ended', () => {
        const { asClient } = fakeClient( { stream: { id: 's', state: 'ended', started_at: 1_000, ended_at: 1_000 + 3_735_000 } } );
        render( <EasyStreamApp client={ asClient } /> );

        expect( screen.getByText( 'This stream has ended' ) ).toBeTruthy();
        expect( screen.getByText( 'It ran for 1:02:15' ) ).toBeTruthy();
    } );

    it( 'offers to try again where a new join may help, and not where it can\'t', async () => {
        const { client, asClient } = fakeClient( { status: 'error', error: 'server' } );
        const { unmount } = render( <EasyStreamApp client={ asClient } /> );

        await act( async () => { fireEvent.click( screen.getByText( 'Try again' ) ); } );
        expect( client.start ).toHaveBeenCalledTimes( 2 );
        unmount();

        const banned = fakeClient( { status: 'error', error: 'banned' } );
        render( <EasyStreamApp client={ banned.asClient } /> );
        expect( screen.getByText( 'You cannot join this stream' ) ).toBeTruthy();
        expect( screen.queryByText( 'Try again' ) ).toBeNull();
    } );

    it( 'waits for OBS\'s picture, for a host whose stream is live from it', () => {
        const { asClient } = fakeClient( {
            ...live( { tiles: [] } ),
            you: { ...base.you!, role: 'host', mod: true },
            encoder: { url: 'https://cloud.example/easy-stream/v1/whip', key: 'esk_x' }
        } );
        render( <EasyStreamApp client={ asClient } /> );

        expect( screen.getAllByText( 'Waiting for OBS…' ).length ).toBeGreaterThan( 0 );
    } );

    it( 'tells a host to send OBS\'s picture in layers, and the size to send for what the stream takes', () => {
        const { asClient, update } = fakeClient( {
            ...live( { tiles: [] } ),
            you: { ...base.you!, role: 'host', mod: true },
            encoder: { url: 'https://cloud.example/easy-stream/v1/whip', key: 'esk_x' },
            topQuality: '1080p',
            allowed: { quality: '1440p', detail: 'high' },
            sendQuality: '1080p'
        } );
        render( <EasyStreamApp client={ asClient } /> );
        // Under the list of what to set, why.
        const steps = () => [ ...document.querySelectorAll( '.wplus-live-stream-encoder__more p' ) ].map( ( p ) => p.textContent ?? '' );

        expect( steps()[0] ).toBe( 'In the same window, set Total Layers to 3 if your OBS has it (version 32.1 or newer). OBS then also sends smaller copies of the picture, so viewers on slow connections keep watching smoothly.' );
        // Full HD with the layers under it, and the single picture everyone can take without them. Then the Advanced
        // output mode, which alone has Keyframe Interval, and Max B-frames of its own.
        expect( steps()[1] ).toMatch( /^In Settings → Video, set Output \(Scaled\) Resolution to 1920×1080 and 30 FPS.+Without layers, 1280×720/ );
        expect( steps()[2] ).toMatch( /^In Settings → Output, choose the Advanced output mode.+4,500 kbps \(2,500 kbps without layers\), Keyframe Interval to 1 s and Max B-frames to 0/ );

        update( { sendQuality: '720p' } );
        expect( steps()[1] ).toMatch( /^For everyone to watch smoothly, set Output \(Scaled\) Resolution to 1280×720 and 30 FPS/ );
        expect( steps()[2] ).toMatch( /about 2,500 kbps, Keyframe Interval to 1 s and Max B-frames to 0/ );
        // In High detail: the choice's bitrate, which each viewer is weighted by (CHOICE_KBPS),
        // and the single 720p picture without layers at HD Standard's.
        for( const [ sendQuality, size, bitrate ] of [
            [ '720p', '1280×720', '4,500' ], [ '1080p', '1920×1080', '7,500' ]
        ] as const ){
            update( { sendQuality, sendDetail: 'high' } );
            expect( steps()[1], sendQuality ).toContain( size + ' and 30 FPS' );
            expect( steps()[2], sendQuality ).toContain( 'about ' + bitrate + ' kbps (2,500 kbps without layers), Keyframe Interval to 1 s and Max B-frames to 0' );
            expect( Number( bitrate.replace( ',', '' ) ), sendQuality ).toBe( CHOICE_KBPS[ sendQuality ].high );
        }
        // The numbers a starting point, for each to try on their own stream.
        expect( steps()[3] ).toBe( 'These settings are a starting point. Try them on your own stream and connection: watch it from another device, and change the bitrate, Total Layers or the preset until it plays smoothly.' );
        expect( steps() ).toHaveLength( 4 );
    } );

    it( 'writes the bitrates OBS is told as the page\'s language writes numbers', () => {
        document.documentElement.lang = 'de';
        try {
            const { asClient, update } = fakeClient( {
                ...live( { tiles: [] } ),
                you: { ...base.you!, role: 'host', mod: true },
                encoder: { url: 'https://cloud.example/easy-stream/v1/whip', key: 'esk_x' },
                topQuality: '1080p',
                allowed: { quality: '1440p', detail: 'high' },
                sendQuality: '1080p',
                sendDetail: 'high'
            } );
            render( <EasyStreamApp client={ asClient } /> );
            const step = () => document.querySelectorAll( '.wplus-live-stream-encoder__more p' )[2]?.textContent ?? '';
            expect( document.querySelector( '.wplus-live-stream-settings' )!.textContent ).toContain( '7.500 kbps' );
            expect( step() ).toContain( 'about 7.500 kbps (2.500 kbps without layers)' );
            update( { sendQuality: '720p', sendDetail: 'standard' } );
            expect( step() ).toContain( 'about 2.500 kbps, Keyframe Interval' );
        } finally {
            document.documentElement.lang = '';
        }
    } );
} );

describe( 'times and calendars', () => {
    it( 'reads a length of time as a clock does', () => {
        expect( [ clock( 4_000 ), clock( 65_000 ), clock( 3_735_000 ), clock( -5 ) ] ).toEqual( [ '0:04', '1:05', '1:02:15', '0:00' ] );
        expect( until( 1_000 + ( 86400 + 3661 ) * 1000, 1_000 ) ).toEqual( { days: 1, hours: 1, minutes: 1, seconds: 1 } );
    } );

    it( 'writes an .ics event a calendar reads, its text escaped', () => {
        const start = Date.UTC( 2026, 9, 10, 18, 0, 0 );
        const ics = icsFile( { title: 'Launch; Q&A, live', start, url: 'https://site.example/launch/', uid: 'u1@site.example' }, Date.UTC( 2026, 9, 8 ) );

        expect( ics ).toContain( '\r\nDTSTART:20261010T180000Z\r\n' );
        expect( ics ).toContain( '\r\nDTEND:20261010T190000Z\r\n' );
        expect( ics ).toContain( '\r\nSUMMARY:Launch\\; Q&A\\, live\r\n' );
        expect( ics.startsWith( 'BEGIN:VCALENDAR\r\n' ) ).toBe( true );
        expect( googleCalendarUrl( { title: 'Launch', start, url: 'https://site.example/launch/' } ) )
            .toBe( 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Launch&dates=20261010T180000Z%2F20261010T190000Z&details=https%3A%2F%2Fsite.example%2Flaunch%2F' );
    } );
} );
