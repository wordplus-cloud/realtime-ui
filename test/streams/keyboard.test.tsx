import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import type {EasyStreamState, Tile} from "@wordplus/realtime-client/streams";
import {EasyStreamApp} from "../../src/components/streams/index.ts";
import {fakeClient} from "./fake.tsx";

// The on-screen keyboard while typing in the stream on a phone (keyboard.ts): the room above it is the visual viewport,
// stood in for here, as a phone's keyboard shrinks it and the browser moves it.

const track = () => ( { attach: () => {}, detach: () => {}, sid: 'TR_v', mediaStreamTrack: { id: 'v' } } ) as unknown as NonNullable<Tile['camera']>;
const live = () : Partial<EasyStreamState> => ( {
    stream: { id: 's', state: 'live', started_at: Date.now() - 60_000, ended_at: null },
    media: 'live',
    tiles: [ { identity: 'u:1', name: 'Maya Lee', role: 'host', local: false, camera: track(), screen: null, audio: [], micMuted: false, speaking: false, encoder: false } ],
    chat: [ { id: '1-0', from: { id: 'u:3', name: 'Sam', avatar: null, role: 'viewer' }, text: 'Hello there', at: Date.now() } ]
} );

class Room extends EventTarget {
    height = 695;
    offsetTop = 0;
    width = 390;
    // The keyboard rising, or the browser moving the room: its new height and top, as the browser tells it.
    move( height : number, offsetTop : number ){
        this.height = height;
        this.offsetTop = offsetTop;
        this.dispatchEvent( new Event( 'resize' ) );
    }
}

let room : Room;
const settle = () => act( async () => { await new Promise( ( r ) => setTimeout( r, 40 ) ); } );

// The room guessed at the tap before the keyboard rises, with nothing seen yet on this device: a share of the room,
// upright or sideways (jsdom's window is wider than tall).
const guessed = ( rest : number ) => Math.round( rest * ( window.innerHeight >= window.innerWidth ? 0.54 : 0.4 ) ) + 'px';

beforeEach( () => {
    room = new Room();
    vi.stubGlobal( 'visualViewport', room );
    window.sessionStorage.clear();
} );

afterEach( () => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
} );

