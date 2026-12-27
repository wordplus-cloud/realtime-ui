import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import type {EasyStreamState, Tile} from "@wordplus/realtime-client/streams";
import {EasyStreamApp} from "../../src/components/streams/index.ts";
import {byTip, fakeClient} from "./fake.tsx";

// The host's studio: the source, the devices, going live with 3-2-1, the bar and the status while live,
// OBS, the guests, and the summary at the end.

beforeEach( () => window.localStorage.clear() );
afterEach( () => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
} );

const host = { identity: 'u:1', role: 'host' as const, name: 'Host', chat: 'write' as const, mod: true };
const liveStream = { id: 's', state: 'live' as const, started_at: Date.now() - 125_000, ended_at: null };
const flush = () => act( async () => {} );

describe( 'the studio', () => {
    it( 'offers the camera or OBS, sets up the devices, and goes live after 3, 2, 1', async () => {
        const { client, asClient } = fakeClient( { you: host } );
        render( <EasyStreamApp client={ asClient } /> );

        await act( async () => { fireEvent.click( screen.getByText( 'Turn on camera and microphone' ) ); } );
        expect( client.startPreview ).toHaveBeenCalled();
        expect( screen.getByText( 'Preview: only you can see this' ) ).toBeTruthy();

        // The devices, by name.
        await flush();
        const cameras = screen.getByLabelText( 'Video', { selector: 'select' } ) as HTMLSelectElement;
        expect( [ ...cameras.options ].map( ( o ) => o.text ) ).toEqual( [ 'Chosen by the system', 'FaceTime HD Camera', 'Studio Display Camera' ] );
        expect( screen.getByLabelText( 'Sound', { selector: 'select' } ) ).toBeTruthy();

        vi.useFakeTimers();
        // A switch in a row of its own, as the devices and the quality.
        const checkbox = screen.getByRole( 'switch', { name: 'Count down 3, 2, 1 before going live' } ) as HTMLInputElement;
        expect( checkbox.checked ).toBe( true );
        expect( checkbox.closest( '.wplus-live-stream-setup__row' )?.textContent ).toContain( 'Countdown' );

        fireEvent.click( screen.getByText( 'Go live' ) );
        expect( document.querySelector( '.wplus-live-stream-going__number' )?.textContent ).toBe( '3' );
        act( () => { vi.advanceTimersByTime( 1000 ); } );
        expect( document.querySelector( '.wplus-live-stream-going__number' )?.textContent ).toBe( '2' );
        expect( client.goLive ).not.toHaveBeenCalled();
        act( () => { vi.advanceTimersByTime( 2000 ); } );
        expect( client.goLive ).toHaveBeenCalledTimes( 1 );
        expect( document.querySelector( '.wplus-live-stream-going' ) ).toBeNull();
    } );

    it( 'lets the host stop the countdown, or go live at once without it, remembering that', async () => {
        const { client, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        vi.useFakeTimers();
        fireEvent.click( screen.getByText( 'Go live' ) );
        fireEvent.click( screen.getByText( 'Cancel' ) );
        act( () => { vi.advanceTimersByTime( 5000 ); } );
        expect( client.goLive ).not.toHaveBeenCalled();

        fireEvent.click( screen.getByLabelText( 'Count down 3, 2, 1 before going live' ) );
        expect( window.localStorage.getItem( 'wordplus-stream:countdown' ) ).toBe( 'false' );
        await act( async () => { fireEvent.click( screen.getByText( 'Go live' ) ); } );
        expect( client.goLive ).toHaveBeenCalledTimes( 1 );
    } );

    it( 'switches the camera and microphone, and opens the same ones next time', async () => {
        const { client, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        const { unmount } = render( <EasyStreamApp client={ asClient } /> );
        await flush();

        await act( async () => { fireEvent.change( screen.getByLabelText( 'Video', { selector: 'select' } ), { target: { value: 'cam-2' } } ); } );
        expect( client.useDevice ).toHaveBeenCalledWith( 'camera', 'cam-2' );
        expect( window.localStorage.getItem( 'wordplus-stream:camera' ) ).toBe( '"cam-2"' );

        // From the bar's menu too.
        fireEvent.click( screen.getByLabelText( 'Choose a microphone' ) );
        await act( async () => { fireEvent.click( screen.getByRole( 'menuitemradio', { name: 'Shure MV7' } ) ); } );
        expect( client.useDevice ).toHaveBeenCalledWith( 'microphone', 'mic-2' );
        unmount();

        const next = fakeClient( { you: host } );
        render( <EasyStreamApp client={ next.asClient } /> );
        expect( next.client.useDevice ).toHaveBeenCalledWith( 'camera', 'cam-2' );
        expect( next.client.useDevice ).toHaveBeenCalledWith( 'microphone', 'mic-2' );
    } );

    it( 'sends original sound for music, from the preview and from the microphone\'s menu, and keeps it for next time', async () => {
        const { client, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        const { unmount } = render( <EasyStreamApp client={ asClient } /> );
        await flush();
        // Speech until chosen: the RTC client's own.
        expect( client.setOriginalSound ).not.toHaveBeenCalled();

        // In the preview, Voice and Music both shown, each with what it means.
        const voice = screen.getByRole( 'radio', { name: /^Voice/ } ) as HTMLInputElement;
        const original = screen.getByRole( 'radio', { name: /^Music/ } ) as HTMLInputElement;
        expect( voice.checked ).toBe( true );
        expect( original.checked ).toBe( false );
        expect( screen.getByRole( 'radiogroup', { name: 'Voice or music' } ).contains( original ) ).toBe( true );
        // Right under the Sound row it belongs to.
        const rows = [ ...document.querySelectorAll( '.wplus-live-stream-setup > .wplus-live-stream-setup__row' ) ];
        const sound = rows.findIndex( ( r ) => r.querySelector( 'label' )?.textContent === 'Sound' );
        expect( rows[ sound + 1 ]?.getAttribute( 'aria-label' ) ).toBe( 'Voice or music' );
        expect( screen.getByText( 'The microphone as it hears, in stereo, with no echo or noise removal. Use headphones, so the speakers do not echo into it.' ) ).toBeTruthy();
        await act( async () => { fireEvent.click( original ); } );
        expect( client.setOriginalSound ).toHaveBeenLastCalledWith( true );
        expect( original.checked ).toBe( true );
        expect( window.localStorage.getItem( 'wordplus-stream:original-sound' ) ).toBe( 'true' );

        // In the microphone's menu of the bar, with one microphone too: back to speech.
        fireEvent.click( screen.getByLabelText( 'Choose a microphone' ) );
        expect( screen.getByRole( 'menuitemradio', { name: /^Music/ } ).getAttribute( 'aria-checked' ) ).toBe( 'true' );
        await act( async () => { fireEvent.click( screen.getByRole( 'menuitemradio', { name: /^Voice/ } ) ); } );
        expect( client.setOriginalSound ).toHaveBeenLastCalledWith( false );
        expect( window.localStorage.getItem( 'wordplus-stream:original-sound' ) ).toBe( 'false' );
        await act( async () => { fireEvent.click( original ); } );
        unmount();

        // The next studio opens it so.
        const next = fakeClient( { you: host } );
        render( <EasyStreamApp client={ next.asClient } /> );
        expect( next.client.setOriginalSound ).toHaveBeenCalledWith( true );
    } );

    it( 'offers music in stereo or not and with loss protection or not where music goes out, and keeps both for next time', async () => {
        const { client, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        const { unmount } = render( <EasyStreamApp client={ asClient } /> );
        await flush();
        // Both on until chosen, and nothing asked of the client.
        expect( client.setMusicSound ).not.toHaveBeenCalled();
        const stereo = () => screen.queryByRole( 'switch', { name: 'Stereo' } ) as HTMLInputElement | null;
        const protection = () => screen.queryByRole( 'switch', { name: 'Loss protection' } ) as HTMLInputElement | null;

        // In speech with no screen shared, nothing of music goes out: no row.
        expect( stereo() ).toBeNull();

        // A screen shared: its sound goes as music does.
        await act( async () => { await asClient.setScreenShare( true ); } );
        expect( stereo()!.checked ).toBe( true );
        expect( protection()!.checked ).toBe( true );
        expect( screen.getByText( /so a lost one is filled in\. Music goes at 96 kbps/ ) ).toBeTruthy();
        await act( async () => { await asClient.setScreenShare( false ); } );
        expect( stereo() ).toBeNull();

        // Music: right under Voice or music.
        await act( async () => { fireEvent.click( screen.getByRole( 'radio', { name: /^Music/ } ) ); } );
        const rows = [ ...document.querySelectorAll( '.wplus-live-stream-setup > .wplus-live-stream-setup__row' ) ];
        const choice = rows.findIndex( ( r ) => r.getAttribute( 'aria-label' ) === 'Voice or music' );
        expect( rows[ choice + 1 ]?.contains( stereo() ) ).toBe( true );

        await act( async () => { fireEvent.click( protection()! ); } );
        expect( client.setMusicSound ).toHaveBeenLastCalledWith( { red: false } );
        expect( protection()!.checked ).toBe( false );
        expect( screen.getByText( 'Music goes at 128 kbps, and a lost packet can be heard as a short gap.' ) ).toBeTruthy();
        await act( async () => { fireEvent.click( stereo()! ); } );
        expect( client.setMusicSound ).toHaveBeenLastCalledWith( { stereo: false } );
        expect( window.localStorage.getItem( 'wordplus-stream:music-stereo' ) ).toBe( 'false' );
        expect( window.localStorage.getItem( 'wordplus-stream:music-red' ) ).toBe( 'false' );
        unmount();

        // The next studio opens it so, before the microphone opens for music, so it opens once in one channel.
        const next = fakeClient( { you: host } );
        render( <EasyStreamApp client={ next.asClient } /> );
        expect( next.client.setMusicSound ).toHaveBeenCalledWith( { stereo: false, red: false } );
        expect( next.client.setMusicSound.mock.invocationCallOrder[0] ).toBeLessThan( next.client.setOriginalSound.mock.invocationCallOrder[0]! );
        window.localStorage.removeItem( 'wordplus-stream:music-stereo' );
        window.localStorage.removeItem( 'wordplus-stream:music-red' );
        window.localStorage.removeItem( 'wordplus-stream:original-sound' );
    } );

    it( 'says so when the microphone cannot be opened for original sound, and leaves it as it was', async () => {
        const { client, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        client.setOriginalSound.mockImplementation( async () => false );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        await act( async () => { fireEvent.click( screen.getByRole( 'radio', { name: /^Music/ } ) ); } );
        expect( ( screen.getByRole( 'radio', { name: /^Music/ } ) as HTMLInputElement ).checked ).toBe( false );
        expect( screen.getByRole( 'alert' ) ).toBeTruthy();
    } );

    it( 'while live: the bar, the time, the viewers and their peak, how the picture goes out, and the keys', async () => {
        const { client, update, asClient } = fakeClient( {
            you: host, stream: { ...liveStream, started_at: Date.now() - 125_000 }, devices: { camera: true, microphone: true }, viewers: 12, tally: { peak: 30, messages: 4, reactions: 9 }
        } );
        client.sendingStats.mockResolvedValue( { width: 1280, height: 720, fps: 30, kbps: 2412, limited: null } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( screen.getByText( 'You are live' ) ).toBeTruthy();
        expect( byTip( 'Time on air' ).textContent ).toBe( 'Live 2:05' );
        expect( byTip( 'The most watching at once since you went live' ).textContent ).toBe( 'Peak 30' );
        expect( screen.getByText( 'Good connection' ) ).toBeTruthy();
        // Shown while as many watch as at the peak too, never under those watching.
        act( () => { update( { viewers: 31 } ); } );
        expect( byTip( 'The most watching at once since you went live' ).textContent ).toBe( 'Peak 31' );
        act( () => { update( { viewers: 12 } ); } );

        // A cap from the cloud isn't said on the count until it is reached ("up to 50 viewers is not actual"); then "full".
        act( () => { update( { audience: 50 } ); } );
        expect( document.querySelector( '.wplus-live-stream-studio__status' )?.textContent ).not.toMatch( /up to/i );
        expect( byTip( 'The most watching at once since you went live' ).textContent ).toBe( 'Peak 30' );
        act( () => { update( { audience: 12 } ); } );
        const full = byTip( 'The stream is full: it takes 12 viewers, and the next ones wait for a place.' );
        expect( full.textContent ).toBe( '12 watchingfull' );
        expect( full.className ).toContain( 'wplus-live-stream-chip--warn' );
        act( () => { update( { audience: null } ); } );
        expect( screen.getByText( '720p · 30 fps · 2.4 Mbps' ) ).toBeTruthy();
        expect( screen.getByRole( 'button', { name: 'Share screen' } ).getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'Share screen' );

        // The plan's credits, the bought and a month's borrowing all used, as the cloud says, from a cloud that says no
        // unmetered viewers: new viewers cannot join, with the way to buy more.
        const warning = () => document.querySelector<HTMLElement>( '.wplus-live-stream-studio__status .wplus-live-stream-chip--warn' );
        expect( warning() ).toBeNull();
        act( () => { update( { usage: { included_left_seconds: 0, credits_left: 0, borrowed_seconds: 300_000, admit: false, buy_url: 'https://www.wordplus.cloud/credits', at: 1 } } ); } );
        const spent = warning()!;
        expect( spent.getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'Your credits are used up, and so is what you may borrow. Those watching stay, and nobody new can join until you buy more.' );
        expect( spent.textContent ).toBe( 'New viewers cannot joinBuy credits' );
        expect( spent.querySelector( 'a' )?.getAttribute( 'href' ) ).toBe( 'https://www.wordplus.cloud/credits' );
        // With the site's unmetered viewers, who still join.
        act( () => { update( { usage: { included_left_seconds: 0, credits_left: 0, borrowed_seconds: 300_000, admit: false, unmetered_viewers: 50, buy_url: 'https://www.wordplus.cloud/credits', at: 2 } } ); } );
        expect( warning()!.getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'Your credits are used up, and so is what you may borrow. Up to 50 viewers at once still join, and those above wait until you buy more. Those watching are never cut off.' );
        expect( warning()!.textContent ).toBe( 'Viewers above 50 cannot joinBuy credits' );
        act( () => { update( { usage: { included_left_seconds: 0, credits_left: 500, admit: true, unmetered_viewers: 50, buy_url: 'https://www.wordplus.cloud/credits', at: 3 } } ); } );
        expect( warning() ).toBeNull();

        // Live from the browser: no Stream from OBS, so no More menu, which held it alone (sources.test.tsx).
        expect( screen.queryByLabelText( 'More' ) ).toBeNull();
        expect( screen.queryByText( 'Stream from OBS or another app' ) ).toBeNull();

        // ⌘/Ctrl+D and ⌘/Ctrl+E, as in calls.
        await act( async () => { fireEvent.keyDown( document, { key: 'd', metaKey: true } ); } );
        expect( client.setMicrophone ).toHaveBeenCalledWith( false );
        await act( async () => { fireEvent.keyDown( document, { key: 'e', ctrlKey: true } ); } );
        expect( client.setCamera ).toHaveBeenCalledWith( false );

        // Both off, the buttons stay, to turn them on again.
        expect( byTip( 'Unmute the microphone (⌘/Ctrl+D)' ) ).toBeTruthy();
        await act( async () => { fireEvent.click( byTip( 'Turn on the camera (⌘/Ctrl+E)' ) ); } );
        expect( client.setCamera ).toHaveBeenLastCalledWith( true );

        // What holds the picture back.
        client.sendingStats.mockResolvedValue( { width: 640, height: 360, fps: 24, kbps: 600, limited: 'bandwidth' } as any );
        update( { connection: 'good' } );
        await act( async () => { await new Promise( ( r ) => setTimeout( r, 2100 ) ); } );
        expect( screen.getByText( 'Your connection is holding the picture back' ) ).toBeTruthy();
    }, 10_000 );

    it( 'shows the host their own front camera as their viewers get it, never mirrored', async () => {
        const camera = { attach: vi.fn(), detach: vi.fn(), sid: 'TR_v', mediaStreamTrack: { id: 'v' } } as unknown as NonNullable<Tile['camera']>;
        const mine : Tile = { identity: 'u:1', name: 'Host', role: 'host', local: true, camera, screen: null, audio: [], micMuted: false, speaking: false, encoder: false };
        const { asClient } = fakeClient( { you: host, stream: liveStream, media: 'live', tiles: [ mine ], devices: { camera: true, microphone: true }, facing: 'user' } );
        const { container } = render( <EasyStreamApp client={ asClient } /> );
        await flush();

        const video = container.querySelector( '.wplus-live-stream-tile video' );
        expect( video ).toBeTruthy();
        expect( camera.attach ).toHaveBeenCalledWith( video );
        expect( container.querySelector( '.wplus-live-stream-video--mirrored' ) ).toBeNull();
    } );

    it( 'shows the host everything that goes out, from its figures or the player\'s menu: each layer, the sound, the way out', async () => {
        const camera = { attach: vi.fn(), detach: vi.fn(), sid: 'TR_v', mediaStreamTrack: { id: 'v' } } as unknown as NonNullable<Tile['camera']>;
        const mine : Tile = { identity: 'u:1', name: 'Host', role: 'host', local: true, camera, screen: null, audio: [], micMuted: false, speaking: false, encoder: false };
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, media: 'live', tiles: [ mine ], devices: { camera: true, microphone: true } } );
        const layer = { targetKbps: null, resentKbps: 0, limited: null, encoder: 'VideoToolbox', hardware: true, lossPct: 0, rttMs: 120, nacks: 1, plis: 0, firs: 0 };
        client.sendingDetail.mockResolvedValue( {
            at: 1,
            video: [ {
                source: 'camera', codec: 'H264', capture: { width: 1280, height: 720, fps: 30 }, kbps: 1400, limitedMs: { bandwidth: 750, cpu: 2500, other: 0 },
                layers: [
                    { ...layer, rid: 'f', active: true, width: 1280, height: 720, fps: 30, kbps: 1200, targetKbps: 1500, resentKbps: 40, limited: 'cpu', lossPct: 2.1, rttMs: 118, nacks: 4, plis: 1 },
                    { ...layer, rid: 'h', active: false, width: 0, height: 0, fps: 0, kbps: 0 },
                    // Just on, before its first frame.
                    { ...layer, rid: 'm', active: true, width: 0, height: 0, fps: 0, kbps: 0 },
                    { ...layer, rid: 'q', active: true, width: 640, height: 360, fps: 30, kbps: 200, lossPct: 0.5 }
                ]
            } ],
            audio: { codec: 'opus', kbps: 32, lossPct: 0.4, jitterMs: 2, rttMs: 120, level: 0.31, muted: false },
            transport: { protocol: 'udp', relayed: false, relayProtocol: null, rttMs: 117, availableKbps: 3250 }
        } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        // The player's menu has the statistics alone: a picture of this window's own has no quality to choose.
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        expect( screen.queryAllByRole( 'menuitemradio' ) ).toEqual( [] );
        fireEvent.click( screen.getByRole( 'menuitem', { name: 'Statistics' } ) );
        await flush();

        const panel = screen.getByRole( 'region', { name: 'Statistics' } );
        const section = ( title : string ) => [ ...panel.querySelectorAll( '.wplus-live-stream-stats__section' ) ].find( ( s ) => s.querySelector( 'h3' )?.textContent === title )!;
        const rows = ( title : string ) => Object.fromEntries( [ ...section( title ).querySelectorAll( '.wplus-live-stream-stats__row' ) ].map( ( r ) => [ r.querySelector( 'dt' )?.textContent, r.querySelector( 'dd' )?.textContent ] ) );
        // What the host chose first, then what goes out.
        expect( [ ...panel.querySelectorAll( 'h3' ) ].map( ( h ) => h.textContent ).slice( 0, 2 ) ).toEqual( [ 'Your settings', 'Sending the camera' ] );
        expect( rows( 'Your settings' ) ).toEqual( { 'Sound': 'Voice', 'Best quality': '720p', 'Detail': 'Standard', 'Screen': 'Off' } );
        expect( rows( 'Sending the camera' ) ).toEqual( {
            'Captured': '1280×720 · 30 fps',
            'Codec': 'H264, VideoToolbox, in hardware',
            'Bitrate': '1,400 kbps',
            'Layer 720p': '1280×720 · 30 fps · 1,200 kbps',
            'Layer h': 'Off, no viewer needs it',
            'Layer m': '–',
            'Layer 360p': '640×360 · 30 fps · 200 kbps',
            'Held back by': 'The computer',
            'Time held back': 'Computer 2.5 s, connection 0.8 s',
            'Packet loss': '2.1%',
            'Round trip': '118 ms',
            'Sent again': '40 kbps',
            'Repairs asked': '7 NACK, 1 PLI, 0 FIR'
        } );
        expect( rows( 'Sending the sound' ) ).toEqual( { 'Codec': 'opus', 'Level': '31%', 'Bitrate': '32 kbps', 'Packet loss': '0.4%', 'Jitter': '2 ms', 'Round trip': '120 ms' } );
        // Nothing arrives for a host alone: the way out is the connection.
        expect( rows( 'Connection' ) ).toMatchObject( { 'Transport': 'UDP', 'Round trip': '117 ms', 'Upload estimate': '3,250 kbps' } );
        expect( panel.textContent ).not.toContain( 'Nothing arrives yet' );

        // The button among the figures while live closes and opens the same panel.
        const button = screen.getByRole( 'button', { name: 'Hide statistics' } );
        expect( button.getAttribute( 'aria-pressed' ) ).toBe( 'true' );
        fireEvent.click( button );
        expect( screen.queryByRole( 'region', { name: 'Statistics' } ) ).toBeNull();
        fireEvent.click( screen.getByRole( 'button', { name: 'Statistics' } ) );
        expect( screen.getByRole( 'region', { name: 'Statistics' } ) ).toBeTruthy();
        expect( client.sendingDetail ).toHaveBeenCalled();
    } );

    it( 'shows the host their settings and each sound as it goes out, a shared screen\'s beside the microphone', async () => {
        const camera = { attach: vi.fn(), detach: vi.fn(), sid: 'TR_v', mediaStreamTrack: { id: 'v' } } as unknown as NonNullable<Tile['camera']>;
        const mine : Tile = { identity: 'u:1', name: 'Host', role: 'host', local: true, camera, screen: null, audio: [], micMuted: false, speaking: false, encoder: false };
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, media: 'live', tiles: [ mine ], devices: { camera: true, microphone: true }, originalSound: true, musicRed: false, screenSharing: true, sendQuality: '720p' } );
        const sound = { kbps: 128, lossPct: 0, jitterMs: 1, rttMs: 90, level: 0.2, muted: false };
        const mic = { ...sound, source: 'microphone', codec: 'opus', red: false, maxKbps: 128, stereo: true };
        const screenSound = { ...sound, source: 'screen', codec: 'opus', red: true, maxKbps: 96, stereo: false };
        client.sendingDetail.mockResolvedValue( { at: 1, video: [], audio: mic, sounds: [ mic, screenSound ], transport: null } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        fireEvent.click( screen.getByLabelText( 'Settings' ) );
        fireEvent.click( screen.getByRole( 'menuitem', { name: 'Statistics' } ) );
        await flush();

        const panel = screen.getByRole( 'region', { name: 'Statistics' } );
        const section = ( title : string ) => [ ...panel.querySelectorAll( '.wplus-live-stream-stats__section' ) ].find( ( s ) => s.querySelector( 'h3' )?.textContent === title )!;
        const rows = ( title : string ) => Object.fromEntries( [ ...section( title ).querySelectorAll( '.wplus-live-stream-stats__row' ) ].map( ( r ) => [ r.querySelector( 'dt' )?.textContent, r.querySelector( 'dd' )?.textContent ] ) );
        expect( rows( 'Your settings' ) ).toEqual( { 'Sound': 'Music', 'Stereo': 'On', 'Loss protection': 'Off', 'Best quality': '720p', 'Detail': 'Standard', 'Screen': 'On' } );
        expect( rows( 'Sending the sound' ) ).toMatchObject( { 'Codec': 'opus', 'Channels': 'Stereo', 'Level': '20%', 'Cap': '128 kbps' } );
        expect( rows( 'Sending the sound of the screen' ) ).toMatchObject( { 'Codec': 'opus in RED', 'Channels': 'Mono', 'Cap': '96 kbps' } );
        expect( rows( 'Sending the sound of the screen' ).Level ).toBeUndefined();
    } );

    it( 'changes music while live from the menu of Sound, keeping what the engine answers is in effect', async () => {
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, media: 'live', devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        const menu = () => fireEvent.click( screen.getByLabelText( 'Choose a microphone' ) );

        // In speech with no screen shared, nothing of music in the menu.
        menu();
        expect( screen.queryByRole( 'menuitemcheckbox', { name: /^Stereo/ } ) ).toBeNull();
        await act( async () => { fireEvent.click( screen.getByRole( 'menuitemradio', { name: /^Music/ } ) ); } );

        // Music: both on, and each a switch of its own.
        menu();
        expect( screen.getByRole( 'menuitemcheckbox', { name: /^Stereo/ } ).getAttribute( 'aria-checked' ) ).toBe( 'true' );
        const protection = screen.getByRole( 'menuitemcheckbox', { name: /^Loss protection/ } );
        expect( protection.getAttribute( 'aria-checked' ) ).toBe( 'true' );
        expect( protection.textContent ).toContain( '96 kbps, a lost packet filled in' );
        await act( async () => { fireEvent.click( protection ); } );
        expect( client.setMusicSound ).toHaveBeenLastCalledWith( { red: false } );
        expect( window.localStorage.getItem( 'wordplus-stream:music-red' ) ).toBe( 'false' );
        menu();
        expect( screen.getByRole( 'menuitemcheckbox', { name: /^Loss protection/ } ).getAttribute( 'aria-checked' ) ).toBe( 'false' );
        expect( screen.getByRole( 'menuitemcheckbox', { name: /^Loss protection/ } ).textContent ).toContain( '128 kbps' );

        // A sound that could not go out again: the engine keeps the choice before, which is kept here, and said.
        client.setMusicSound.mockImplementationOnce( async () => ( { stereo: true, red: false } ) );
        await act( async () => { fireEvent.click( screen.getByRole( 'menuitemcheckbox', { name: /^Stereo/ } ) ); } );
        expect( window.localStorage.getItem( 'wordplus-stream:music-stereo' ) ).toBe( 'true' );
        expect( screen.getByRole( 'alert' ) ).toBeTruthy();
    } );

    it( 'says nothing of a pause while nobody has the video on screen: the quality chosen, as when it goes out', async () => {
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, viewers: 3, devices: { camera: true, microphone: true } } );
        client.sendingStats.mockResolvedValue( { width: 0, height: 0, fps: 0, kbps: 0, limited: null, paused: true } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        // Viewers are what a stream costs: a stream said to be paused would raise the question.
        const status = document.querySelector( '.wplus-live-stream-studio__status' ) as HTMLElement;
        expect( status.textContent ).not.toMatch( /paus/i );
        expect( screen.getByText( '720p' ).className ).toBe( 'wplus-live-stream-studio__numbers' );
        expect( screen.getByText( 'Good connection' ) ).toBeTruthy();

        client.sendingStats.mockResolvedValue( { width: 1280, height: 720, fps: 30, kbps: 2412, limited: null } as any );
        await act( async () => { await new Promise( ( r ) => setTimeout( r, 2100 ) ); } );
        expect( screen.getByText( '720p · 30 fps · 2.4 Mbps' ) ).toBeTruthy();
    }, 10_000 );

    it( 'shows in its numbers when less than the quality chosen goes out, because no player needs more', async () => {
        // Live at Full HD, which the engine keeps while live.
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, topQuality: '1080p', sendQuality: '1080p', devices: { camera: true, microphone: true } } );
        client.sendingStats.mockResolvedValue( { width: 1280, height: 720, fps: 30, kbps: 2412, limited: null, held: true } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        const numbers = screen.getByText( '720p of 1080p · 30 fps · 2.4 Mbps' );
        expect( numbers.getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'Viewers get 1080p when one watches in a big window or full screen.' );
        // No chip of its own.
        expect( screen.queryByText( /no player/ ) ).toBeNull();

        client.sendingStats.mockResolvedValue( { width: 1920, height: 1080, fps: 30, kbps: 4400, limited: null } as any );
        await act( async () => { await new Promise( ( r ) => setTimeout( r, 2100 ) ); } );
        expect( screen.getByText( '1080p · 30 fps · 4.4 Mbps' ).hasAttribute( 'data-wplus-live-stream-tip' ) ).toBe( false );
    }, 10_000 );

    it( 'doesn\'t blame the connection in the first seconds live, while the browser finds what it takes', async () => {
        const { client, asClient } = fakeClient( { you: host, stream: { ...liveStream, started_at: Date.now() - 3000 }, devices: { camera: true, microphone: true } } );
        client.sendingStats.mockResolvedValue( { width: 640, height: 360, fps: 30, kbps: 600, limited: 'bandwidth' } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( screen.queryByText( 'Your connection is holding the picture back' ) ).toBeNull();
        expect( screen.getByText( 'Good connection' ) ).toBeTruthy();
    } );

    it( 'says the computer is busy when that is what reduces the picture, though the media server rates the connection poor', async () => {
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, connection: 'poor', devices: { camera: true, microphone: true } } );
        client.sendingStats.mockResolvedValue( { width: 640, height: 360, fps: 30, kbps: 600, limited: 'cpu' } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( screen.getByText( 'Your computer is busy: the picture is reduced' ) ).toBeTruthy();
        expect( screen.queryByText( 'Weak connection' ) ).toBeNull();
    } );

    it( 'says what this computer sends at most, while it is less than the host chose, and not of a stream from OBS', async () => {
        const said = async ( state : Partial<EasyStreamState>, limited : 'cpu' | null = null ) => {
            const { client, asClient } = fakeClient( { you: host, stream: liveStream, sendQuality: '2160p', sendDetail: 'high', devices: { camera: true, microphone: true }, ...state } );
            client.sendingStats.mockResolvedValue( { width: 2560, height: 1440, fps: 30, kbps: 9500, limited } as any );
            client.encoderStats.mockResolvedValue( { width: 2560, height: 1440, fps: 30, kbps: 9500, limited: null } as any );
            const view = render( <EasyStreamApp client={ asClient } /> );
            await flush();
            const found = [ 'This computer sends up to 1440p', 'Your computer is busy: the picture is reduced', 'Good connection' ].filter( ( t ) => screen.queryByText( t ) );
            view.unmount();
            return found;
        };
        expect( await said( {} ) ).toEqual( [ 'Good connection' ] );
        expect( await said( { lowered: '1440p' } ) ).toEqual( [ 'This computer sends up to 1440p' ] );
        expect( await said( { lowered: '1440p' }, 'cpu' ) ).toEqual( [ 'Your computer is busy: the picture is reduced' ] );
        expect( await said( { lowered: '1440p', encoder: { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_x' }, devices: { camera: false, microphone: false } } ) ).not.toContain( 'This computer sends up to 1440p' );
    } );

    it( 'ends the stream only after asking, in its own dialog', async () => {
        const { client, asClient } = fakeClient( { you: host, stream: liveStream, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );

        await act( async () => { fireEvent.click( screen.getByText( 'End stream' ) ); } );
        expect( screen.getByRole( 'dialog', { name: 'End the stream for everyone?' } ) ).toBeTruthy();
        await act( async () => { fireEvent.click( screen.getByText( 'Cancel' ) ); } );
        expect( client.end ).not.toHaveBeenCalled();

        await act( async () => { fireEvent.click( screen.getByText( 'End stream' ) ); } );
        await act( async () => { fireEvent.click( screen.getByText( 'End for everyone' ) ); } );
        expect( client.end ).toHaveBeenCalled();
    } );

    it( 'warns before the page is left while live, and keeps the screen awake', async () => {
        const request = vi.fn( async () => ( { release: vi.fn( async () => {} ) } ) );
        vi.stubGlobal( 'navigator', { ...navigator, wakeLock: { request } } );
        const { update, asClient } = fakeClient( { you: host, stream: liveStream, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( request ).toHaveBeenCalledWith( 'screen' );
        const leaving = new Event( 'beforeunload', { cancelable: true } );
        window.dispatchEvent( leaving );
        expect( leaving.defaultPrevented ).toBe( true );

        update( { stream: { ...liveStream, state: 'ended', ended_at: Date.now() } } );
        const after = new Event( 'beforeunload', { cancelable: true } );
        window.dispatchEvent( after );
        expect( after.defaultPrevented ).toBe( false );
    } );

    it( 'warns before leaving a stream this window sent with everything off for now, and tells the host nothing is going out', async () => {
        const { asClient } = fakeClient( { you: host, stream: liveStream, media: 'live', tiles: [], sentHere: true } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        const leaving = new Event( 'beforeunload', { cancelable: true } );
        window.dispatchEvent( leaving );
        expect( leaving.defaultPrevented ).toBe( true );
        expect( screen.getByText( 'You are live, but nothing is going out' ) ).toBeTruthy();
        expect( screen.queryByText( 'Waiting for the picture of the host…' ) ).toBeNull();
    } );

    it( 'sums a stream up at its end, with the way to go live again right under it', async () => {
        const { update, asClient } = fakeClient( { you: host, stream: liveStream, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );

        update( {
            stream: { ...liveStream, started_at: 1_000, state: 'ended', ended_at: 1_000 + 3_735_000 },
            devices: { camera: false, microphone: false },
            tally: { peak: 1240, messages: 87, reactions: 1503 }
        } );

        // The picture says so to the host, never a viewer's thanks, and points down to what's next.
        const picture = document.querySelector( '.wplus-live-stream-stage' )!;
        expect( picture.textContent ).toContain( 'Your stream has ended' );
        expect( picture.textContent ).toContain( 'It ran for 1:02:15' );
        expect( picture.textContent ).not.toContain( 'Thanks for watching' );
        const figures = [ ...document.querySelectorAll( '.wplus-live-stream-summary__figure' ) ].map( ( f ) => f.textContent );
        expect( figures ).toEqual( [ 'On air1:02:15', 'Watching at the peak1,240', 'Messages87', 'Reactions1,503' ] );

        expect( screen.getByRole( 'heading', { name: 'Go live again' } ) ).toBeTruthy();
        expect( screen.getByText( 'Turn on camera and microphone' ) ).toBeTruthy();
    } );

    it( 'tells a host in the studio what to do before the first stream, not that it starts soon', async () => {
        const { asClient } = fakeClient( { you: host } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        const picture = document.querySelector( '.wplus-live-stream-stage' )!;
        expect( picture.textContent ).toContain( 'Ready when you are' );
        expect( picture.textContent ).not.toContain( 'The stream starts soon' );
        expect( screen.getByRole( 'heading', { name: 'How do you want to go live?' } ) ).toBeTruthy();
    } );

    it( 'offers the screen alone too, shared before going live, where the browser can share one', async () => {
        const { client, asClient } = fakeClient( { you: host } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        // A way to go live of its own: the screen, then a preview of it, Go live, and the bar's button to stop it.
        await act( async () => { fireEvent.click( screen.getByText( 'Share your screen' ) ); } );
        expect( client.setScreenShare ).toHaveBeenCalledWith( true );
        expect( client.startPreview ).not.toHaveBeenCalled();
        expect( screen.getByText( 'Preview: only you can see this' ) ).toBeTruthy();
        expect( screen.getByText( 'Go live' ) ).toBeTruthy();
        // Named as a tip too, for a narrow bar that shows only its icon.
        const stop = screen.getByRole( 'button', { name: 'Stop sharing' } );
        expect( stop.getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'Stop sharing' );
        await act( async () => { fireEvent.click( stop ); } );
        expect( client.setScreenShare ).toHaveBeenLastCalledWith( false );
        cleanup();

        // A phone's browser shares no screen: neither is offered.
        const phone = fakeClient( { you: host, canShareScreen: false } );
        render( <EasyStreamApp client={ phone.asClient } /> );
        await flush();
        expect( screen.getByText( 'Turn on camera and microphone' ) ).toBeTruthy();
        expect( screen.queryByText( 'Share your screen' ) ).toBeNull();
        await act( async () => { fireEvent.click( screen.getByText( 'Turn on camera and microphone' ) ); } );
        expect( screen.queryByText( 'Share screen' ) ).toBeNull();
    } );

    // Two to choose from, said by what viewers get.
    const delays = () => within( screen.getByRole( 'radiogroup', { name: 'Delay' } ) ).getAllByRole( 'radio' ) as HTMLInputElement[];
    const chosenDelay = () => delays().find( ( r ) => r.checked )?.value;

    it( 'lets the host choose a short or a long delay for viewers, saved by the page at once, and as it was where it is not', async () => {
        const onDelay = vi.fn( async ( _seconds : number ) => {} );
        const { client, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        const { rerender } = render( <EasyStreamApp client={ asClient } delay={ 3 } onDelay={ onDelay } /> );
        await flush();
        expect( delays().map( ( r ) => [ r.closest( 'label' )!.textContent, r.checked ] ) ).toEqual( [
            [ 'ShortViewers are about 3 seconds behind. Chat and reactions come sooner. On weak connections that cannot keep up, viewers can have more delay.', true ],
            [ 'LongViewers are about 10 seconds behind. The video can play more smoothly on weak connections from the start.', false ]
        ] );
        expect( document.querySelector( '.wplus-live-stream-setup input[type="range"]' ) ).toBeNull();

        await act( async () => { fireEvent.click( delays()[ 1 ]! ); } );
        expect( [ onDelay.mock.calls, chosenDelay() ] ).toEqual( [ [ [ 10 ] ], 'long' ] );
        // The two delays share the whole width, half each, as Voice and Music do. The resolutions keep their own.
        const halves = ( option : RegExp ) => screen.getByRole( 'radio', { name: option } ).closest( '.wplus-live-stream-quality--halves' ) !== null;
        expect( [ halves( /^Long/ ), halves( /^Music/ ), halves( /^720p/ ) ] ).toEqual( [ true, true, false ] );
        expect( client.setDelay ).toHaveBeenLastCalledWith( 10 );
        // the page, drawn again before it knows of it
        rerender( <EasyStreamApp client={ asClient } delay={ 3 } onDelay={ onDelay } /> );
        expect( chosenDelay() ).toBe( 'long' );

        // Refused: as it was, and said, until it is chosen again.
        onDelay.mockRejectedValueOnce( new Error( 'no' ) );
        await act( async () => { fireEvent.click( delays()[ 0 ]! ); } );
        expect( [ onDelay.mock.lastCall, chosenDelay(), screen.getByRole( 'alert' ).textContent ] ).toEqual( [ [ 3 ], 'long', 'The setting was not saved. Try again.' ] );
        await act( async () => { fireEvent.click( delays()[ 0 ]! ); } );
        expect( [ onDelay.mock.lastCall, chosenDelay(), screen.queryByRole( 'alert' ) ] ).toEqual( [ [ 3 ], 'short', null ] );
        expect( client.goLive ).not.toHaveBeenCalled();
    } );

    it( 'keeps the last confirmed delay when the host switches back before a slow save fails', async () => {
        const { asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        let fail! : ( e : Error ) => void;
        const onDelay = vi.fn( async ( _seconds : number ) => {} )
            .mockImplementationOnce( () => new Promise<void>( ( _, reject ) => { fail = reject; } ) )
            .mockRejectedValueOnce( new Error( 'timeout' ) );
        render( <EasyStreamApp client={ asClient } delay={ 3 } onDelay={ onDelay } /> );
        await flush();
        const choose = ( i : number ) => act( async () => { fireEvent.click( delays()[ i ]! ); } );
        await choose( 1 );
        await choose( 0 );
        expect( chosenDelay() ).toBe( 'short' );
        expect( onDelay.mock.calls ).toEqual( [ [ 10 ] ] );
        await act( async () => fail( new Error( 'timeout' ) ) );
        expect( onDelay.mock.calls ).toEqual( [ [ 10 ], [ 3 ] ] );
        expect( chosenDelay() ).toBe( 'short' );
        expect( screen.getByRole( 'alert' ).textContent ).toContain( 'not saved' );
        await choose( 1 );
        expect( chosenDelay() ).toBe( 'long' );
        expect( screen.queryByRole( 'alert' ) ).toBeNull();
    } );

    it( 'offers it to a host who streams from OBS too, and to nobody where the page saves none, nor while live', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'k', on: false };
        const obs = fakeClient( { you: host, encoder } as any );
        render( <EasyStreamApp client={ obs.asClient } delay={ 10 } onDelay={ async () => {} } /> );
        await flush();
        expect( document.querySelector( '.wplus-live-stream-encoder' ) ).not.toBeNull();
        expect( chosenDelay() ).toBe( 'long' );
        cleanup();

        const none = () => expect( screen.queryByRole( 'radiogroup', { name: 'Delay' } ) ).toBeNull();
        const { update, asClient } = fakeClient( { you: host, devices: { camera: true, microphone: true } } );
        const { rerender } = render( <EasyStreamApp client={ asClient } delay={ 5 } /> );
        await flush();
        none();
        rerender( <EasyStreamApp client={ asClient } delay={ 5 } onDelay={ async () => {} } /> );
        // an app's own delay, nearer to the short one
        expect( chosenDelay() ).toBe( 'short' );
        update( { stream: liveStream } );
        none();
    } );

    it( 'offers the resolution and detail to send before going live, without what this site does not allow, remembered here', async () => {
        const radio = ( name : RegExp ) => screen.getByRole( 'radio', { name } ) as HTMLInputElement;
        const card = ( name : RegExp ) => radio( name ).closest( 'label' )!;

        // Where the cloud says 720p at most, in Standard: HD alone, the rest not there, nothing said of plans.
        const regular = fakeClient( { you: host, allowed: { quality: '720p', detail: 'standard' }, devices: { camera: true, microphone: true } } );
        const first = render( <EasyStreamApp client={ regular.asClient } /> );
        await flush();
        const resolution = screen.getByRole( 'radiogroup', { name: 'Resolution' } );
        const offered = () => [ ...screen.getByRole( 'radiogroup', { name: 'Resolution' } ).querySelectorAll( 'input' ) ].map( ( r ) => r.value );
        expect( offered() ).toEqual( [ '720p' ] );
        expect( [ radio( /^720p · HD/ ).checked, radio( /^720p · HD/ ).disabled ] ).toEqual( [ true, false ] );
        expect( screen.queryByRole( 'radiogroup', { name: 'Detail' } ) ).toBeNull();
        expect( card( /^720p · HD/ ).textContent ).toBe( '720p · HDUp to about 4 Mbps of upload' );
        expect( resolution.textContent ).not.toMatch( /allow|plan|price/i );
        // What the detail's row says of the cost is said under the resolution without it.
        expect( resolution.querySelector( '.wplus-live-stream-quality__note' )!.textContent ).toBe( 'Viewers get up to 2.5 Mbps, so each counts as 0.5 toward the unmetered viewers.' );
        first.unmount();

        // With Full HD: it, until another is chosen, and what is chosen again on the next visit.
        const { client, update, asClient } = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '1080p', detail: 'standard' }, devices: { camera: true, microphone: true } } );
        const second = render( <EasyStreamApp client={ asClient } /> );
        await flush();
        expect( client.setSendQuality ).toHaveBeenLastCalledWith( '1080p' );
        expect( client.setSendDetail ).toHaveBeenLastCalledWith( 'standard' );
        expect( radio( /^1080p · Full HD/ ).checked ).toBe( true );
        expect( card( /^1080p · Full HD/ ).textContent ).toBe( '1080p · Full HDUp to about 7 Mbps of upload' );
        expect( offered() ).toEqual( [ '720p', '1080p' ] );
        await act( async () => { fireEvent.click( radio( /^720p · HD/ ) ); } );
        expect( client.setSendQuality ).toHaveBeenLastCalledWith( '720p' );
        expect( radio( /^720p · HD/ ).checked ).toBe( true );

        // Live, the stream keeps it: nothing to choose.
        update( { stream: liveStream } );
        expect( screen.queryByRole( 'radiogroup', { name: 'Resolution' } ) ).toBeNull();
        expect( screen.queryByRole( 'radiogroup', { name: 'Detail' } ) ).toBeNull();
        second.unmount();

        const again = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '1080p', detail: 'standard' } } );
        render( <EasyStreamApp client={ again.asClient } /> );
        await flush();
        expect( again.client.setSendQuality ).toHaveBeenCalledWith( '720p' );
        expect( again.client.setSendQuality ).not.toHaveBeenCalledWith( '1080p' );
        cleanup();

        // Where the join says nothing of what may be chosen, from an older cloud or before it answers: as
        // the studio was before it, HD and Full HD where the cloud takes it, no 1440p nor detail, nothing greyed.
        const quiet = ( state : Partial<EasyStreamState> ) => {
            render( <EasyStreamApp client={ fakeClient( { you: host, allowed: null, devices: { camera: true, microphone: true }, ...state } ).asClient } /> );
            return flush();
        };
        const choices = () => [ ...screen.getByRole( 'radiogroup', { name: 'Resolution' } ).querySelectorAll( 'input' ) ].map( ( r ) => [ r.value, r.disabled ] );
        await quiet( { topQuality: '1080p' } );
        expect( choices() ).toEqual( [ [ '720p', false ], [ '1080p', false ] ] );
        expect( screen.queryByRole( 'radiogroup', { name: 'Detail' } ) ).toBeNull();
        expect( screen.queryByText( 'This site does not allow it' ) ).toBeNull();
        expect( card( /^1080p · Full HD/ ).textContent ).toBe( '1080p · Full HDUp to about 7 Mbps of upload' );
        cleanup();
        await quiet( {} );
        expect( choices() ).toEqual( [ [ '720p', false ] ] );
        expect( screen.queryByRole( 'radiogroup', { name: 'Detail' } ) ).toBeNull();
        expect( screen.queryByText( 'This site does not allow it' ) ).toBeNull();
    } );

    it( 'offers 1440p, Ultra HD and High where this site allows them, each saying the upload it needs', async () => {
        const radio = ( name : RegExp ) => screen.getByRole( 'radio', { name } ) as HTMLInputElement;
        const note = ( name : RegExp ) => radio( name ).closest( 'label' )!.querySelector( 'small' )!.textContent;
        const notes = () => [ /^720p · HD/, /^1080p · Full HD/, /^1440p/, /^2160p · Ultra HD/, /^Standard/, /^High/ ].map( note );
        const { client, asClient } = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' }, devices: { camera: true, microphone: true } } );
        const view = render( <EasyStreamApp client={ asClient } /> );
        await flush();

        // Full HD Standard until another is chosen; each choice with the upload it needs, worked out from the ladder.
        expect( [ radio( /^1080p · Full HD/ ).checked, radio( /^Standard/ ).checked ] ).toEqual( [ true, true ] );
        expect( notes() ).toEqual( [ 4, 7, 11, 17, 7, 11 ].map( ( n ) => 'Up to about ' + n + ' Mbps of upload' ) );

        await act( async () => { fireEvent.click( radio( /^High/ ) ); } );
        expect( client.setSendDetail ).toHaveBeenLastCalledWith( 'high' );
        expect( radio( /^High/ ).checked ).toBe( true );
        expect( notes() ).toEqual( [ 7, 11, 14, 24, 7, 11 ].map( ( n ) => 'Up to about ' + n + ' Mbps of upload' ) );
        await act( async () => { fireEvent.click( radio( /^Standard/ ) ); } );

        // Ultra HD: that not every computer can, read with the choice it is under.
        await act( async () => { fireEvent.click( radio( /^2160p/ ) ); } );
        const resolution = screen.getByRole( 'radiogroup', { name: 'Resolution' } );
        const hard = resolution.querySelector( '.wplus-live-stream-quality__note' )!;
        expect( hard.textContent ).toBe( 'Ultra HD asks a lot of a computer. If yours cannot keep up, the stream goes out in a smaller picture.' );
        expect( resolution.getAttribute( 'aria-describedby' ) ).toBe( hard.id );
        expect( [ note( /^Standard/ ), note( /^High/ ) ] ).toEqual( [ 17, 24 ].map( ( n ) => 'Up to about ' + n + ' Mbps of upload' ) );

        // 1440p, in either detail.
        await act( async () => { fireEvent.click( radio( /^1440p/ ) ); } );
        expect( client.setSendQuality ).toHaveBeenLastCalledWith( '1440p' );
        expect( [ radio( /^1440p/ ).checked, radio( /^Standard/ ).checked, radio( /^High/ ).disabled ] ).toEqual( [ true, true, false ] );
        expect( [ note( /^Standard/ ), note( /^High/ ) ] ).toEqual( [ 11, 14 ].map( ( n ) => 'Up to about ' + n + ' Mbps of upload' ) );
        expect( resolution.querySelector( '.wplus-live-stream-quality__note' ) ).toBeNull();
        // Remembered, and chosen again on the next visit, in the detail chosen.
        expect( [ window.localStorage.getItem( 'wordplus-stream:send-quality' ), window.localStorage.getItem( 'wordplus-stream:send-detail' ) ] ).toEqual( [ '"1440p"', '"standard"' ] );
        view.unmount();

        const again = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '1440p', detail: 'high' } } );
        render( <EasyStreamApp client={ again.asClient } /> );
        await flush();
        expect( again.client.setSendQuality ).toHaveBeenLastCalledWith( '1440p' );
        expect( again.client.setSendDetail ).toHaveBeenLastCalledWith( 'standard' );
        cleanup();

        // An older engine: neither detail nor 1440p, and 1440p remembered goes as Full HD.
        const older = fakeClient( { you: host, topQuality: '1080p', devices: { camera: true, microphone: true } } );
        delete ( older.client as Partial<typeof older.client> ).setSendDetail;
        delete ( older.client.getState() as Partial<EasyStreamState> ).allowed;
        render( <EasyStreamApp client={ older.asClient } /> );
        await flush();
        expect( older.client.setSendQuality ).toHaveBeenLastCalledWith( '1080p' );
        expect( [ ...screen.getByRole( 'radiogroup', { name: 'Resolution' } ).querySelectorAll( 'input' ) ].map( ( r ) => r.value ) ).toEqual( [ '720p', '1080p' ] );
        expect( screen.queryByRole( 'radiogroup', { name: 'Detail' } ) ).toBeNull();
    } );

    it( 'takes a resolution above what the camera gives, for a screen shared later, and says what goes out until then', async () => {
        const { asClient, client, update } = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' }, devices: { camera: true, microphone: true }, gives: '1080p' } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        const group = ( name : string ) => screen.getByRole( 'radiogroup', { name } );
        const options = () => [ ...group( 'Resolution' ).querySelectorAll( 'label' ) ].map( ( l ) => [ l.querySelector( 'input' )!.disabled, l.querySelector( 'small' )!.textContent ] );
        const note = () => group( 'Resolution' ).querySelector( '.wplus-live-stream-quality__note' )?.textContent ?? null;
        const chosen = () => group( 'Resolution' ).querySelector<HTMLInputElement>( 'input:checked' )!.value;
        const upload = ( n : number ) => [ false, 'Up to about ' + n + ' Mbps of upload' ];
        const later = [ false, 'With a larger shared screen' ];

        expect( options() ).toEqual( [ upload( 4 ), upload( 7 ), later, later ] );
        expect( [ chosen(), note() ] ).toEqual( [ '1080p', null ] );

        fireEvent.click( screen.getByRole( 'radio', { name: /^1440p/ } ) );
        await flush();
        expect( client.setSendQuality ).toHaveBeenLastCalledWith( '1440p' );
        expect( client.getState() ).toMatchObject( { chosenQuality: '1440p', sendQuality: '1080p' } );
        expect( [ chosen(), note() ] ).toEqual( [ '1440p', 'Your stream goes out in 1080p for now. When you share a larger screen, now or while live, it goes up to 1440p.' ] );
        // The upload each detail takes is the one chosen's, the most there will be.
        expect( group( 'Detail' ).querySelector( 'small' )!.textContent ).toBe( 'Up to about 11 Mbps of upload' );

        // Ultra HD says what it asks of a computer too.
        fireEvent.click( screen.getByRole( 'radio', { name: /^2160p/ } ) );
        await flush();
        expect( note() ).toBe( 'Your stream goes out in 1080p for now. When you share a larger screen, now or while live, it goes up to 2160p. Ultra HD asks a lot of a computer. If yours cannot keep up, the stream goes out in a smaller picture.' );

        // The screen shared: it goes out as chosen.
        act( () => { update( { gives: '2160p', sendQuality: '2160p', screenSharing: true } ); } );
        expect( options() ).toEqual( [ upload( 4 ), upload( 7 ), upload( 11 ), upload( 17 ) ] );
        expect( note() ).toBe( 'Ultra HD asks a lot of a computer. If yours cannot keep up, the stream goes out in a smaller picture.' );
    } );

    it( 'greys a resolution the site does not allow, and one above the camera where no screen can be shared', async () => {
        const shown = async ( state : Partial<EasyStreamState> ) => {
            const { asClient } = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' }, devices: { camera: true, microphone: true }, sendQuality: '1080p', ...state } );
            const view = render( <EasyStreamApp client={ asClient } /> );
            await flush();
            const group = screen.getByRole( 'radiogroup', { name: 'Resolution' } );
            const options = [ ...group.querySelectorAll( 'label' ) ].map( ( l ) => [ l.querySelector( 'input' )!.disabled, l.querySelector( 'small' )!.textContent ] );
            const chosen = group.querySelector<HTMLInputElement>( 'input:checked' )!.value;
            const note = group.querySelector( '.wplus-live-stream-quality__note' )?.textContent ?? null;
            view.unmount();
            return { options, chosen, note };
        };
        const upload = ( n : number ) => [ false, 'Up to about ' + n + ' Mbps of upload' ];
        const phone = [ true, 'More than your camera gives' ];

        // Not known, or all of it: nothing said of a screen.
        for( const gives of [ null, undefined, '2160p' ] as const ) expect( await shown( { gives } as Partial<EasyStreamState> ) ).toMatchObject( { options: [ upload( 4 ), upload( 7 ), upload( 11 ), upload( 17 ) ], note: null } );
        expect( ( await shown( { gives: '1080p', allowed: { quality: '1440p', detail: 'high' } } ) ).options ).toEqual( [ upload( 4 ), upload( 7 ), [ false, 'With a larger shared screen' ] ] );
        expect( await shown( { gives: '1080p', allowed: { quality: '1080p', detail: 'high' } } ) ).toMatchObject( { options: [ upload( 4 ), upload( 7 ) ], note: null } );
        // A phone, with a larger one remembered from before.
        window.localStorage.setItem( 'wplus-live-stream-send-quality', '"1440p"' );
        expect( await shown( { gives: '1080p', canShareScreen: false } ) ).toEqual( { options: [ upload( 4 ), upload( 7 ), phone, phone ], chosen: '1080p', note: null } );
    } );

    it( 'says under the detail what a choice whose viewers count for more or less than one costs, in the page\'s language, naming no price', async () => {
        const radio = ( name : RegExp ) => screen.getByRole( 'radio', { name } ) as HTMLInputElement;
        const choose = async ( name : RegExp ) => { await act( async () => { fireEvent.click( radio( name ) ); } ); };
        const note = () => {
            const detail = screen.getByRole( 'radiogroup', { name: 'Detail' } );
            // Its two cards share the whole width, half each, as the delays do.
            expect( detail.querySelector( '.wplus-live-stream-quality--halves' ) ).not.toBeNull();
            const line = detail.querySelector( '.wplus-live-stream-quality__note' );
            // Read with the choice it is under.
            if( line ) expect( detail.getAttribute( 'aria-describedby' ) ).toBe( line.id );
            else expect( detail.hasAttribute( 'aria-describedby' ) ).toBe( false );
            return line?.textContent ?? null;
        };
        const { asClient } = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' }, devices: { camera: true, microphone: true } } );
        const view = render( <EasyStreamApp client={ asClient } /> );
        await flush();

        // Full HD Standard, 4.5 Mbit/s, within the 5 included: nothing.
        expect( note() ).toBeNull();
        // Full HD High, 7.5: each viewer 5/3.
        await choose( /^High/ );
        expect( note() ).toBe( 'Viewers get up to 7.5 Mbps, so each counts as 1.67 toward the unmetered viewers.' );
        // HD High, 4.5: nothing.
        await choose( /^720p · HD/ );
        expect( note() ).toBeNull();
        // 1440p, Ultra HD: 10 and 17 in High, 12 and 7.5 in Standard.
        await choose( /^1440p/ );
        expect( note() ).toBe( 'Viewers get up to 10 Mbps, so each counts as 2.5 toward the unmetered viewers.' );
        await choose( /^2160p/ );
        expect( note() ).toBe( 'Viewers get up to 17 Mbps, so each counts as 5 toward the unmetered viewers.' );
        await choose( /^Standard/ );
        expect( note() ).toBe( 'Viewers get up to 12 Mbps, so each counts as 3.33 toward the unmetered viewers.' );
        await choose( /^1440p/ );
        expect( note() ).toBe( 'Viewers get up to 7.5 Mbps, so each counts as 1.67 toward the unmetered viewers.' );
        // HD Standard, 2.5: each viewer a half.
        await choose( /^720p · HD/ );
        await choose( /^Standard/ );
        expect( note() ).toBe( 'Viewers get up to 2.5 Mbps, so each counts as 0.5 toward the unmetered viewers.' );
        expect( screen.getByRole( 'radiogroup', { name: 'Detail' } ).textContent ).not.toMatch( /price|plan|credit|€|\$/i );
        view.unmount();

        // In a language that writes a decimal comma, both numbers so.
        document.documentElement.lang = 'de';
        try {
            window.localStorage.clear();
            const german = fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '1440p', detail: 'high' }, devices: { camera: true, microphone: true } } );
            const again = render( <EasyStreamApp client={ german.asClient } /> );
            await flush();
            await choose( /^High/ );
            expect( note() ).toBe( 'Viewers get up to 7,5 Mbps, so each counts as 1,67 toward the unmetered viewers.' );
            again.unmount();
        } finally {
            document.documentElement.lang = '';
        }

        // Where the join says nothing of what may be chosen: no detail to choose, and nothing said of it.
        window.localStorage.clear();
        window.localStorage.setItem( 'wordplus-stream:send-detail', '"high"' );
        render( <EasyStreamApp client={ fakeClient( { you: host, topQuality: '1080p', allowed: null, devices: { camera: true, microphone: true } } ).asClient } /> );
        await flush();
        expect( screen.queryByRole( 'radiogroup', { name: 'Detail' } ) ).toBeNull();
        expect( screen.queryByText( /unmetered/ ) ).toBeNull();
    } );

    it( 'doesn\'t go live with a bigger picture from OBS than Full HD, or than the site allows, and says what to set, naming no plan', async () => {
        const encoder = { url: 'https://cloud.example/easy-stream/v1/whip', key: 'esk_secret' };
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        const tiles : Tile[] = [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
        const tall = { topQuality: '1080p' as const, allowed: { quality: '1440p' as const, detail: 'high' as const } };
        const full = { topQuality: '1080p' as const, allowed: { quality: '1080p' as const, detail: 'standard' as const } };
        const words = ( width : number, height : number, most : string, size : string ) => 'OBS sends ' + width + '×' + height + ', more than the ' + most + ' a stream takes from OBS. In OBS, set Settings → Video → Output (Scaled) Resolution to ' + size + '.';
        // The studio with OBS sending `width`×`height`, the choices given clicked: what it says, and whether it goes live.
        const obs = async ( state : Partial<EasyStreamState>, width : number, height : number, choose : RegExp[] = [], layers : object = {} ) => {
            window.localStorage.clear();
            const { client, asClient } = fakeClient( { you: host, encoder, tiles, ...state } );
            client.encoderStats.mockResolvedValue( { width, height, fps: 30, kbps: 4500, limited: null, ...layers } as any );
            const view = render( <EasyStreamApp client={ asClient } /> );
            await flush();
            // The choice is in the steps, which are open by themselves only for a picture too big to go live.
            const steps = screen.getByRole( 'button', { name: 'Connection and settings' } );
            const tooBig = screen.queryByRole( 'alert' ) !== null;
            expect( steps.getAttribute( 'aria-expanded' ) ).toBe( String( tooBig ) );
            if( choose.length > 0 ){
                if( ! tooBig ) fireEvent.click( steps );
                fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
            }
            for( const name of choose ){
                await act( async () => { fireEvent.click( screen.getByRole( 'radio', { name } ) ); } );
                await flush();
            }
            await act( async () => { await new Promise( ( r ) => setTimeout( r, 0 ) ); } );
            const said = screen.queryByRole( 'alert' )?.textContent ?? null;
            const goLive = screen.queryByText( 'Go live' )?.closest( 'button' ) as HTMLButtonElement | null;
            const sent = [ client.getState().sendQuality, client.getState().sendDetail ];
            view.unmount();
            return { said, held: goLive?.disabled ?? null, sent };
        };

        // Bigger than the site allows: held, saying so. Where nothing is said of what may be chosen (an older
        // cloud) and 720p is the most.
        expect( await obs( {}, 1920, 1080 ) ).toMatchObject( { said: words( 1920, 1080, '720p', '1280×720' ), held: true } );
        expect( await obs( {}, 1080, 1920 ) ).toMatchObject( { said: words( 1080, 1920, '720p', '720×1280' ), held: true } );
        // Ultra HD and 1440p, where the site allows them from the browser too: OBS makes no small copy of either.
        for( const quality of [ '1440p', '2160p' ] as const ) for( const [ width, height ] of [ [ 3840, 2160 ], [ 2560, 1440 ] ] as const ){
            expect( await obs( { ...tall, allowed: { quality, detail: 'high' } }, width, height ) ).toMatchObject( { said: words( width, height, '1080p', '1920×1080' ), held: true, sent: [ '1080p', 'standard' ] } );
        }
        expect( await obs( { topQuality: '1080p', allowed: { quality: '1080p', detail: 'high' } }, 2560, 1440, [ /^High/ ] ) )
            .toMatchObject( { said: words( 2560, 1440, '1080p', '1920×1080' ), held: true, sent: [ '1080p', 'high' ] } );

        // In layers, the largest counts, whatever this window's player gets of it (2026-12-23: a 1440p OBS in three layers
        // came as 720p here, and went live).
        const layered = ( width : number, height : number ) => ( { layers: 3, largest: { width, height } } );
        expect( await obs( tall, 1280, 720, [], layered( 2560, 1440 ) ) ).toMatchObject( { said: words( 2560, 1440, '1080p', '1920×1080' ), held: true } );
        expect( await obs( tall, 1280, 720, [], layered( 2160, 3840 ) ) ).toMatchObject( { said: words( 2160, 3840, '1080p', '1080×1920' ), held: true } );
        expect( await obs( tall, 640, 360, [], layered( 1920, 1080 ) ) ).toMatchObject( { said: null, held: false } );
        // A site that allows 720p at most, too.
        expect( await obs( {}, 640, 360, [], layered( 1920, 1080 ) ) ).toMatchObject( { said: words( 1920, 1080, '720p', '1280×720' ), held: true } );

        // Within it: on it goes, whatever resolution is chosen, as OBS is billed by the bitrate it sends. 720p Standard
        // chosen, OBS at Full HD.
        expect( await obs( full, 1920, 1080, [ /^720p/ ] ) ).toEqual( { said: null, held: false, sent: [ '720p', 'standard' ] } );
        // And OBS's Full HD where more may be sent from the browser.
        expect( await obs( tall, 1920, 1080, [ /^High/ ] ) ).toEqual( { said: null, held: false, sent: [ '1080p', 'high' ] } );
        // 720p, or a cloud with Full HD.
        expect( await obs( {}, 1280, 720 ) ).toEqual( { said: null, held: false, sent: [ '720p', 'standard' ] } );
        expect( await obs( { topQuality: '1080p' }, 1920, 1080 ) ).toEqual( { said: null, held: false, sent: [ '1080p', 'standard' ] } );

        // Live, the same. From an older cloud, the best it takes.
        expect( await obs( { ...tall, stream: liveStream, sendQuality: '1080p', sendDetail: 'high' }, 1920, 1080 ) ).toMatchObject( { said: null, sent: [ '1080p', 'high' ] } );
        expect( await obs( { ...tall, stream: liveStream, sendQuality: '1080p', sendDetail: 'standard' }, 3840, 2160 ) ).toMatchObject( { said: words( 3840, 2160, '1080p', '1920×1080' ) } );
        expect( await obs( { topQuality: '1080p', stream: liveStream, sendQuality: '1080p' }, 2560, 1440 ) ).toMatchObject( { said: words( 2560, 1440, '1080p', '1920×1080' ) } );
    } );

    it( 'says when OBS sends its key frames far apart, which each viewer coming in waits for, and what to set', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' };
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        const tiles : Tile[] = [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
        const said = () => screen.queryAllByRole( 'status' ).map( ( s ) => s.textContent ?? '' ).find( ( t ) => t.startsWith( 'OBS sends a keyframe' ) );

        for( const [ keyframeSeconds, words ] of [
            [ 8.2, 'OBS sends a keyframe every 8 seconds, so viewers wait up to that long for the picture as they come in and when they come back to the page. In OBS, choose the Advanced output mode in Settings → Output and set Keyframe Interval to 1 s under Streaming.' ],
            [ 2, undefined ], [ 1, undefined ], [ undefined, undefined ]
        ] as const ){
            const { client, asClient } = fakeClient( { you: host, encoder, tiles, topQuality: '1080p' } );
            client.encoderStats.mockResolvedValue( { width: 1920, height: 1080, fps: 30, kbps: 4500, limited: null, ...( keyframeSeconds !== undefined ? { keyframeSeconds } : {} ) } as any );
            const view = render( <EasyStreamApp client={ asClient } /> );
            await flush();
            expect( said(), String( keyframeSeconds ) ).toBe( words );
            // The steps say where Keyframe Interval is, which Simple output mode has not, and Max B-frames, which
            // Advanced has of its own.
            fireEvent.click( screen.getByRole( 'button', { name: 'Connection and settings' } ) );
            expect( screen.getByText( /Keyframe Interval to 1 s and Max B-frames to 0/ ).textContent ).toContain( 'In Settings → Output, choose the Advanced output mode.' );
            // Going live is not held back for it.
            expect( ( screen.getByText( 'Go live' ).closest( 'button' ) as HTMLButtonElement ).disabled ).toBe( false );
            view.unmount();
        }
    } );

    it( 'says when OBS sends fewer frames than it should, as B-frames or a slow encoder make it, after a few looks', async () => {
        vi.useFakeTimers();
        try {
            const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' };
            const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
            const tiles : Tile[] = [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
            const { client, asClient } = fakeClient( { you: host, encoder, tiles } );
            // AMD's encoder with Max B-frames 2 arrived at about 22 frames a second.
            let fps = 22;
            client.encoderStats.mockImplementation( async () => ( { width: 1280, height: 720, fps, kbps: 2500, limited: null } as any ) );
            render( <EasyStreamApp client={ asClient } /> );
            const said = () => screen.queryAllByRole( 'status' ).map( ( s ) => s.textContent ?? '' ).find( ( t ) => t.includes( 'frames a second' ) );
            const look = () => act( async () => { await vi.advanceTimersByTimeAsync( 2000 ); } );
            await act( async () => {} );

            // One or two slow looks are a moment, three are said.
            expect( said() ).toBeUndefined();
            await look();
            expect( said() ).toBeUndefined();
            await look();
            expect( said() ).toBe( 'OBS sends 22 frames a second, fewer than it should, and viewers see the picture stutter. In OBS, set Max B-frames to 0 under Settings → Output → Streaming, in the Advanced output mode, since browsers skip B-frames. If it is 0 already, the encoder cannot keep up: choose a faster preset or fewer Total Layers.' );
            // Going live is not held back for it.
            expect( ( screen.getByText( 'Go live' ).closest( 'button' ) as HTMLButtonElement ).disabled ).toBe( false );

            // Smooth again, gone. A picture at 25 on purpose is never said.
            fps = 30;
            await look();
            expect( said() ).toBeUndefined();
            fps = 25;
            for( let i = 0; i < 4; i++ ) await look();
            expect( said() ).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    } );

    it( 'says when OBS sends its picture in one size, which every viewer then gets whole, and what to set', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' };
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        const tiles : Tile[] = [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
        const said = () => screen.queryAllByRole( 'status' ).map( ( s ) => s.textContent ?? '' ).find( ( t ) => t.startsWith( 'OBS sends the picture in one size' ) );
        const whole = 'OBS sends the picture in one size, so every viewer gets all of it, whatever their connection. In OBS, set Total Layers to 3 in Settings → Stream if your OBS has it (version 32.1 or newer), and it also sends smaller copies for viewers on slow connections. Without Total Layers, set Output (Scaled) Resolution in Settings → Video to 720p at most.';

        for( const [ topQuality, width, height, layers, words ] of [
            // One size, whatever it is, lying or standing.
            [ '1080p', 1920, 1080, 1, whole ],
            [ '1080p', 1080, 1920, 1, whole ],
            [ '1080p', 1280, 720, 1, whole ],
            [ '720p', 1280, 720, 1, whole ],
            [ '720p', 640, 360, 1, whole ],
            // Layers, or none named yet: nothing to say.
            [ '1080p', 1920, 1080, 2, undefined ],
            [ '1080p', 1920, 1080, 3, undefined ],
            [ '1080p', 1920, 1080, undefined, undefined ],
            // No picture yet.
            [ '1080p', 0, 0, 1, undefined ]
        ] as const ){
            const { client, asClient } = fakeClient( { you: host, encoder, tiles, topQuality } );
            client.encoderStats.mockResolvedValue( { width, height, fps: 30, kbps: 2500, limited: null, ...( layers !== undefined ? { layers } : {} ) } as any );
            const view = render( <EasyStreamApp client={ asClient } /> );
            await flush();
            expect( said(), [ topQuality, width, height, layers ].join( ' ' ) ).toBe( words );
            // Going live is not held back for it.
            expect( screen.queryByRole( 'alert' ) ).toBeNull();
            expect( ( screen.getByText( 'Go live' ).closest( 'button' ) as HTMLButtonElement ).disabled ).toBe( false );
            view.unmount();
        }

        // A bigger picture than the stream takes: said beside the line that holds Go live back, which names its size.
        const { client, asClient } = fakeClient( { you: host, encoder, tiles } );
        client.encoderStats.mockResolvedValue( { width: 1920, height: 1080, fps: 30, kbps: 4500, limited: null, layers: 1 } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        expect( said() ).toBe( whole );
        expect( screen.getByRole( 'alert' ).textContent ).toContain( 'Output (Scaled) Resolution to 1280×720' );

        // What is wrong with the picture stands right under what arrives, over the steps, which fill a window: open by
        // themselves, as this picture is too big to go live.
        const panel = document.querySelector( '.wplus-live-stream-encoder' ) as HTMLElement;
        expect( [ ...panel.children ].map( ( part ) => part.className.split( ' ' )[ 0 ] ) ).toEqual( [
            'wplus-live-stream-encoder__head', 'wplus-live-stream-controls__error', 'wplus-live-stream-controls__error',
            'wplus-live-stream-encoder__fold', 'wplus-live-stream-encoder__steps'
        ] );
    } );

    it( 'reads what arrives from OBS once a studio reloaded while live learns it streams from OBS', async () => {
        vi.useFakeTimers();
        try {
            const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
            const tiles : Tile[] = [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
            // Live, sending nothing from here: the camera's picture is read until the engine finds OBS (findEncoder).
            const { client, update, asClient } = fakeClient( { you: host, stream: liveStream, tiles } );
            client.sendingStats.mockResolvedValue( null );
            client.encoderStats.mockImplementation( async () => ( { width: 1920, height: 1080, fps: 30, kbps: 4500, limited: null } as any ) );
            render( <EasyStreamApp client={ asClient } /> );
            await act( async () => {} );
            expect( client.encoderStats ).not.toHaveBeenCalled();

            update( { encoder: { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' } } );
            await act( async () => { await vi.advanceTimersByTimeAsync( 2000 ); } );
            expect( client.encoderStats ).toHaveBeenCalled();
            expect( document.querySelector( '.wplus-live-stream-encoder .wplus-live-stream-studio__numbers' )?.textContent ).toBe( '1080p · 30 fps · 4.5 Mbps' );
        } finally {
            vi.useRealTimers();
        }
    } );

    it( 'streams from OBS: the steps, its address and key, what arrives, and Go live once its picture has come', async () => {
        window.localStorage.setItem( 'wordplus-stream:countdown', 'false' );
        // A plan with Full HD, which OBS sends.
        const { client, update, asClient } = fakeClient( { you: host, topQuality: '1080p' } );
        client.encoderStats.mockResolvedValue( { width: 1920, height: 1080, fps: 30, kbps: 4500, limited: null } as any );
        render( <EasyStreamApp client={ asClient } /> );

        await act( async () => { fireEvent.click( screen.getByText( 'Stream from OBS or another app' ) ); } );
        expect( client.useEncoder ).toHaveBeenCalledWith();

        update( { encoder: { url: 'https://cloud.example/easy-stream/v1/whip', key: 'esk_secret' } } );
        expect( screen.getAllByRole( 'status' ).map( ( s ) => s.textContent ) ).toContain( 'Waiting for OBS…' );
        expect( ( screen.getByLabelText( 'Server' ) as HTMLInputElement ).value ).toBe( 'https://cloud.example/easy-stream/v1/whip' );
        // The key is hidden until asked for.
        const key = screen.getByLabelText( 'Bearer token' ) as HTMLInputElement;
        expect( [ key.type, key.value ] ).toEqual( [ 'password', 'esk_secret' ] );
        fireEvent.click( screen.getByText( 'Show' ) );
        expect( key.type ).toBe( 'text' );
        // Not live without a picture, and no camera controls meanwhile.
        expect( ( screen.getByText( 'Go live' ).closest( 'button' ) as HTMLButtonElement ).disabled ).toBe( true );
        expect( screen.queryByText( 'Camera' ) ).toBeNull();

        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        update( { tiles: [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ] } );
        await flush();
        expect( screen.getAllByRole( 'status' ).map( ( s ) => s.textContent ) ).toContain( 'OBS is connected' );
        expect( screen.getByText( '1080p · 30 fps · 4.5 Mbps' ) ).toBeTruthy();
        expect( screen.getByText( 'Only you see it. Press Go live when you are ready.' ) ).toBeTruthy();

        // The steps are done: folded away, a press away, and back by themselves once the picture stops.
        expect( screen.queryByLabelText( 'Server' ) ).toBeNull();
        fireEvent.click( screen.getByRole( 'button', { name: 'Connection and settings' } ) );
        expect( screen.getByLabelText( 'Server' ) ).toBeTruthy();
        fireEvent.click( screen.getByRole( 'button', { name: 'Connection and settings' } ) );
        expect( screen.queryByLabelText( 'Server' ) ).toBeNull();

        await act( async () => { fireEvent.click( screen.getByText( 'Go live' ) ); } );
        expect( client.goLive ).toHaveBeenCalled();
        update( { stream: liveStream, tiles: [] } );
        expect( screen.getByLabelText( 'Server' ) ).toBeTruthy();
        expect( screen.getByText( 'Start streaming in the app, and its picture is back for everyone within seconds.' ) ).toBeTruthy();
    } );

    it( 'says the size the app sends, not the smaller one its preview gets, whose bitrate it leaves out', async () => {
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        const tiles : Tile[] = [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
        const { client, asClient, update } = fakeClient( { you: host, encoder: { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' }, tiles, topQuality: '1080p' } );
        client.encoderStats.mockResolvedValue( { width: 640, height: 360, fps: 30, kbps: 700, limited: null, layers: 3, largest: { width: 1920, height: 1080 } } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        const panel = document.querySelector( '.wplus-live-stream-encoder' )!;
        expect( panel.querySelector( '.wplus-live-stream-studio__numbers' )!.textContent ).toBe( '1080p · 30 fps' );
        // The numbers of a live stream too.
        update( { stream: liveStream } );
        await flush();
        expect( [ ...document.querySelectorAll( '.wplus-live-stream-studio__numbers' ) ].map( ( n ) => n.textContent ) ).toEqual( [ '1080p · 30 fps', '1080p · 30 fps' ] );
        expect( panel.querySelector( '[role="alert"]' ) ).toBeNull();
    } );

    it( 'lets a host streaming from OBS choose what it sends before going live, the size and bitrate to set following it', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' };
        const { client, update, asClient } = fakeClient( { you: host, encoder, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        const panel = () => document.querySelector( '.wplus-live-stream-encoder' ) as HTMLElement;
        const set = () => Object.fromEntries( [ ...panel().querySelectorAll( '.wplus-live-stream-settings dl > div' ) ].map( ( row ) => [ ...row.children ].map( ( c ) => c.textContent ) ) );
        const why = () => panel().querySelector( 'details' )!.textContent!;
        const radio = ( name : RegExp ) => screen.getByRole( 'radio', { name } ) as HTMLInputElement;

        // What it goes out in is a line, and the choice a press away. Full HD Standard until another is chosen.
        expect( panel().querySelector( '[role="radiogroup"]' ) ).toBeNull();
        expect( screen.getByText( 'For 1080p in Standard detail' ) ).toBeTruthy();
        expect( set() ).toEqual( { 'Total Layers': '3', 'Output (Scaled) Resolution': '1920×1080', FPS: '30', Bitrate: '4,500 kbps', 'Keyframe Interval': '1 s', 'Max B-frames': '0' } );
        expect( why() ).toMatch( /1920×1080 and 30 FPS.*about 4,500 kbps \(2,500 kbps without layers\)/ );

        // No upload of the camera's and screen's layers there, as OBS's own layers take what its bitrate says.
        fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
        expect( panel().textContent ).not.toContain( 'Mbps of upload' );
        expect( radio( /^1080p/ ).closest( 'label' )!.querySelector( 'small' ) ).toBeNull();
        await act( async () => { fireEvent.click( radio( /^High/ ) ); } );
        expect( client.setSendDetail ).toHaveBeenLastCalledWith( 'high' );
        expect( set().Bitrate ).toBe( '7,500 kbps' );
        expect( why() ).toMatch( /about 7,500 kbps \(2,500 kbps without layers\)/ );
        await act( async () => { fireEvent.click( radio( /^720p · HD/ ) ); } );
        expect( [ set()[ 'Output (Scaled) Resolution' ], set().Bitrate ] ).toEqual( [ '1280×720', '4,500 kbps' ] );
        expect( why() ).toMatch( /For everyone to watch smoothly, set Output \(Scaled\) Resolution to 1280×720/ );

        // Nothing said of the browser's computer here, nor of why the browser alone sends more, which is under the choices.
        expect( panel().textContent ).not.toContain( 'asks a lot of a computer' );
        fireEvent.click( screen.getByRole( 'button', { name: 'Done' } ) );
        expect( panel().querySelector( '[role="radiogroup"]' ) ).toBeNull();

        // Live, the stream keeps what it went live with: nothing to choose, the settings as chosen.
        update( { stream: liveStream } );
        expect( screen.queryByRole( 'button', { name: 'Change' } ) ).toBeNull();
        expect( set().Bitrate ).toBe( '4,500 kbps' );
    } );

    // A browser sends 360 lines beside every size, and OBS does not.
    it( 'offers Full HD at most from OBS, saying why, where the browser may send more, and the camera\'s own choice again after', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' };
        const why = 'A stream from OBS goes out in Full HD at most. The copies OBS makes of a larger picture are too large for viewers on slow connections.';
        const radio = ( name : RegExp ) => screen.getByRole( 'radio', { name } ) as HTMLInputElement;
        const row = () => [ ...screen.getByRole( 'radiogroup', { name: 'Resolution' } ).querySelectorAll( 'input' ) ].map( ( r ) => [ r.disabled, r.closest( 'label' )!.querySelector( 'small' )?.textContent ?? '' ] );
        const note = () => {
            const group = screen.getByRole( 'radiogroup', { name: 'Resolution' } );
            const line = group.querySelector( '.wplus-live-stream-quality__note' );
            expect( group.getAttribute( 'aria-describedby' ) ).toBe( line?.id ?? null );
            return line?.textContent ?? null;
        };
        const obs = async ( quality : '720p' | '1080p' | '1440p' | '2160p' ) => {
            cleanup();
            const { client, asClient } = fakeClient( { you: host, encoder, topQuality: '1080p', allowed: { quality, detail: 'high' } } );
            render( <EasyStreamApp client={ asClient } /> );
            await flush();
            fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
            return client;
        };

        // The site allows everything: the two above Full HD greyed, the browser's.
        window.localStorage.setItem( 'wordplus-stream:send-quality', '"2160p"' );
        const client = await obs( '2160p' );
        expect( row() ).toEqual( [ [ false, '' ], [ false, '' ], [ true, 'From the browser only' ], [ true, 'From the browser only' ] ] );
        expect( note() ).toBe( why );
        // Ultra HD remembered from the camera goes as Full HD from OBS, and stays remembered for the camera.
        expect( client.setSendQuality ).toHaveBeenLastCalledWith( '2160p' );
        expect( radio( /^1080p/ ).checked ).toBe( true );
        expect( window.localStorage.getItem( 'wordplus-stream:send-quality' ) ).toBe( '"2160p"' );

        // What the site does not allow is not there, whoever sends it.
        await obs( '1440p' );
        expect( row() ).toEqual( [ [ false, '' ], [ false, '' ], [ true, 'From the browser only' ] ] );
        expect( note() ).toBe( why );
        // Full HD at most from anywhere: nothing of OBS to say.
        await obs( '1080p' );
        expect( row() ).toEqual( [ [ false, '' ], [ false, '' ] ] );
        expect( note() ).toBeNull();
        cleanup();

        // From the camera, all of it, and nothing of OBS.
        render( <EasyStreamApp client={ fakeClient( { you: host, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' }, devices: { camera: true, microphone: true } } ).asClient } /> );
        await flush();
        expect( row().map( ( [ off ] ) => off ) ).toEqual( [ false, false, false, false ] );
        expect( radio( /^2160p/ ).checked ).toBe( true );
        expect( note() ).not.toContain( 'OBS' );
    } );

    // The cloud makes the small copy of what comes over RTMP.
    it( 'offers all the site allows from an app over RTMP, and says over WHIP that it does', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret', rtmp: 'rtmps://rtmp.example/live', rtmpMost: '2160p' as const };
        const radio = ( name : RegExp ) => screen.getByRole( 'radio', { name } ) as HTMLInputElement;
        const row = () => [ /^720p/, /^1080p/, /^1440p/, /^2160p/ ].map( ( name ) => ! screen.queryByRole( 'radio', { name } ) ? 'not there' : radio( name ).disabled ? radio( name ).closest( 'label' )!.querySelector( 'small' )?.textContent : 'on' );
        const set = () => Object.fromEntries( [ ...document.querySelectorAll( '.wplus-live-stream-settings dl > div' ) ].map( ( r ) => [ ...r.children ].map( ( c ) => c.textContent ) ) );
        const pick = async ( name : RegExp ) => { await act( async () => { fireEvent.click( radio( name ) ); } ); };
        const open = async ( quality : '1080p' | '1440p' | '2160p', more : object = {} ) => {
            cleanup();
            const made = fakeClient( { you: host, encoder: { ...encoder, rtmpMost: quality === '1080p' ? undefined : quality, ...more }, topQuality: '1080p', allowed: { quality, detail: 'high' } } );
            render( <EasyStreamApp client={ made.asClient } /> );
            await flush();
            return made;
        };

        const { client } = await open( '2160p' );
        fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
        expect( client.setEncoderWay ).toHaveBeenLastCalledWith( 'whip' );
        expect( row() ).toEqual( [ 'on', 'on', 'Over RTMP or from the browser', 'Over RTMP or from the browser' ] );
        expect( screen.getByRole( 'radiogroup', { name: 'Resolution' } ).textContent ).toContain( 'For more, connect over RTMP.' );

        await pick( /^RTMP/ );
        expect( client.setEncoderWay ).toHaveBeenLastCalledWith( 'rtmp' );
        expect( row() ).toEqual( [ 'on', 'on', 'on', 'on' ] );
        expect( screen.getByRole( 'radiogroup', { name: 'Resolution' } ).textContent ).not.toMatch( /at most|too large/ );
        await pick( /^2160p/ );
        await pick( /^High/ );
        expect( set() ).toMatchObject( { Resolution: '3840×2160', Bitrate: '17,000 kbps' } );
        await pick( /^1440p/ );
        expect( set() ).toMatchObject( { Resolution: '2560×1440', Bitrate: '10,000 kbps' } );
        // OBS over WHIP again: Full HD, and the choice there again for the app.
        await pick( /^WHIP/ );
        expect( set()[ 'Output (Scaled) Resolution' ] ).toBe( '1920×1080' );
        await pick( /^RTMP/ );
        expect( set() ).toMatchObject( { Resolution: '2560×1440' } );

        // Within what the site allows, and what to set where an app sent more.
        const kept = await open( '1440p' );
        fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
        expect( row() ).toEqual( [ 'on', 'on', 'on', 'not there' ] );
        kept.update( { encoder: { ...encoder, rtmpMost: '1440p', refused: { reason: 'too_big', at: 1, width: 3840, height: 2160 } } } );
        expect( screen.getByRole( 'alert' ).textContent ).toMatch( /Set its resolution to 2560×1440/ );

        // A cloud that takes Full HD over RTMP too.
        await open( '2160p', { rtmpMost: undefined } );
        fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
        expect( row() ).toEqual( [ 'on', 'on', 'From the browser only', 'From the browser only' ] );
        expect( screen.getByRole( 'radiogroup', { name: 'Resolution' } ).textContent ).toContain( 'A stream from an app or device goes out in Full HD at most.' );
    } );

    it( 'goes live with a larger picture where a small copy goes beside it, whatever the host said it streams with', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret', rtmp: 'rtmps://rtmp.example/live', rtmpMost: '1440p' as const };
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        const tiles = [ { identity: 'ingest', name: 'Host', role: 'host' as const, local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ];
        const of = ( width : number, height : number ) => ( { width, height } );
        const said = async ( stats : object ) => {
            cleanup();
            const { client, asClient } = fakeClient( { you: host, encoder, tiles, topQuality: '1080p', allowed: { quality: '1440p', detail: 'high' } } );
            client.encoderStats.mockResolvedValue( { width: 640, height: 360, fps: 30, kbps: 800, limited: null, layers: 3, ...stats } as any );
            render( <EasyStreamApp client={ asClient } /> );
            await flush();
            await flush();
            return screen.queryByRole( 'alert' )?.textContent ?? null;
        };
        expect( await said( { largest: of( 2560, 1440 ), smallest: of( 640, 360 ) } ) ).toBeNull();
        expect( await said( { largest: of( 1440, 2560 ) } ), 'not all of its sizes known yet' ).toBeNull();
        expect( await said( { largest: of( 1920, 1088 ), smallest: of( 640, 362 ) } ), 'a few lines over' ).toBeNull();
        expect( await said( { largest: of( 3840, 2160 ), smallest: of( 640, 360 ) } ) ).toMatch( /3840×2160, more than the 1440p/ );
        expect( await said( { largest: of( 2560, 1440 ), smallest: of( 854, 480 ) } ) ).toMatch( /2560×1440, more than the 1080p/ );
        expect( await said( { width: 2560, height: 1440, layers: 1, largest: of( 2560, 1440 ), smallest: of( 2560, 1440 ) } ) ).toMatch( /more than the 1080p/ );
    } );

    it( 'asks what the host streams with where the cloud takes RTMP, and says what to set in an app or device that sends it', async () => {
        const whip = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret' };
        const rtmp = { ...whip, rtmp: 'rtmps://rtmp.example/live' };
        const { client, update, asClient } = fakeClient( { you: host, encoder: whip, sendQuality: '1080p', topQuality: '1080p', allowed: { quality: '1080p', detail: 'high' } } );
        client.encoderStats.mockResolvedValue( { width: 1920, height: 1080, fps: 30, kbps: 4500, limited: null, layers: 1, keyframeSeconds: 9 } as any );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        const steps = () => [ ...document.querySelectorAll( '.wplus-live-stream-encoder__steps h4' ) ].map( ( h ) => h.textContent );
        const set = () => Object.fromEntries( [ ...document.querySelectorAll( '.wplus-live-stream-settings dl > div' ) ].map( ( row ) => [ ...row.children ].map( ( c ) => c.textContent ) ) );
        const statuses = () => screen.getAllByRole( 'status' ).map( ( s ) => s.textContent );
        const field = ( label : string ) => { const f = screen.getByLabelText( label ) as HTMLInputElement; return [ f.type, f.value ]; };
        const pick = async ( name : RegExp ) => { await act( async () => { fireEvent.click( screen.getByRole( 'radio', { name } ) ); } ); };

        // A cloud that takes none: OBS's steps, and nothing to choose.
        expect( screen.queryByRole( 'radiogroup', { name: 'Choose how to connect' } ) ).toBeNull();
        expect( steps() ).toEqual( [ 'Connect OBS', 'Check the settings', 'Start streaming' ] );
        expect( screen.getByLabelText( 'Bearer token' ) ).toBeTruthy();

        // WHIP until RTMP is chosen.
        update( { encoder: rtmp } );
        const ways = within( screen.getByRole( 'radiogroup', { name: 'Choose how to connect' } ) ).getAllByRole( 'radio' ) as HTMLInputElement[];
        expect( ways.map( ( o ) => [ o.closest( 'label' )!.querySelector( 'strong' )!.textContent, o.checked ] ) ).toEqual( [ [ 'WHIP', true ], [ 'RTMP', false ] ] );
        expect( steps() ).toEqual( [ 'Choose how to connect', 'Connect OBS', 'Check the settings', 'Start streaming' ] );
        expect( field( 'Server' ) ).toEqual( [ 'text', whip.url ] );

        // Any app over RTMP, an older OBS too: a field for each, or one for both, hidden as the key is.
        await pick( /^RTMP/ );
        expect( steps() ).toEqual( [ 'Choose how to connect', 'Connect your app', 'Check the settings', 'Start streaming' ] );
        expect( screen.getByText( /In OBS, open Settings → Stream and choose Custom as the service/ ) ).toBeTruthy();
        expect( [ field( 'Server' ), field( 'Stream key' ) ] ).toEqual( [ [ 'text', rtmp.rtmp ], [ 'password', 'esk_secret' ] ] );
        fireEvent.click( screen.getByRole( 'button', { name: 'My app has one field for both' } ) );
        expect( field( 'Address with the stream key' ) ).toEqual( [ 'password', 'rtmps://rtmp.example/live/esk_secret' ] );
        expect( screen.queryByLabelText( 'Server' ) ).toBeNull();
        fireEvent.click( screen.getByRole( 'button', { name: 'My app has a field for each' } ) );
        expect( field( 'Server' )[1] ).toBe( rtmp.rtmp );
        expect( set() ).toEqual( { Resolution: '1920×1080', 'Frame rate': '30 fps', Bitrate: '4,500 kbps', 'Keyframe interval': '2 s', 'Video codec': 'H.264', 'Audio codec': 'AAC' } );
        expect( document.querySelector( '.wplus-live-stream-encoder details' ) ).toBeNull();
        expect( statuses() ).toContain( 'Waiting for your app…' );
        expect( statuses() ).not.toContain( 'Waiting for OBS…' );
        // Kept in this browser, and WHIP a press back.
        expect( window.localStorage.getItem( 'wordplus-stream:encoder' ) ).toBe( '"rtmp"' );
        await pick( /^WHIP/ );
        expect( field( 'Server' )[1] ).toBe( whip.url );
        await pick( /^RTMP/ );

        // The advice OBS's settings follow is not for an app whose smaller pictures the cloud makes.
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        update( { tiles: [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ] } );
        await flush();
        expect( statuses() ).toContain( 'Your app is connected' );
        expect( document.querySelector( '.wplus-live-stream-encoder' )!.textContent ).not.toMatch( /OBS sends/ );

        // Live and gone: said of the app.
        update( { tiles: [], stream: { id: 's', state: 'live', started_at: 1, ended_at: null, encoder_lost_at: 5000 } } );
        expect( screen.getByText( /^Your app stopped sending at / ) ).toBeTruthy();
        expect( screen.queryByText( /^OBS stopped sending/ ) ).toBeNull();
        cleanup();
        // OBS again where the cloud takes no RTMP, whatever was chosen before.
        render( <EasyStreamApp client={ fakeClient( { you: host, encoder: whip } ).asClient } /> );
        await flush();
        expect( screen.getAllByRole( 'status' ).map( ( s ) => s.textContent ) ).toContain( 'Waiting for OBS…' );
    } );

    it( 'says an app is connected before its picture is here, what RTMP takes a minute to who pays for it, and where the guides are', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret', rtmp: 'rtmps://rtmp.example/live', rtmpMost: '2160p' as const };
        const usage = { included_left_seconds: 0, credits_left: 100, admit: true, buy_url: null, at: 1, rtmp_per_minute: { '1080p': 10, '1440p': 15, '2160p': 30 } };
        const open = async ( you : object, more : object = {} ) => {
            cleanup();
            const made = fakeClient( { you: { ...host, ...you }, encoder, usage, topQuality: '1080p', allowed: { quality: '2160p', detail: 'high' }, ...more } as any );
            render( <EasyStreamApp client={ made.asClient } /> );
            await flush();
            fireEvent.click( screen.getByRole( 'radio', { name: /^RTMP/ } ) );
            await flush();
            return made;
        };
        const price = () => document.querySelector( '.wplus-live-stream-encoder__price' )?.textContent ?? null;
        const statuses = () => screen.getAllByRole( 'status' ).map( ( s ) => s.textContent );

        const { update } = await open( { cost: true } );
        expect( price() ).toBe( 'While you are live, RTMP takes 10 credits a minute in 1080p, besides your viewers. WHIP takes none.' );
        expect( screen.getByRole( 'link', { name: /^Guides with pictures/ } ).getAttribute( 'href' ) ).toBe( 'https://stream.wordplus.cloud/docs/apps/' );
        expect( statuses() ).toContain( 'Waiting for your app…' );
        update( { encoder: { ...encoder, coming: true } } );
        expect( statuses() ).toContain( 'Your app is connected. Its picture is on its way…' );
        expect( statuses() ).not.toContain( 'Waiting for your app…' );
        update( { encoder } );
        expect( statuses() ).toContain( 'Waiting for your app…' );
        fireEvent.click( screen.getByRole( 'radio', { name: /^WHIP/ } ) );
        await flush();
        expect( price() ).toBeNull();

        // By the resolution chosen, and not to a host who is not told what streams cost, nor by a cloud that says none.
        window.localStorage.setItem( 'wordplus-stream:send-quality', '"2160p"' );
        await open( { cost: true } );
        expect( price() ).toMatch( /takes 30 credits a minute in 2160p/ );
        await open( { cost: false } );
        expect( price() ).toBeNull();
        await open( { cost: true }, { usage: { ...usage, rtmp_per_minute: null } } );
        expect( price() ).toBeNull();
    } );

    it( 'says why an app that sends RTMP was turned away and what to set in it, until its picture has come', async () => {
        const encoder = { url: 'https://cloud.example/live-stream/v1/whip', key: 'esk_secret', rtmp: 'rtmps://rtmp.example/live' };
        const { update, asClient } = fakeClient( { you: host, encoder, topQuality: '1080p' } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        const said = () => document.querySelector( '.wplus-live-stream-encoder [role="alert"]' )?.textContent ?? null;
        expect( said() ).toBeNull();
        const refused = ( reason : any, size : object = {} ) => { update( { encoder: { ...encoder, refused: { reason, at: 1, ...size } } } ); return said(); };

        expect( refused( 'codec' ) ).toBe( 'Your app connected, but its video is not H.264. Set its video codec to H.264 and start streaming again.' );
        expect( refused( 'no_picture' ) ).toMatch( /^Your app connected, but it sends no picture/ );
        expect( refused( 'too_big', { width: 2560, height: 1440 } ) ).toMatch( /Set its resolution to 1920×1080 and start streaming again\.$/ );
        expect( refused( 'too_big', { width: 1440, height: 2560 } ) ).toMatch( /Set its resolution to 1080×1920/ );
        expect( refused( 'sound_codec' ) ).toMatch( /Set its audio codec to AAC/ );
        expect( refused( 'full' ) ).toMatch( /^The server has no room for your app right now/ );
        expect( refused( 'no_credits' ) ).toMatch( /^Streaming over RTMP takes credits, and this site has none left\. Stream from OBS over WHIP/ );
        // A newer cloud's reason: nothing said rather than something wrong.
        expect( refused( 'of_tomorrow' ) ).toBeNull();

        refused( 'codec' );
        const picture = { attach: vi.fn(), detach: vi.fn() } as unknown as Tile['camera'];
        update( { tiles: [ { identity: 'ingest', name: 'Host', role: 'host', local: false, camera: picture, screen: null, audio: [], micMuted: false, speaking: false, encoder: true } ] } );
        await flush();
        expect( said() ).toBeNull();
    } );

    it( 'makes a new OBS key only after asking, and goes back to the camera before going live', async () => {
        const { client, asClient } = fakeClient( { you: host, encoder: { url: 'https://cloud.example/easy-stream/v1/whip', key: 'esk_secret' } } );
        render( <EasyStreamApp client={ asClient } /> );

        await act( async () => { fireEvent.click( screen.getByText( 'New key' ) ); } );
        expect( screen.getByRole( 'dialog', { name: 'Make a new key?' } ) ).toBeTruthy();
        await act( async () => { fireEvent.click( screen.getByText( 'Make a new key' ) ); } );
        expect( client.useEncoder ).toHaveBeenLastCalledWith( true );

        // Back to the camera's preview, on again, not to the choice of source.
        await act( async () => { fireEvent.click( screen.getByText( 'Use the camera instead' ) ); } );
        expect( client.leaveEncoder ).toHaveBeenCalled();
        expect( client.startPreview ).toHaveBeenCalled();
    } );

    it( 'shows who asks to come on stage and since when, while live only, invites them, and takes guests off', async () => {
        const asked = Date.now() - 2 * 60_000;
        const guest : Tile = { identity: 'u:5', name: 'Olena K', role: 'guest', local: false, camera: null, screen: null, audio: [], micMuted: true, speaking: false, encoder: false };
        const state : Partial<EasyStreamState> = { you: host, hands: [ { identity: 'u:7', name: 'Maya Lee', at: asked } ] };
        const { client, update, asClient } = fakeClient( state );
        render( <EasyStreamApp client={ asClient } /> );

        // A hand from before going live is left from another time.
        expect( screen.queryByText( 'Asking to join' ) ).toBeNull();

        update( { stream: liveStream, tiles: [ guest ] } );
        expect( screen.getByText( 'asked 2 minutes ago' ) ).toBeTruthy();
        await act( async () => { fireEvent.click( screen.getByText( 'Invite' ) ); } );
        expect( client.invite ).toHaveBeenCalledWith( 'u:7' );

        expect( screen.getByText( 'On stage' ) ).toBeTruthy();
        expect( document.querySelector( '.wplus-live-stream-queue__note' )?.textContent ).toBe( 'Microphone off' );
        await act( async () => { fireEvent.click( screen.getByText( 'Remove from stage' ) ); } );
        expect( client.unstage ).toHaveBeenCalledWith( 'u:5' );
    } );
} );