describe( 'the keyboard while typing on a phone', () => {
    it( 'fits the full screen\'s shell to the room above the keyboard, and gives it back as the field lets go', async () => {
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        Element.prototype.requestFullscreen = vi.fn( async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;

        try {
            const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'over' } } phone /> );
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            const shell = container.querySelector<HTMLElement>( '.wplus-live-stream-shell' )!;
            expect( shell.style.height ).toBe( '' );

            const field = screen.getByPlaceholderText( 'Say something…' );
            act( () => { field.focus(); } );
            // At the tap, before the keyboard rises, the room it will leave, so that Safari finds the field in sight and
            // slides nothing: it slid the full screen up by 310px and the player came back down 400ms later.
            expect( [ shell.style.height, shell.style.transform ] ).toEqual( [ guessed( 695 ), 'translateY(0px)' ] );
            // Marked, for what a phone held sideways gives the chat in so little room (_chat-layouts.scss).
            expect( shell.classList.contains( 'wplus-live-stream-shell--typing' ) ).toBe( true );
            // Where an iPhone slides the window's full screen up all the same: the room is 385 tall, 310 down the layout.
            act( () => { room.move( 385, 310 ); } );
            await settle();
            expect( [ shell.style.height, shell.style.transform ] ).toEqual( [ '385px', 'translateY(310px)' ] );

            act( () => { field.blur(); } );
            await settle();
            expect( [ shell.style.height, shell.style.transform ] ).toEqual( [ '', '' ] );
            expect( shell.className ).toBe( 'wplus-live-stream-shell' );
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
        }
    } );

    it( 'glides a Better Messages room\'s composer up from where it was as the keyboard rises for its field, and down as it goes', async () => {
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        Element.prototype.requestFullscreen = vi.fn( async function( this : Element ){
            full = this;
            document.dispatchEvent( new Event( 'fullscreenchange' ) );
        } ) as any;
        const glide = vi.fn();
        ( HTMLElement.prototype as any ).animate = glide;
        vi.spyOn( navigator, 'userAgent', 'get' ).mockReturnValue( 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1' );

        try {
            const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } phone /> );
            await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
            const shell = container.querySelector<HTMLElement>( '.wplus-live-stream-shell' )!;
            // A room's composer in the chat's place, whose field the browser gives the focus: no tap of the player's
            // takes it over. The field 20px above the foot of the room the shell has.
            const composer = document.createElement( 'div' );
            composer.className = 'wplus-composer';
            const field = document.createElement( 'textarea' );
            composer.append( field );
            container.querySelector( '.wplus-live-stream-app__side' )!.append( composer );
            // Where the first glide still draws it, while it runs (`lifted`, and the transform it gives the composer).
            let lifted = 0;
            field.getBoundingClientRect = () => ( { bottom: ( parseInt( shell.style.height ) || 695 ) - 20 + lifted, top: 0, left: 0, right: 0, width: 0, height: 0 } ) as DOMRect;
            const letGo = vi.fn( () => {
                lifted = 0;
                composer.style.transform = '';
            } );
            glide.mockReturnValueOnce( { cancel: letGo } );

            // Laid out for the keyboard at once, and the composer drawn up from where it was: it jumped there at the tap.
            act( () => { field.focus(); } );
            expect( shell.style.height ).toBe( guessed( 695 ) );
            expect( glide ).toHaveBeenCalledTimes( 1 );
            expect( glide.mock.contexts[0] ).toBe( composer );
            expect( glide.mock.calls[0]![0] ).toEqual( [ { transform: 'translateY(' + ( 695 - parseInt( guessed( 695 ) ) ) + 'px)' }, { transform: 'translateY(0)' } ] );
            // Going up on an iPhone at once all the same: Safari scrolls to show the field from where it is drawn as the
            // keyboard comes, and one held back under it made Safari slide the whole full screen up.
            expect( glide.mock.calls[0]![1] ).not.toHaveProperty( 'delay' );

            // The keyboard's real height while that glide is still 40px from its end: it is let go, and the next goes on
            // from where the composer is drawn to where it rests. Its transform read while the first ran, it ended 40px
            // off its place, then stepped there.
            lifted = 40;
            composer.style.transform = 'translateY(40px)';
            act( () => { room.move( 385, 0 ); } );
            await settle();
            expect( shell.style.height ).toBe( '385px' );
            expect( letGo ).toHaveBeenCalledTimes( 1 );
            expect( glide ).toHaveBeenCalledTimes( 2 );
            expect( glide.mock.calls[1]![0] ).toEqual( [ { transform: 'translateY(' + ( parseInt( guessed( 695 ) ) - 385 + 40 ) + 'px)' }, { transform: 'translateY(0)' } ] );

            // The whole room back at once, and the composer drawn down to its place as the keyboard goes: it dropped there
            // while the keyboard still covered it. From and to where it rests, a transform of its own kept (the chat over
            // the picture rests lower while the controls do): a glide to none ended that far off, then stepped there.
            glide.mockClear();
            composer.style.transform = 'translateY(52px)';
            act( () => { field.blur(); } );
            expect( shell.style.height ).toBe( '' );
            expect( glide ).toHaveBeenCalledTimes( 1 );
            expect( glide.mock.contexts[0] ).toBe( composer );
            expect( glide.mock.calls[0]![0] ).toEqual( [ { transform: 'translateY(-310px) translateY(52px)' }, { transform: 'translateY(52px)' } ] );
            // Going down, it waits at its old place for as long as an iPhone takes to show the new layout, then glides:
            // started with the layout, it was nearly done before it showed.
            expect( glide.mock.calls[0]![1] ).toMatchObject( { delay: 100, fill: 'backwards', duration: 280 } );
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
            delete ( HTMLElement.prototype as any ).animate;
        }
    } );

    it( 'on the page, makes the chat under the picture as tall as the room the picture leaves, and only once the keyboard is up', async () => {
        const scroll = vi.spyOn( window, 'scrollBy' ).mockImplementation( () => {} );
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'side', chatPhone: 'under' } } phone /> );
        const side = container.querySelector<HTMLElement>( '.wplus-live-stream-app__side' )!;
        const field = screen.getByPlaceholderText( 'Say something…' );
        // The chat's height under the picture is the stylesheet's chat height (the chat inside the box takes it).
        const height = () => side.style.getPropertyValue( '--wplus-live-stream-chat-height' );

        // At the tap, the room the keyboard will leave, guessed; a keyboard that never rises (one plugged in) gives it back.
        act( () => { field.focus(); } );
        expect( height() ).toBe( guessed( 695 ) );
        await act( async () => { await new Promise( ( r ) => setTimeout( r, 1000 ) ); } );
        expect( height() ).toBe( '' );

        // The keyboard up: the chat as tall as the room under the picture (no picture's height in a page without layout).
        act( () => { room.move( 417, 0 ); } );
        await settle();
        expect( height() ).toBe( '417px' );
        // The picture's top already at the room's (nothing laid out here): no scrolling.
        expect( scroll ).not.toHaveBeenCalled();

        // Still rising, as a keyboard does over several frames: the chat follows it to where it settles (it stayed at the
        // first height counted as up in an iPhone's Safari, the field under the keyboard).
        act( () => { room.move( 385, 0 ); } );
        await settle();
        expect( height() ).toBe( '385px' );

        // Down again as the field lets go: the chat its own height.
        act( () => { field.blur(); } );
        act( () => { room.move( 695, 0 ); } );
        await settle();
        expect( height() ).toBe( '' );

        // The next tap guesses the room this keyboard left last time (385 of 695), kept for the session.
        act( () => { field.focus(); } );
        expect( height() ).toBe( '385px' );
    } );

    it( 'keeps the field and the chat as they are at a press on Send while the keyboard is up, so the tap sends, and lets the keyboard go with the message', async () => {
        const { client, asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { chat: 'side', chatPhone: 'under' } } phone /> );
        const side = container.querySelector<HTMLElement>( '.wplus-live-stream-app__side' )!;
        const field = screen.getByPlaceholderText( 'Say something…' );
        const height = () => side.style.getPropertyValue( '--wplus-live-stream-chat-height' );
        act( () => { field.focus(); } );
        act( () => { room.move( 417, 0 ); } );
        await settle();
        expect( height() ).toBe( '417px' );

        fireEvent.change( field, { target: { value: 'Hello from a phone' } } );
        const send = screen.getByLabelText( 'Send' );
        // The press would give the button the focus, the field letting go and the chat taking its own height back under
        // the finger: it keeps the focus where it is.
        expect( fireEvent.mouseDown( send ) ).toBe( false );
        expect( document.activeElement ).toBe( field );
        expect( height() ).toBe( '417px' );
        await act( async () => { fireEvent.click( send ); } );
        expect( client.sendChat ).toHaveBeenCalledWith( 'Hello from a phone' );
        // Sent, the field lets go and the keyboard goes down, as in a Better Messages room: up, it covered most of the
        // picture after every message, all but a strip of it on a phone held sideways.
        expect( document.activeElement ).not.toBe( field );
        await settle();
        expect( height() ).toBe( '' );
    } );

    it( 'keeps the field\'s focus after a message is sent on a computer, for the next one', async () => {
        const { client, asClient } = fakeClient( live() );
        render( <EasyStreamApp client={ asClient } appearance={ { chat: 'side' } } /> );
        const field = screen.getByPlaceholderText( 'Say something…' );
        act( () => { field.focus(); } );
        fireEvent.change( field, { target: { value: 'Hello from a computer' } } );
        await act( async () => { fireEvent.submit( field.closest( 'form' )! ); } );
        expect( client.sendChat ).toHaveBeenCalledWith( 'Hello from a computer' );
        expect( document.activeElement ).toBe( field );
    } );

    it( 'on the page, makes the tall player as tall as the room above the keyboard where the chat is over the picture', async () => {
        vi.spyOn( window, 'scrollBy' ).mockImplementation( () => {} );
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'side', chatPhone: 'over', shape: '9:16' } } phone /> );
        const root = container.querySelector<HTMLElement>( '.wplus-live-stream-theme' )!;
        expect( root.className ).toContain( 'wplus-live-stream-theme--phone-over' );

        act( () => { screen.getByPlaceholderText( 'Say something…' ).focus(); } );
        act( () => { room.move( 400, 0 ); } );
        await settle();
        expect( root.style.getPropertyValue( '--wplus-live-stream-phone-height' ) ).toBe( '400px' );
    } );

    it( 'leaves the tall player where it is a little down the page, from there to the keyboard, and brings it up only as far as its chat needs', async () => {
        const scroll = vi.spyOn( window, 'scrollBy' ).mockImplementation( () => {} );
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'side', chatPhone: 'over', shape: '9:16' } } phone /> );
        const root = container.querySelector<HTMLElement>( '.wplus-live-stream-theme' )!;
        const stage = container.querySelector<HTMLElement>( '.wplus-live-stream-stage' )!;
        const field = screen.getByPlaceholderText( 'Say something…' );
        const height = () => root.style.getPropertyValue( '--wplus-live-stream-phone-height' );
        let top = 60;
        vi.spyOn( stage, 'getBoundingClientRect' ).mockImplementation( () => ( { top, bottom: top + 650, height: 650, left: 0, right: 390, width: 390 } as DOMRect ) );
        window.sessionStorage.setItem( 'wplus-live-stream-keyboard-room-' + ( window.innerHeight >= window.innerWidth ? 'upright' : 'sideways' ), '0.58' );

        // 60px down under the site's header, the keyboard leaving 400: the player from there to it, its chat 197px over
        // its lower part, nothing scrolled: bringing the picture to the room's top at every tap made the video jump up.
        act( () => { field.focus(); } );
        act( () => { room.move( 400, 0 ); } );
        await settle();
        expect( height() ).toBe( '340px' );
        expect( scroll ).not.toHaveBeenCalled();
        act( () => { field.blur(); } );
        act( () => { room.move( 695, 0 ); } );
        await settle();

        // 200px down, its chat would have 116px: the player up 42px, as tall as gives its chat 140 (242), no further.
        top = 200;
        act( () => { field.focus(); } );
        act( () => { room.move( 400, 0 ); } );
        await settle();
        expect( scroll ).toHaveBeenCalledWith( 0, 42 );
        expect( height() ).toBe( '242px' );
    } );

    it( 'takes over the tap that opens the keyboard: the player laid out for it first, then the field focused without scrolling', async () => {
        const scroll = vi.spyOn( window, 'scrollBy' ).mockImplementation( () => {} );
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'side', chatPhone: 'under' } } phone /> );
        const side = container.querySelector<HTMLElement>( '.wplus-live-stream-app__side' )!;
        const field = screen.getByPlaceholderText( 'Say something…' ) as HTMLInputElement;
        const focus = vi.spyOn( field, 'focus' );
        fireEvent.change( field, { target: { value: 'Hi' } } );
        // Where the field stands before the tap's layout and after it, as a phone would have it, and the field's row drawn
        // from the one to the other: a transform, which iOS animates itself while the keyboard rises.
        const glide = vi.fn();
        ( HTMLElement.prototype as any ).animate = glide;
        let measured = 0;
        vi.spyOn( field, 'getBoundingClientRect' ).mockImplementation( () => ( { bottom: measured++ === 0 ? 591 : 367, top: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect ) );

        // A drag that starts on the field stays the browser's: nothing taken, nothing focused.
        fireEvent.touchStart( field, { touches: [ { clientX: 20, clientY: 600 } ] } );
        fireEvent.touchMove( field, { touches: [ { clientX: 20, clientY: 540 } ] } );
        expect( fireEvent.touchEnd( field, { touches: [] } ), 'the browser\'s own' ).toBe( true );
        expect( document.activeElement ).not.toBe( field );

        // A tap: its default prevented, the chat already as tall as the room the keyboard will leave, then the field
        // focused without scrolling, its caret at the end of what it holds.
        fireEvent.touchStart( field, { touches: [ { clientX: 20, clientY: 600 } ] } );
        let prevented = false;
        act( () => { prevented = ! fireEvent.touchEnd( field, { touches: [] } ); } );
        expect( prevented ).toBe( true );
        expect( document.activeElement ).toBe( field );
        expect( focus ).toHaveBeenCalledWith( { preventScroll: true } );
        expect( side.style.getPropertyValue( '--wplus-live-stream-chat-height' ) ).toBe( guessed( 695 ) );
        expect( [ field.selectionStart, field.selectionEnd ] ).toEqual( [ 2, 2 ] );
        expect( glide ).toHaveBeenCalledTimes( 1 );
        expect( glide.mock.contexts[0] ).toBe( field.closest( '.wplus-live-stream-chat__form' ) );
        expect( glide.mock.calls[0]![0] ).toEqual( [ { transform: 'translateY(224px)' }, { transform: 'translateY(0)' } ] );
        delete ( HTMLElement.prototype as any ).animate;

        // A tap in the field that has the focus, to move the caret, stays the browser's.
        fireEvent.touchStart( field, { touches: [ { clientX: 20, clientY: 600 } ] } );
        expect( fireEvent.touchEnd( field, { touches: [] } ) ).toBe( true );
    } );

    it( 'leaves the picture where it is on the page, the chat under it reaching to the keyboard, and scrolls only as far as the chat needs or the picture is cut', async () => {
        const scroll = vi.spyOn( window, 'scrollBy' ).mockImplementation( () => {} );
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'side', chatPhone: 'under' } } phone /> );
        const stage = container.querySelector<HTMLElement>( '.wplus-live-stream-stage' )!;
        const side = container.querySelector<HTMLElement>( '.wplus-live-stream-app__side' )!;
        const field = screen.getByPlaceholderText( 'Say something…' );
        const height = () => side.style.getPropertyValue( '--wplus-live-stream-chat-height' );
        // A picture 187px tall, its top this far down the room, and the chat right under it.
        let top = 40;
        vi.spyOn( stage, 'getBoundingClientRect' ).mockImplementation( () => ( { top, bottom: top + 187, height: 187, left: 0, right: 330, width: 330 } as DOMRect ) );
        vi.spyOn( side, 'getBoundingClientRect' ).mockImplementation( () => ( { top: top + 187, bottom: top + 667, height: 480, left: 0, right: 330, width: 330 } as DOMRect ) );

        // 40px down, the keyboard leaving 417 (and guessed so at the tap, as a phone that has seen it): the chat from the
        // picture's foot to the keyboard, 190px, nothing scrolled (the video jumped up to the room's top at every tap).
        window.sessionStorage.setItem( 'wplus-live-stream-keyboard-room-' + ( window.innerHeight >= window.innerWidth ? 'upright' : 'sideways' ), '0.6' );
        act( () => { field.focus(); } );
        act( () => { room.move( 417, 0 ); } );
        await settle();
        expect( height() ).toBe( '190px' );
        expect( scroll ).not.toHaveBeenCalled();
        act( () => { field.blur(); } );
        act( () => { room.move( 695, 0 ); } );
        await settle();

        // 120px down, the chat would have 110px: the picture up 30px, the chat its least, 140 (it went to the room's top).
        top = 120;
        act( () => { field.focus(); } );
        act( () => { room.move( 417, 0 ); } );
        await settle();
        expect( scroll ).toHaveBeenLastCalledWith( 0, 30 );
        expect( height() ).toBe( '140px' );
        act( () => { field.blur(); } );
        act( () => { room.move( 695, 0 ); } );
        await settle();

        // Its top scrolled out of the room: brought back to the room's top, the chat the rest of it.
        top = -50;
        act( () => { field.focus(); } );
        act( () => { room.move( 417, 0 ); } );
        await settle();
        expect( scroll ).toHaveBeenLastCalledWith( 0, -50 );
        expect( height() ).toBe( '230px' );
    } );

    it( 'does nothing in a settings page\'s preview of a phone\'s full screen, where no keyboard rises', async () => {
        // The window's room took the preview's shell as tall as the window, out of the phone's frame, at a click in its
        // field.
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'over', chatPhoneFull: 'over', shape: '9:16' } } phone preview fullscreen /> );
        const shell = container.querySelector<HTMLElement>( '.wplus-live-stream-shell' )!;
        act( () => { screen.getByPlaceholderText( 'Say something…' ).focus(); } );
        act( () => { room.move( 1000, 0 ); } );
        await settle();
        expect( [ shell.style.height, shell.style.transform ] ).toEqual( [ '', '' ] );
        expect( container.querySelector<HTMLElement>( '.wplus-live-stream-app__side' )!.style.height ).toBe( '' );
    } );

    it( 'does nothing anywhere but a phone', async () => {
        const { container } = render( <EasyStreamApp client={ fakeClient( live() ).asClient } appearance={ { chat: 'side', chatPhone: 'under' } } phone={ false } /> );
        act( () => { screen.getByPlaceholderText( 'Say something…' ).focus(); } );
        act( () => { room.move( 400, 0 ); } );
        await settle();
        expect( container.querySelector<HTMLElement>( '.wplus-live-stream-app__side' )!.style.height ).toBe( '' );
    } );
} );
