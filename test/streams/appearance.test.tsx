import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import type {EasyStreamState, Tile} from "@wordplus/realtime-client/streams";
import {EasyStreamApp} from "../../src/components/streams/index.ts";
import {logoOf, onPhone, onScreen, placesOf, safeImage, shapeOf, themeClass, themeStyle, wideUpright, type Appearance} from "../../src/components/streams/appearance.ts";
import {objectPosition} from "../../src/components/streams/stage.tsx";
import {fakeClient} from "./fake.tsx";

// The Appearance tab's settings, as the player wears them.

afterEach( cleanup );

const track = () => ( { attach: () => {}, detach: () => {}, sid: 'TR_v', mediaStreamTrack: { id: 'v' } } ) as unknown as NonNullable<Tile['camera']>;
const person = ( identity : string, name : string ) : Tile => ( {
    identity, name, role: identity === 'u:1' ? 'host' : 'guest', local: false, camera: track(), screen: null, audio: [], micMuted: false, speaking: false, encoder: false
} );
const live = ( patch : Partial<EasyStreamState> = {} ) : Partial<EasyStreamState> => ( {
    stream: { id: 's', state: 'live', started_at: Date.now() - 60_000, ended_at: null },
    media: 'live',
    tiles: [ person( 'u:1', 'Maya Lee' ), person( 'u:5', 'Olena' ) ],
    ...patch
} );

describe( 'the appearance', () => {
    it( 'sets the theme root\'s classes and properties', () => {
        expect( themeClass( { shape: '9:16', font: 'system', times: true, avatars: false } ) )
            .toBe( 'wplus-live-stream-theme wp-exclude-emoji wplus-live-stream-theme--light wplus-live-stream-theme--system-font wplus-live-stream-theme--upright wplus-live-stream-theme--times wplus-live-stream-theme--no-avatars' );
        // The chat joined to the player, and over the picture, which is joined to it wherever it is not over it.
        expect( themeClass( { chat: 'attached' } ) ).toBe( 'wplus-live-stream-theme wp-exclude-emoji wplus-live-stream-theme--light wplus-live-stream-theme--chat-attached' );
        expect( themeClass( { chat: 'over' } ) ).toBe( 'wplus-live-stream-theme wp-exclude-emoji wplus-live-stream-theme--light wplus-live-stream-theme--chat-attached wplus-live-stream-theme--chat-over' );
        expect( themeClass( { chat: 'side' } ) ).not.toContain( 'chat-' );
        expect( themeClass( { shape: '4:3' } ) ).toBe( 'wplus-live-stream-theme wp-exclude-emoji wplus-live-stream-theme--light wplus-live-stream-theme--standard' );

        const style = themeStyle( { live: '#00aa55', chatHeight: 2000 } ) as Record<string, string>;
        expect( [ style[ '--wplus-live-stream-live' ], style[ '--wplus-live-stream-chat-height' ] ] ).toEqual( [ '#00aa55', '900px' ] );
        expect( ( themeStyle( { live: 'red' } ) as Record<string, string> )[ '--wplus-live-stream-live' ] ).toBeUndefined();
    } );

    it( 'takes the shape of the picture unless the site fixed one', () => {
        expect( [ shapeOf( 1280, 720 ), shapeOf( 1920, 1200 ), shapeOf( 640, 480 ), shapeOf( 1080, 1080 ), shapeOf( 720, 1280 ) ] )
            .toEqual( [ '16:9', '16:9', '4:3', '4:3', '9:16' ] );
        expect( themeClass( {}, '9:16' ) ).toContain( 'wplus-live-stream-theme--upright' );
        expect( themeClass( { shape: 'auto' }, '4:3' ) ).toContain( 'wplus-live-stream-theme--standard' );
        expect( themeClass( { shape: 'auto' } ) ).toBe( 'wplus-live-stream-theme wp-exclude-emoji wplus-live-stream-theme--light' );
        expect( themeClass( { shape: '16:9' }, '9:16' ) ).toBe( 'wplus-live-stream-theme wp-exclude-emoji wplus-live-stream-theme--light' );
    } );

    it( 'lays the chat over an upright picture on the page, joined to a wide one, and never a Better Messages room there', () => {
        const ON = 'wplus-live-stream-theme--chat-on-picture';
        const arrives = ( container : HTMLElement, width : number, height : number ) => {
            const video = container.querySelector( 'video' )!;
            Object.defineProperty( video, 'videoWidth', { value: width, configurable: true } );
            Object.defineProperty( video, 'videoHeight', { value: height, configurable: true } );
            fireEvent( video, new Event( 'resize' ) );
        };

        const light = render( <EasyStreamApp client={ fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) ).asClient } appearance={ { chat: 'over' } } /> );
        const root = light.container.querySelector( '.wplus-live-stream-theme' )!;
        expect( root.className ).toContain( 'wplus-live-stream-theme--chat-attached' );
        expect( root.className, 'a wide picture is too low for words over it' ).not.toContain( ON );
        arrives( light.container, 720, 1280 );
        expect( root.className ).toContain( ON );
        light.unmount();

        // Joined alone never goes over the picture.
        const joined = render( <EasyStreamApp client={ fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) ).asClient } appearance={ { chat: 'attached' } } /> );
        arrives( joined.container, 720, 1280 );
        expect( joined.container.querySelector( '.wplus-live-stream-theme' )!.className ).not.toContain( ON );
        joined.unmount();

        // A room keeps its own colours on the page, so it stays joined there.
        const room = render( <EasyStreamApp client={ fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) ).asClient } appearance={ { chat: 'over' } } room={ '<div class="room"></div>' } /> );
        arrives( room.container, 720, 1280 );
        expect( room.container.querySelector( '.wplus-live-stream-theme' )!.className ).not.toContain( ON );
    } );

    it( 'puts the chat where the site chose for phones, on a phone alone, and keeps the rest of the appearance', () => {
        const site = { chat: 'side' as const, accent: '#2f6fde', chatHeight: 480 };
        expect( onPhone( { ...site, chatPhone: 'under' }, true ) ).toEqual( { ...site, chatPhone: 'under', chat: 'attached', chatJoined: true, details: 'below' } );
        expect( onPhone( { ...site, chatPhone: 'over' }, true ) ).toEqual( { ...site, chatPhone: 'over', chat: 'over', chatJoined: true, details: 'below' } );
        // The same object where nothing changes.
        const placed = { ...site, chatJoined: false, details: 'below' as const };
        expect( onScreen( placed, false ) ).toBe( placed );
        expect( onScreen( { ...placed, chatPhone: 'same' as const }, true ) ).toEqual( { ...placed, chatPhone: 'same' } );
    } );

    it( 'reads what a site saved before every screen had its own place as it meant then: the page, the full screen, a phone\'s', () => {
        // Before: the chat's place on the page and in the full screen in one value, a phone's apart; the full screen had
        // the chat over the picture where the page's place for that screen was `over`.
        const before = ( chat : string, chatPhone : string, phone : boolean ) => {
            const page = phone && chatPhone === 'under' ? 'attached' : phone && chatPhone === 'over' ? 'over' : chat;
            return { page, full: page === 'over' ? 'over' : 'side' };
        };

        for( const chat of [ 'side', 'below', 'attached', 'over' ] as const ){
            for( const chatPhone of [ 'same', 'under', 'over' ] as const ){
                for( const phone of [ false, true ] ){
                    const was = before( chat, chatPhone, phone );
                    const page = onScreen( { chat, chatPhone }, phone, false );
                    const full = onScreen( { chat, chatPhone }, phone, true );
                    const label = chat + ' ' + chatPhone + ( phone ? ' on a phone' : '' );
                    expect( page.chat, label ).toBe( was.page );
                    expect( page.chatJoined, label ).toBe( was.page === 'attached' || was.page === 'over' );
                    expect( full.chat, label + ' in full screen' ).toBe( was.full );
                    expect( [ page.details, full.details ], label ).toEqual( [ 'below', 'below' ] );
                    // The theme's classes as they were.
                    const classes = themeClass( page );
                    expect( classes.includes( 'chat-attached' ), label ).toBe( was.page === 'attached' || was.page === 'over' );
                    expect( classes.includes( 'chat-below' ), label ).toBe( was.page === 'below' );
                }
            }
        }
    } );

    it( 'puts the chat in each of the four places the site sets apart: a computer\'s page and full screen, a phone\'s page and full screen', () => {
        // Joined below the stream: right under the picture, both classes for the stylesheet.
        const below = onScreen( { chat: 'below', chatJoined: true }, false );
        expect( [ below.chat, below.chatJoined ] ).toEqual( [ 'below', true ] );
        expect( themeClass( below ) ).toContain( 'wplus-live-stream-theme--chat-below wplus-live-stream-theme--chat-attached' );
        // Apart beside the stream, over the picture in the full screen: never over an upright picture on the page then.
        const apart = { chat: 'side' as const, chatJoined: false, chatFull: 'over' as const };
        expect( onScreen( apart, false ).chat ).toBe( 'side' );
        expect( onScreen( apart, false, true ).chat ).toBe( 'over' );
        // Joined beside it, over the picture in the full screen: over an upright one on the page too, as before.
        expect( onScreen( { ...apart, chatJoined: true }, false ).chat ).toBe( 'over' );
        // Over the picture in a computer's full screen, beside it in a phone's, and the other way round.
        expect( onScreen( { chat: 'side', chatJoined: true, chatFull: 'over', chatPhoneFull: 'under' }, true, true ).chat ).toBe( 'side' );
        expect( onScreen( { chat: 'side', chatJoined: true, chatFull: 'over', chatPhoneFull: 'under' }, false, true ).chat ).toBe( 'over' );
        // A place saved before says them all, as it did, whatever else is there.
        expect( onScreen( { chat: 'over', chatJoined: false, chatFull: 'side', chatPhoneFull: 'under' }, true, true ).chat ).toBe( 'over' );
        expect( onScreen( { chat: 'attached', chatJoined: false }, false ) ).toMatchObject( { chat: 'attached', chatJoined: true } );
        expect( onScreen( { chat: 'side', chatFull: 'side', chatPhone: 'under', chatPhoneFull: 'over' }, true, true ).chat ).toBe( 'over' );
        expect( onScreen( { chat: 'side', chatFull: 'side', chatPhone: 'under', chatPhoneFull: 'over' }, false, true ).chat ).toBe( 'side' );
        // A phone's page as a computer's (`same`): joined below there too.
        expect( onScreen( { chat: 'below', chatJoined: true, chatPhone: 'same' }, true ) ).toMatchObject( { chat: 'below', chatJoined: true } );
        // Values no one saves are the defaults.
        expect( placesOf( { chat: 'nope', chatFull: 'nope', chatPhone: 'nope', chatPhoneFull: 'nope', details: 'nope' } as never ) )
            .toEqual( { page: 'side', joined: false, full: 'side', phone: 'same', phoneFull: 'under', details: 'below' } );
        // No details: on a phone's page too, never in the full screen, which keeps its own.
        expect( [ onScreen( { details: 'none' }, false ).details, onScreen( { details: 'none' }, true ).details, onScreen( { details: 'none' }, false, true ).details, onScreen( { details: 'none' }, true, true ).details ] )
            .toEqual( [ 'none', 'none', 'below', 'below' ] );
        expect( onScreen( { details: 'player' }, true ).details ).toBe( 'below' );
    } );

    it( 'puts a phone\'s Over the picture under a picture that is not upright on a phone held upright, on the page and in its full screen', () => {
        // Held upright with a wide picture: Over is Under, on the page (joined under the picture) and in the full screen.
        const over = { chat: 'side' as const, chatPhone: 'over' as const, chatPhoneFull: 'over' as const };
        expect( onScreen( over, true, false, true ) ).toMatchObject( { chat: 'attached', chatJoined: true } );
        expect( onScreen( over, true, true, true ).chat ).toBe( 'side' );
        // Held sideways, or with an upright picture: over it, as the site has it.
        expect( onScreen( over, true, false, false ) ).toMatchObject( { chat: 'over', chatJoined: true } );
        expect( onScreen( over, true, true, false ).chat ).toBe( 'over' );
        // A computer is never a phone held upright, and Under and the same as a computer stay as they are.
        expect( onScreen( { chat: 'side', chatFull: 'over' }, false, true, true ).chat ).toBe( 'over' );
        expect( onScreen( { chat: 'below', chatJoined: true, chatPhone: 'same' }, true, false, true ) ).toMatchObject( { chat: 'below', chatJoined: true } );
        expect( onScreen( { chat: 'side', chatPhone: 'under', chatPhoneFull: 'under' }, true, true, true ).chat ).toBe( 'side' );
        // A place saved before that put the chat over the picture in a phone's full screen: under a wide one held upright.
        expect( onScreen( { chat: 'over' }, true, true, true ).chat ).toBe( 'side' );
        expect( onScreen( { chat: 'over' }, true, true, false ).chat ).toBe( 'over' );

        // The picture's shape as it arrives, or the one the site fixes for the stream, which wins.
        expect( [ wideUpright( {}, '16:9', true ), wideUpright( {}, '4:3', true ), wideUpright( {}, '9:16', true ), wideUpright( {}, '16:9', false ) ] )
            .toEqual( [ true, true, false, false ] );
        expect( [ wideUpright( { shape: '9:16' }, '16:9', true ), wideUpright( { shape: '16:9' }, '9:16', true ), wideUpright( { shape: 'auto' }, '9:16', true ) ] )
            .toEqual( [ false, true, false ] );
    } );

    it( 'shows no details where the site has none, on a computer and a phone, at every moment: the reactions in the player\'s controls, the full screen its own', () => {
        for( const phone of [ false, true ] ){
            const view = render( <EasyStreamApp client={ fakeClient( live( { status: 'ready' } ) ).asClient } title="Friday Q&A" appearance={ { details: 'none' } } phone={ phone } /> );
            expect( view.container.querySelector( '.wplus-live-stream-info' ) ).toBeNull();
            expect( view.container.querySelector( '.wplus-live-stream-top__title' ) ).toBeNull();
            const bar = view.container.querySelector( '.wplus-live-stream-bar' ) as HTMLElement;
            expect( bar.querySelector( '[aria-label="Reactions"]' ) ).not.toBeNull();
            expect( bar.querySelector( '[aria-label="Share"]' ) ).toBeNull();
            view.unmount();
        }

        // Before the start and after the end too, where the details in the player come back under it.
        for( const stream of [
            { id: 's', state: 'idle' as const, started_at: null, ended_at: null },
            { id: 's', state: 'ended' as const, started_at: Date.now() - 600_000, ended_at: Date.now() - 60_000 }
        ] ){
            const view = render( <EasyStreamApp client={ fakeClient( live( { status: 'ready', stream, media: 'off', tiles: [] } ) ).asClient } title="Friday Q&A" appearance={ { details: 'none' } } phone={ false } /> );
            expect( view.container.querySelector( '.wplus-live-stream-info' ) ).toBeNull();
            expect( screen.queryByText( 'Friday Q&A' ) ).toBeNull();
            view.unmount();
        }

        // The full screen's title, as ever.
        const full = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { details: 'none' } } phone={ false } fullscreen preview /> );
        expect( full.container.querySelector( '.wplus-live-stream-top__title' )!.textContent ).toBe( 'Friday Q&A' );
        full.unmount();
    } );

    it( 'keeps under the player what a viewer on stage does, where the site shows no details', () => {
        const view = render( <EasyStreamApp client={ fakeClient( live( { status: 'ready', onStage: true } ) ).asClient } title="Friday Q&A" appearance={ { details: 'none' } } phone={ false } guests /> );
        const info = view.container.querySelector( '.wplus-live-stream-info' ) as HTMLElement;
        expect( within( info ).getByRole( 'button', { name: 'Leave stage' } ) ).toBeTruthy();
        expect( within( info ).queryByText( 'Friday Q&A' ) ).toBeNull();
        expect( within( info ).queryByRole( 'button', { name: 'Share' } ) ).toBeNull();
        view.unmount();
    } );

    it( 'puts the details above the player and the chat of the stream in one piece, across both, on a computer', () => {
        const view = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { details: 'above' } } phone={ false } /> );
        const app = view.container.querySelector( '.wplus-live-stream-app' )!;
        expect( app.firstElementChild!.classList.contains( 'wplus-live-stream-info' ) ).toBe( true );
        expect( app.querySelector( '.wplus-live-stream-app__main > .wplus-live-stream-info' ) ).toBeNull();
        expect( screen.getByRole( 'heading', { name: 'Friday Q&A' } ) ).toBeTruthy();
        view.unmount();

        // On a phone, under the player.
        const phone = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { details: 'above' } } phone /> );
        expect( phone.container.querySelector( '.wplus-live-stream-app__main > .wplus-live-stream-info' ) ).not.toBeNull();
    } );

    it( 'puts the details of the stream in one piece in the player on a computer: its title and count over the picture, reactions and sharing in its bar', () => {
        const view = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { details: 'player' } } phone={ false } /> );
        expect( view.container.querySelector( '.wplus-live-stream-info' ) ).toBeNull();
        expect( view.container.querySelector( '.wplus-live-stream-top__title' )!.textContent ).toBe( 'Friday Q&A' );
        expect( view.container.querySelector( '.wplus-live-stream-top__count' ) ).not.toBeNull();
        const bar = view.container.querySelector( '.wplus-live-stream-bar' ) as HTMLElement;
        expect( bar.querySelector( '[aria-label="Reactions"]' ) ).not.toBeNull();
        expect( bar.querySelector( '[aria-label="Share"]' ) ).not.toBeNull();
        view.unmount();
    } );

    it( 'keeps the details under the player where a screen stands in place of the picture, before the start and after the end, sharing there', () => {
        // A screen has no bar to hold them: the page lost its way to share the stream before it and after it.
        for( const stream of [
            { id: 's', state: 'idle' as const, started_at: null, ended_at: null },
            { id: 's', state: 'ended' as const, started_at: Date.now() - 600_000, ended_at: Date.now() - 60_000 }
        ] ){
            const view = render( <EasyStreamApp client={ fakeClient( live( { status: 'ready', stream, media: 'off', tiles: [] } ) ).asClient } title="Friday Q&A" appearance={ { details: 'player' } } phone={ false } /> );
            const info = view.container.querySelector( '.wplus-live-stream-info' ) as HTMLElement;
            expect( info.querySelector( '.wplus-live-stream-info__title' )!.textContent ).toBe( 'Friday Q&A' );
            expect( within( info ).getByRole( 'button', { name: 'Share' } ) ).toBeTruthy();
            expect( view.container.querySelector( '.wplus-live-stream-top__title' ) ).toBeNull();
            view.unmount();
        }
    } );

    it( 'shows the controls in a settings page\'s preview where the details are in them, which nothing there wakes', () => {
        vi.useFakeTimers();
        try {
            // Shown with the controls, which rest a few seconds after the pointer leaves; in a preview, kept showing in
            // the player and in its full screen, and resting as on a page with the details under the player.
            const rested = ( appearance : Appearance, fullscreen : boolean, preview : boolean ) => {
                const view = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ appearance } phone={ false } fullscreen={ fullscreen } preview={ preview } /> );
                act( () => { vi.advanceTimersByTime( 10_000 ); } );
                const top = view.container.querySelector( '.wplus-live-stream-top__title' )?.className ?? null;
                const bar = view.container.querySelector( '.wplus-live-stream-bar' )?.className ?? '';
                view.unmount();
                return [ top === null ? null : ! top.includes( '--hidden' ), ! bar.includes( '--hidden' ) ];
            };
            expect( rested( { details: 'player' }, false, false ) ).toEqual( [ false, false ] );
            expect( rested( { details: 'player' }, false, true ) ).toEqual( [ true, true ] );
            expect( rested( { details: 'below' }, true, true ) ).toEqual( [ true, true ] );
            expect( rested( { details: 'below' }, false, true )[1] ).toBe( false );
            // With no details, the bar that has the reactions; on a page, resting.
            expect( rested( { details: 'none' }, false, true ) ).toEqual( [ null, true ] );
            expect( rested( { details: 'none' }, false, false ) ).toEqual( [ null, false ] );
        } finally {
            vi.useRealTimers();
        }
    } );

    it( 'draws a settings page\'s preview as in the full screen in its place, never taking the window or the screen', () => {
        const proto = HTMLElement.prototype as unknown as { showPopover? : () => void };
        const saved = proto.showPopover;
        let shown = 0;
        proto.showPopover = () => { shown++; };
        try {
            const view = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { chat: 'side', chatFull: 'over' } } phone={ false } fullscreen preview /> );
            const root = view.container.querySelector( '.wplus-live-stream-theme' )!;
            expect( root.className ).toContain( 'wplus-live-stream-theme--full' );
            expect( root.className ).toContain( 'wplus-live-stream-theme--chat-on-picture' );
            expect( [ root.hasAttribute( 'popover' ), root.hasAttribute( 'data-wplus-live-stream-window' ), shown ] ).toEqual( [ false, false, 0 ] );
            // Something the page opens meanwhile stays where it is: nothing to lift over a full screen that isn't one.
            const strip = document.createElement( 'div' );
            strip.style.position = 'fixed';
            document.body.append( strip );
            expect( strip.hasAttribute( 'data-wplus-live-stream-lifted' ) ).toBe( false );
            strip.remove();
            expect( root.className ).not.toContain( 'wplus-live-stream-theme--portrait' );
            // A phone's full screen is drawn as one held upright, whatever the window's shape; the page's never is.
            view.unmount();
            const phone = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { chat: 'side' } } phone fullscreen preview /> );
            expect( phone.container.querySelector( '.wplus-live-stream-theme' )!.className ).toContain( 'wplus-live-stream-theme--portrait' );
            phone.unmount();
            const page = render( <EasyStreamApp client={ fakeClient( live() ).asClient } title="Friday Q&A" appearance={ { chat: 'side' } } phone preview /> );
            expect( page.container.querySelector( '.wplus-live-stream-theme' )!.className ).not.toContain( 'wplus-live-stream-theme--portrait' );
        } finally {
            proto.showPopover = saved;
        }
    } );

    it( 'puts the details above the stream or in the player on a computer\'s page alone, under the player on a phone and in the full screen', () => {
        expect( onScreen( { details: 'above' }, false ).details ).toBe( 'above' );
        expect( themeClass( onScreen( { details: 'above' }, false ) ) ).toContain( 'wplus-live-stream-theme--details-above' );
        expect( onScreen( { details: 'player' }, false ).details ).toBe( 'player' );
        expect( onScreen( { details: 'above' }, true ).details ).toBe( 'below' );
        expect( onScreen( { details: 'player' }, false, true ).details ).toBe( 'below' );
        expect( themeClass( onScreen( { details: 'player' }, true ) ) ).not.toContain( 'details-' );
    } );

    it( 'on a phone, draws the chat over a tall player on the page where the site puts it over the picture there, under it where it puts it under', () => {
        const ON = 'wplus-live-stream-theme--chat-on-picture';
        const one = ( appearance : object, phone : boolean, room? : string ) => {
            const view = render( <EasyStreamApp client={ fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) ).asClient } appearance={ appearance } phone={ phone } room={ room } /> );
            const name = view.container.querySelector( '.wplus-live-stream-theme' )!.className;
            view.unmount();
            return name;
        };

        // Over: the light chat over an upright picture on the page as well, the theme saying so for the stylesheet.
        const over = one( { chat: 'side', chatPhone: 'over', shape: '9:16' }, true );
        expect( over ).toContain( ON );
        expect( over ).toContain( 'wplus-live-stream-theme--phone wplus-live-stream-theme--phone-over' );
        expect( over ).toContain( 'wplus-live-stream-theme--chat-over' );
        // Over a wide picture on a phone held upright (a phone's preview is): under it and joined, no tall player.
        const wide = one( { chat: 'side', chatPhone: 'over' }, true );
        expect( wide ).toContain( 'wplus-live-stream-theme--chat-attached' );
        expect( wide ).not.toContain( 'wplus-live-stream-theme--phone-over' );
        expect( wide ).not.toContain( ON );
        // Under: joined to the player under the picture, whatever the site has elsewhere.
        const under = one( { chat: 'over', chatPhone: 'under' }, true );
        expect( under ).toContain( 'wplus-live-stream-theme--chat-attached' );
        expect( under ).not.toContain( 'wplus-live-stream-theme--chat-over' );
        expect( under ).not.toContain( ON );
        // The same as elsewhere: over the picture in the full screen alone, as on a computer.
        expect( one( { chat: 'over', chatPhone: 'same' }, true ) ).not.toContain( ON );
        // Not a phone, and a Better Messages room on the page, which keeps its own colours there.
        expect( one( { chat: 'side', chatPhone: 'over' }, false ) ).not.toContain( 'wplus-live-stream-theme--phone' );
        expect( one( { chat: 'side', chatPhone: 'over' }, true, '<div class="room"></div>' ) ).not.toContain( ON );
    } );

    it( 'reads where a picture shown whole sits in its video, in the middle by default', () => {
        const video = document.createElement( 'video' );
        expect( objectPosition( video ) ).toEqual( [ 0.5, 0.5 ] );
        video.style.objectPosition = '50% 0%';
        document.body.appendChild( video );
        expect( objectPosition( video ) ).toEqual( [ 0.5, 0 ] );
        video.style.objectPosition = '10px 100%';
        expect( objectPosition( video ), 'a length counts as the middle' ).toEqual( [ 0.5, 1 ] );
        // Safari computes a 0 as 0px: the top still, where the logo then follows the picture (it stood in the black
        // under a picture at the top of a tall player).
        video.style.objectPosition = '50% 0px';
        expect( objectPosition( video ) ).toEqual( [ 0.5, 0 ] );
        video.remove();
    } );

    it( 'grows upright for a phone held upright alone on the stage, keeps that shape once the picture goes, and stays wide for several', () => {
        const { asClient, update } = fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) );
        const { container } = render( <EasyStreamApp client={ asClient } title="Launch" /> );
        const root = () => container.querySelector( '.wplus-live-stream-theme' )!;
        const arrives = ( width : number, height : number ) => {
            const video = container.querySelector( 'video' )!;
            Object.defineProperty( video, 'videoWidth', { value: width, configurable: true } );
            Object.defineProperty( video, 'videoHeight', { value: height, configurable: true } );
            fireEvent( video, new Event( 'resize' ) );
        };

        expect( root().className ).not.toContain( 'wplus-live-stream-theme--upright' );
        arrives( 720, 1280 );
        expect( root().className ).toContain( 'wplus-live-stream-theme--upright' );

        // The host away for a moment: the stage keeps its shape rather than jumping.
        update( { tiles: [] } );
        expect( root().className ).toContain( 'wplus-live-stream-theme--upright' );

        update( { tiles: [ person( 'u:1', 'Maya Lee' ), person( 'u:5', 'Olena' ) ] } );
        arrives( 720, 1280 );
        expect( root().className ).not.toContain( 'wplus-live-stream-theme--upright' );

        // A shape the site fixed stays whatever arrives.
        cleanup();
        const fixed = render( <EasyStreamApp client={ fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) ).asClient } appearance={ { shape: '16:9' } } /> );
        const video = fixed.container.querySelector( 'video' )!;
        Object.defineProperty( video, 'videoWidth', { value: 720, configurable: true } );
        Object.defineProperty( video, 'videoHeight', { value: 1280, configurable: true } );
        fireEvent( video, new Event( 'resize' ) );
        expect( fixed.container.querySelector( '.wplus-live-stream-theme' )!.className ).not.toContain( 'wplus-live-stream-theme--upright' );
    } );

    it( 'leaves the Live badge off the picture where the site says so', () => {
        const { asClient } = fakeClient( live() );
        const { rerender } = render( <EasyStreamApp client={ asClient } title="Launch" /> );
        expect( screen.getByText( 'Live' ).className ).toContain( 'wplus-live-stream-badge--live' );

        rerender( <EasyStreamApp client={ asClient } title="Launch" appearance={ { liveBadge: false } } /> );
        expect( screen.queryByText( 'Live' ) ).toBeNull();
    } );

    it( 'takes only plain http and https images into a style or an attribute', () => {
        expect( safeImage( 'https://site.example/logo.png' ) ).toBe( 'https://site.example/logo.png' );
        for( const bad of [ 'javascript:alert(1)', 'https://x.example/a.png"), url(x', 'data:image/png;base64,AA', '/relative.png', 42 ] ){
            expect( safeImage( bad ) ).toBeNull();
        }

        const logo = 'https://site.example/logo.png';
        expect( logoOf( { logo, logoPosition: 'bottom-left', logoWidth: 99, logoOpacity: 5 } ) )
            .toEqual( { src: logo, position: 'bottom-left', width: 40, opacity: 0.05, x: null, y: null } );
        // Its opacity from 1 per cent, and never under it; its width from 2 per cent of the picture's, 12 unless set.
        expect( logoOf( { logo, logoWidth: 0.5, logoOpacity: 0 } ) ).toMatchObject( { width: 2, opacity: 0.01 } );
        expect( logoOf( { logo } ) ).toMatchObject( { width: 12, x: null, y: null } );
        expect( logoOf( { logo, logoPosition: 'middle' as any } )?.position ).toBe( 'top-right' );
        // Its distance from the corner's sides in per cent of the picture, to a tenth, from 0 to 50, or the player's own.
        expect( logoOf( { logo, logoInsetX: 24.66, logoInsetY: 90 } ) ).toMatchObject( { x: 24.7, y: 50 } );
        expect( logoOf( { logo, logoInsetX: -5, logoInsetY: null } ) ).toMatchObject( { x: 0, y: null } );
        expect( logoOf( { logo, logoInsetX: '12' as any, logoInsetY: Number.NaN } ) ).toMatchObject( { x: null, y: null } );
        // The pixels of before, as their share of a picture 800 by 450, and the shares where both are there.
        expect( logoOf( { logo, logoSize: 120, logoX: 40, logoY: 45 } ) ).toMatchObject( { width: 15, x: 5, y: 10 } );
        expect( logoOf( { logo, logoWidth: 20, logoSize: 120, logoInsetX: 3, logoX: 40 } ) ).toMatchObject( { width: 20, x: 3 } );
    } );

    it( 'leaves out the title, the time on air and names on the video where the site says so', () => {
        const { asClient } = fakeClient( live() );
        const { container, rerender } = render( <EasyStreamApp client={ asClient } title="Launch" /> );

        expect( screen.getByText( 'Launch' ) ).toBeTruthy();
        expect( screen.getByLabelText( 'Time on air' ) ).toBeTruthy();
        expect( [ ...container.querySelectorAll( '.wplus-live-stream-tile__name' ) ].map( ( n ) => n.textContent ) ).toEqual( [ 'Maya Lee', 'Olena' ] );

        rerender( <EasyStreamApp client={ asClient } title="Launch" appearance={ { title: false, clock: false, names: false } } /> );
        expect( screen.queryByText( 'Launch' ) ).toBeNull();
        expect( screen.queryByLabelText( 'Time on air' ) ).toBeNull();
        expect( container.querySelectorAll( '.wplus-live-stream-tile__name' ) ).toHaveLength( 0 );
    } );

    it( 'offers the reactions the site chose, any emoji in its order, none at all, and keeps them off the picture where asked', () => {
        const { asClient, update } = fakeClient( { ...live(), reactions: [ { id: 1, kind: '❤️', at: Date.now() } ] } );
        // A name of before is its emoji, and each one is offered once.
        const { container, rerender } = render( <EasyStreamApp client={ asClient } appearance={ { reactions: [ '🔥', 'heart', '🎉', '❤️' ] } } /> );

        const offered = screen.getByRole( 'group', { name: 'Reactions' } );
        expect( [ ...offered.querySelectorAll( 'button' ) ].map( ( b ) => b.getAttribute( 'aria-label' ) ) ).toEqual( [ 'Fire', 'Heart', '🎉' ] );
        expect( container.querySelector( '.wplus-live-stream-floating' )?.textContent ).toBe( '❤️' );

        // What rises over the picture is only what the site offers, whatever else arrives.
        update( { reactions: [ { id: 2, kind: '🖕', at: Date.now() }, { id: 3, kind: '🎉', at: Date.now() }, { id: 4, kind: 'heart', at: Date.now() } ] } );
        expect( container.querySelector( '.wplus-live-stream-floating' )?.textContent ).toBe( '🎉❤️' );

        rerender( <EasyStreamApp client={ asClient } appearance={ { reactions: [], floating: false } } /> );
        expect( screen.queryByRole( 'group', { name: 'Reactions' } ) ).toBeNull();
        expect( container.querySelector( '.wplus-live-stream-floating' ) ).toBeNull();
    } );

    it( 'lets a viewer send any emoji after the offered ones, and lets every emoji rise, only where the site says so', () => {
        const { asClient, client, update } = fakeClient( live() );
        const { container, rerender } = render( <EasyStreamApp client={ asClient } appearance={ { reactions: [ '🔥' ] } } /> );
        expect( screen.queryByLabelText( 'More reactions' ) ).toBeNull();

        rerender( <EasyStreamApp client={ asClient } appearance={ { reactions: [ '🔥' ], anyEmoji: true } } /> );
        const group = screen.getByRole( 'group', { name: 'Reactions' } );
        // after the offered ones, the page having no shared picker: its own few
        const more = screen.getByLabelText( 'More reactions' );
        expect( group.contains( more ) ).toBe( true );
        fireEvent.click( more );
        fireEvent.click( screen.getAllByRole( 'menuitem' )[ 0 ] );
        expect( client.react ).toHaveBeenCalledTimes( 1 );

        // every emoji rises, not only the offered one
        update( { reactions: [ { id: 1, kind: '🎉', at: Date.now() }, { id: 2, kind: '🔥', at: Date.now() } ] } );
        expect( container.querySelector( '.wplus-live-stream-floating' )?.textContent ).toBe( '🎉🔥' );

        // with nothing offered, the picker alone
        rerender( <EasyStreamApp client={ asClient } appearance={ { reactions: [], anyEmoji: true } } /> );
        expect( screen.getByRole( 'group', { name: 'Reactions' } ).querySelectorAll( '.wplus-live-stream-reaction:not(.wplus-live-stream-reaction--more)' ) ).toHaveLength( 0 );
        expect( screen.getByLabelText( 'More reactions' ) ).toBeTruthy();
    } );

    it( 'puts the logo over the picture, in its corner, at its size and opacity', () => {
        const { asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'bottom-right', logoWidth: 15, logoOpacity: 60 } } /> );

        const logo = container.querySelector( '.wplus-live-stream-stage .wplus-live-stream-logo-frame > .wplus-live-stream-logo' ) as HTMLImageElement;
        expect( logo.className ).toBe( 'wplus-live-stream-logo wplus-live-stream-logo--bottom-right' );
        expect( [ logo.getAttribute( 'src' ), logo.style.width, logo.style.opacity, logo.alt ] ).toEqual( [ 'https://site.example/logo.png', '15%', '0.6', '' ] );
        expect( logo.style.getPropertyValue( '--wplus-live-stream-logo-x' ) ).toBe( '' );
        // Viewers have the image alone, which never moves.
        expect( logo.getAttribute( 'data-wplus-live-stream-tip' ) ).toBeNull();
    } );

    it( 'puts the logo at the distance the site set from its corner\'s side and from its top or bottom, in shares of the picture', () => {
        const { asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'top-left', logoInsetX: 3.5, logoInsetY: 2 } } /> );

        const logo = container.querySelector( '.wplus-live-stream-stage .wplus-live-stream-logo' ) as HTMLImageElement;
        expect( logo.className ).toBe( 'wplus-live-stream-logo wplus-live-stream-logo--top-left wplus-live-stream-logo--x wplus-live-stream-logo--y' );
        expect( [ logo.style.getPropertyValue( '--wplus-live-stream-logo-x' ), logo.style.getPropertyValue( '--wplus-live-stream-logo-y' ) ] ).toEqual( [ '3.5%', '2%' ] );
    } );

    it( 'keeps the logo to the picture, without the bars a picture of another shape leaves in the stage', () => {
        const { asClient, update } = fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) );
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { logo: 'https://site.example/logo.png' } } /> );
        const stage = container.querySelector( '.wplus-live-stream-stage' ) as HTMLElement;
        const frame = () => container.querySelector( '.wplus-live-stream-logo-frame' ) as HTMLElement;
        const box = ( width : number, height : number ) => () => ( { left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON(){} } ) as DOMRect;
        const arrives = ( stageWidth : number, stageHeight : number, width : number, height : number ) => {
            const video = container.querySelector( 'video' )!;
            stage.getBoundingClientRect = box( stageWidth, stageHeight );
            video.getBoundingClientRect = box( stageWidth, stageHeight );
            Object.defineProperty( video, 'videoWidth', { value: width, configurable: true } );
            Object.defineProperty( video, 'videoHeight', { value: height, configurable: true } );
            fireEvent( video, new Event( 'resize' ) );
        };
        const at = () => [ frame().style.left, frame().style.top, frame().style.width, frame().style.height, frame().style.getPropertyValue( '--wplus-live-stream-picture-below' ) ];

        // A camera alone, shown whole: a standard picture in a wide stage, with bars at its sides.
        arrives( 800, 450, 1440, 1080 );
        expect( at() ).toEqual( [ '100px', '0px', '600px', '450px', '0px' ] );
        // A wide one in a stage as tall as a standard screen in full screen, with bars above and below it.
        arrives( 800, 600, 1920, 1080 );
        expect( at() ).toEqual( [ '0px', '75px', '800px', '450px', '75px' ] );

        // Two side by side: the whole stage.
        update( { tiles: [ person( 'u:1', 'Maya Lee' ), person( 'u:5', 'Olena' ) ] } );
        expect( frame().getAttribute( 'style' ) ).toBeNull();
        // Before the start, a screen and no picture: the whole stage.
        update( { stream: { id: 's', state: 'idle', started_at: null, ended_at: null }, tiles: [] } );
        expect( frame().getAttribute( 'style' ) ).toBeNull();
    } );

    it( 'says on a phone when the chat over the stage stands below the picture, for the stylesheet to leave its messages unfaded', () => {
        // A stream set to an upright picture keeps the chat over it on a phone held upright, and a wide picture coming
        // all the same stands at the top, the chat then under it on the dark.
        const { asClient } = fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) );
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { chat: 'side', chatPhone: 'over', shape: '9:16' } } phone /> );
        expect( container.querySelector( '.wplus-live-stream-theme' )!.className ).toContain( 'wplus-live-stream-theme--chat-on-picture' );
        const stage = container.querySelector( '.wplus-live-stream-stage' ) as HTMLElement;
        const side = container.querySelector( '.wplus-live-stream-app__side' ) as HTMLElement;
        const box = ( top : number, width : number, height : number ) => () => ( { left: 0, top, width, height, right: width, bottom: top + height, x: 0, y: top, toJSON(){} } ) as DOMRect;
        // A phone held upright: a stage of 390 by 650, the chat over its lower 377 pixels.
        stage.getBoundingClientRect = box( 0, 390, 650 );
        side.getBoundingClientRect = box( 273, 390, 377 );
        const arrives = ( width : number, height : number ) => {
            const video = container.querySelector( 'video' )!;
            // At the top of the stage, as the stylesheet puts a picture shown whole on a phone with the chat over it.
            video.style.objectPosition = '50% 0%';
            video.getBoundingClientRect = box( 0, 390, 650 );
            Object.defineProperty( video, 'videoWidth', { value: width, configurable: true } );
            Object.defineProperty( video, 'videoHeight', { value: height, configurable: true } );
            fireEvent( video, new Event( 'resize' ) );
        };
        const below = () => stage.classList.contains( 'wplus-live-stream-stage--chat-below' );

        // A wide picture, 219 pixels tall at the top: the chat starts under it, on the dark.
        arrives( 1280, 720 );
        expect( below() ).toBe( true );
        // An upright one fills the stage: the chat is on the picture.
        arrives( 720, 1280 );
        expect( below() ).toBe( false );
        // A square one reaches 390 pixels down, into the chat.
        arrives( 1080, 1080 );
        expect( below() ).toBe( false );
    } );

    it( 'still says the chat stands below the picture once the chat is hidden and shown again, a new chat measured', () => {
        const { asClient } = fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) );
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { chat: 'side', chatPhone: 'over', shape: '9:16' } } phone /> );
        // Every chat drawn, the one shown again too, over the lower 377 pixels of a stage of 390 by 650.
        const was = Element.prototype.getBoundingClientRect;
        Element.prototype.getBoundingClientRect = function( this : Element ){
            const top = this.classList.contains( 'wplus-live-stream-app__side' ) ? 273 : 0;
            const height = top ? 377 : 650;
            return { left: 0, top, width: 390, height, right: 390, bottom: top + height, x: 0, y: top, toJSON(){} } as DOMRect;
        };
        try {
            const stage = container.querySelector( '.wplus-live-stream-stage' ) as HTMLElement;
            const video = container.querySelector( 'video' )!;
            video.style.objectPosition = '50% 0%';
            Object.defineProperty( video, 'videoWidth', { value: 1280, configurable: true } );
            Object.defineProperty( video, 'videoHeight', { value: 720, configurable: true } );
            fireEvent( video, new Event( 'resize' ) );
            expect( stage.className ).toContain( 'wplus-live-stream-stage--chat-below' );

            const side = container.querySelector( '.wplus-live-stream-app__side' );
            fireEvent.click( screen.getByRole( 'button', { name: 'Hide chat' } ) );
            expect( container.querySelector( '.wplus-live-stream-app__side' ) ).toBeNull();
            expect( container.querySelector( '.wplus-live-stream-stage' )!.className, 'no chat, nothing below the picture' ).not.toContain( 'wplus-live-stream-stage--chat-below' );
            fireEvent.click( screen.getByRole( 'button', { name: 'Show chat' } ) );
            expect( container.querySelector( '.wplus-live-stream-app__side' ) ).not.toBe( side );
            expect( container.querySelector( '.wplus-live-stream-stage' ), 'the same stage' ).toBe( stage );
            expect( stage.className, 'the chat shown again, under the same picture' ).toContain( 'wplus-live-stream-stage--chat-below' );
        } finally {
            Element.prototype.getBoundingClientRect = was;
        }
    } );

    it( 'never says the chat stands below the picture off a phone', () => {
        const { asClient } = fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) );
        // A computer, its picture measured for the logo, the chat under the stage.
        const { container } = render( <EasyStreamApp client={ asClient } appearance={ { chat: 'over', logo: 'https://site.example/logo.png' } } /> );
        const stage = container.querySelector( '.wplus-live-stream-stage' ) as HTMLElement;
        const side = container.querySelector( '.wplus-live-stream-app__side' ) as HTMLElement;
        const box = ( top : number, width : number, height : number ) => () => ( { left: 0, top, width, height, right: width, bottom: top + height, x: 0, y: top, toJSON(){} } ) as DOMRect;
        stage.getBoundingClientRect = box( 0, 800, 450 );
        side.getBoundingClientRect = box( 450, 800, 300 );
        const video = container.querySelector( 'video' )!;
        video.getBoundingClientRect = box( 0, 800, 450 );
        Object.defineProperty( video, 'videoWidth', { value: 1280, configurable: true } );
        Object.defineProperty( video, 'videoHeight', { value: 720, configurable: true } );
        fireEvent( video, new Event( 'resize' ) );
        expect( container.querySelector( '.wplus-live-stream-logo-frame' )!.getAttribute( 'style' ), 'the picture was measured' ).not.toBeNull();
        expect( stage.className ).not.toContain( 'wplus-live-stream-stage--chat-below' );
    } );

    it( 'lets a settings page\'s preview drag the logo, saying where it was let go: the corner nearest it and its distance in shares of the picture', () => {
        const { asClient } = fakeClient( live() );
        const { container, rerender } = render( <EasyStreamApp client={ asClient } preview appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'top-right', logoWidth: 12.5 } } /> );
        const logo = container.querySelector( '.wplus-live-stream-stage .wplus-live-stream-logo' ) as HTMLImageElement;
        expect( logo.className ).toContain( 'wplus-live-stream-logo--movable' );
        expect( logo.getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'Drag the logo to place it. Pull its round handle to size it.' );

        const heard : any[] = [];
        container.addEventListener( 'wplus-live-stream-logo-move', ( e ) => heard.push( ( e as CustomEvent ).detail ) );
        // A picture of 800 by 450, a logo of 100 by 40 in its top right corner, held 10 pixels into it.
        const box = ( left : number, top : number, width : number, height : number ) => () => ( { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON(){} } ) as DOMRect;
        logo.parentElement!.getBoundingClientRect = box( 0, 0, 800, 450 );
        logo.getBoundingClientRect = box( 686, 14, 100, 40 );

        // A press without a move leaves it where it is.
        fireEvent.pointerDown( logo, { pointerId: 1, clientX: 696, clientY: 24 } );
        fireEvent.pointerUp( logo, { pointerId: 1, clientX: 697, clientY: 25 } );
        expect( heard ).toEqual( [] );

        fireEvent.pointerDown( logo, { pointerId: 1, clientX: 696, clientY: 24 } );
        // Moved where it is held, and let go near the bottom left: 40 pixels from the side, 30 from the bottom, 5 and
        // 6.7 per cent of the picture.
        fireEvent.pointerMove( logo, { pointerId: 1, clientX: 50, clientY: 390 } );
        expect( [ logo.style.left, logo.style.top ] ).toEqual( [ '40px', '380px' ] );
        fireEvent.pointerUp( logo, { pointerId: 1, clientX: 50, clientY: 390 } );
        expect( heard ).toEqual( [ { position: 'bottom-left', x: 5, y: 6.7 } ] );
        // It stays where it was let go, until the site's settings say again.
        expect( logo.style.left ).toBe( '' );
        expect( logo.className ).toContain( 'wplus-live-stream-logo--bottom-left' );
        expect( [ logo.style.getPropertyValue( '--wplus-live-stream-logo-x' ), logo.style.getPropertyValue( '--wplus-live-stream-logo-y' ) ] ).toEqual( [ '5%', '6.7%' ] );

        // Dragged past the edge, it is held at it.
        fireEvent.pointerDown( logo, { pointerId: 1, clientX: 696, clientY: 24 } );
        fireEvent.pointerUp( logo, { pointerId: 1, clientX: 2000, clientY: -300 } );
        expect( heard[1] ).toEqual( { position: 'top-right', x: 0, y: 0 } );

        // A preview drawn at half its size: the same shares of the picture, whatever the screen measures.
        Object.defineProperty( logo.parentElement!, 'offsetWidth', { configurable: true, value: 1600 } );
        fireEvent.pointerDown( logo, { pointerId: 1, clientX: 696, clientY: 24 } );
        fireEvent.pointerUp( logo, { pointerId: 1, clientX: 50, clientY: 390 } );
        expect( heard[2] ).toEqual( { position: 'bottom-left', x: 5, y: 6.7 } );

        // The site's settings again: where they say.
        rerender( <EasyStreamApp client={ asClient } preview appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'top-left', logoInsetX: 1, logoInsetY: 2, logoWidth: 12.5 } } /> );
        expect( logo.className ).toContain( 'wplus-live-stream-logo--top-left' );
        expect( logo.style.getPropertyValue( '--wplus-live-stream-logo-x' ) ).toBe( '1%' );
    } );

    it( 'lets a studio that places the logo move it over the host\'s own picture before going live, and never while live', () => {
        const local : Tile = { ...person( 'u:1', 'Maya Lee' ), local: true };
        const { asClient, update } = fakeClient( { stream: { id: 's', state: 'idle', started_at: null, ended_at: null }, media: 'live', you: { identity: 'u:1', role: 'host', name: 'Maya Lee', chat: 'write', mod: true }, tiles: [ local ] } as Partial<EasyStreamState> );
        const { container, rerender } = render( <EasyStreamApp client={ asClient } placeLogo appearance={ { logo: 'https://site.example/logo.png' } } /> );
        const movable = () => container.querySelector( '.wplus-live-stream-logo' )?.className.includes( 'wplus-live-stream-logo--movable' );
        expect( movable() ).toBe( true );

        update( { stream: { id: 's', state: 'live', started_at: Date.now(), ended_at: null } } );
        expect( movable() ).toBe( false );

        // Only where the page places it.
        update( { stream: { id: 's', state: 'idle', started_at: null, ended_at: null } } );
        rerender( <EasyStreamApp client={ asClient } appearance={ { logo: 'https://site.example/logo.png' } } /> );
        expect( movable() ).toBe( false );
    } );

    it( 'lets a settings page\'s preview size the logo with the handle at the corner away from its own, saying how wide in a share of the picture', () => {
        const { asClient } = fakeClient( live() );
        const { container } = render( <EasyStreamApp client={ asClient } preview appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'top-right', logoWidth: 12.5, logoOpacity: 1 } } /> );
        const logo = container.querySelector( '.wplus-live-stream-stage .wplus-live-stream-logo' ) as HTMLElement;
        // The image faint as the site has it, the handle not: it is the frame's, beside the image.
        expect( ( logo.querySelector( '.wplus-live-stream-logo__image' ) as HTMLImageElement ).style.opacity ).toBe( '0.01' );
        expect( logo.style.opacity ).toBe( '' );
        // In the top right corner, so its handle is at the bottom left, pulled out leftwards and down.
        const handle = logo.querySelector( '.wplus-live-stream-logo__size' ) as HTMLElement;
        expect( handle.className ).toBe( 'wplus-live-stream-logo__size wplus-live-stream-logo__size--bottom-left' );

        const heard : any[] = [];
        const moved : any[] = [];
        container.addEventListener( 'wplus-live-stream-logo-size', ( e ) => heard.push( ( e as CustomEvent ).detail ) );
        container.addEventListener( 'wplus-live-stream-logo-move', ( e ) => moved.push( ( e as CustomEvent ).detail ) );
        const box = ( left : number, top : number, width : number, height : number ) => () => ( { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON(){} } ) as DOMRect;
        logo.parentElement!.getBoundingClientRect = box( 0, 0, 800, 450 );
        logo.getBoundingClientRect = box( 686, 14, 100, 40 );

        // 60 pixels to the left: 60 wider, 160 of the picture's 800, as it shows while pulled.
        fireEvent.pointerDown( handle, { pointerId: 1, clientX: 686, clientY: 54 } );
        fireEvent.pointerMove( handle, { pointerId: 1, clientX: 626, clientY: 54 } );
        expect( logo.style.width ).toBe( '20%' );
        expect( logo.className ).toContain( 'wplus-live-stream-logo--sizing' );
        fireEvent.pointerUp( handle, { pointerId: 1, clientX: 626, clientY: 54 } );
        expect( heard ).toEqual( [ { width: 20 } ] );
        // Not a move of the logo, and as wide as it was made until the site's settings say again.
        expect( moved ).toEqual( [] );
        expect( logo.style.width ).toBe( '20%' );
        expect( logo.className ).not.toContain( 'wplus-live-stream-logo--sizing' );

        // Pulled up, in towards its corner, by more than across: smaller as much as its shape says, 10 down is 25 wide.
        fireEvent.pointerDown( handle, { pointerId: 1, clientX: 686, clientY: 54 } );
        fireEvent.pointerUp( handle, { pointerId: 1, clientX: 690, clientY: 44 } );
        expect( heard[1] ).toEqual( { width: 9.4 } );

        // Never past the bounds of a logo's width.
        fireEvent.pointerDown( handle, { pointerId: 1, clientX: 686, clientY: 54 } );
        fireEvent.pointerUp( handle, { pointerId: 1, clientX: 2000, clientY: 54 } );
        expect( heard[2] ).toEqual( { width: 2 } );
        fireEvent.pointerDown( handle, { pointerId: 1, clientX: 686, clientY: 54 } );
        fireEvent.pointerUp( handle, { pointerId: 1, clientX: -2000, clientY: 54 } );
        expect( heard[3] ).toEqual( { width: 40 } );

        // A preview drawn at half its size: the same share of the picture, whatever the screen measures.
        Object.defineProperty( logo.parentElement!, 'offsetWidth', { configurable: true, value: 1600 } );
        fireEvent.pointerDown( handle, { pointerId: 1, clientX: 686, clientY: 54 } );
        fireEvent.pointerUp( handle, { pointerId: 1, clientX: 626, clientY: 54 } );
        expect( heard[4] ).toEqual( { width: 20 } );
    } );

    it( 'puts the handle at the corner away from the logo\'s own in each corner', () => {
        const { asClient } = fakeClient( live() );
        const { container, rerender } = render( <EasyStreamApp client={ asClient } preview appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'bottom-left' } } /> );
        const handle = () => container.querySelector( '.wplus-live-stream-logo__size' )?.className;
        expect( handle() ).toBe( 'wplus-live-stream-logo__size wplus-live-stream-logo__size--top-right' );
        rerender( <EasyStreamApp client={ asClient } preview appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'top-left' } } /> );
        expect( handle() ).toBe( 'wplus-live-stream-logo__size wplus-live-stream-logo__size--bottom-right' );
        rerender( <EasyStreamApp client={ asClient } preview appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'bottom-right' } } /> );
        expect( handle() ).toBe( 'wplus-live-stream-logo__size wplus-live-stream-logo__size--top-left' );
        // Only in a preview: viewers have the image alone.
        rerender( <EasyStreamApp client={ asClient } appearance={ { logo: 'https://site.example/logo.png', logoPosition: 'bottom-right' } } /> );
        expect( handle() ).toBeUndefined();
        expect( container.querySelector( '.wplus-live-stream-logo' )?.tagName ).toBe( 'IMG' );
    } );

    it( 'shows the cover before the stream starts and after it ends, never over the picture', () => {
        const { update, asClient } = fakeClient();
        const { container } = render( <EasyStreamApp client={ asClient } cover="https://site.example/cover.jpg" /> );
        const cover = () => container.querySelector( '.wplus-live-stream-cover' ) as HTMLElement | null;

        expect( cover()?.style.backgroundImage ).toBe( 'url("https://site.example/cover.jpg")' );

        update( live() );
        expect( cover() ).toBeNull();

        update( { stream: { id: 's', state: 'ended', started_at: 1, ended_at: 2 }, tiles: [] } );
        expect( cover() ).toBeTruthy();
    } );

    it( 'shows no cover from an address that isn\'t a plain image\'s', () => {
        const { asClient } = fakeClient();
        const { container } = render( <EasyStreamApp client={ asClient } cover={ 'https://x.example/a.jpg"); background: url("https://evil.example/' } /> );

        expect( container.querySelector( '.wplus-live-stream-cover' ) ).toBeNull();
    } );

    it( 'leaves the emoji picker out where the site says so', () => {
        const { asClient } = fakeClient();
        render( <EasyStreamApp client={ asClient } appearance={ { emoji: false } } /> );

        expect( screen.queryByLabelText( 'Emoji' ) ).toBeNull();
    } );

    it( 'reaches nothing beyond itself as a settings page\'s preview: no warning before leaving', () => {
        const host = { identity: 'u:1', role: 'host' as const, name: 'Host', chat: 'write' as const, mod: true };
        const { asClient } = fakeClient( { ...live(), you: host, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } manage={ false } preview /> );

        const leaving = new Event( 'beforeunload', { cancelable: true } );
        window.dispatchEvent( leaving );
        expect( leaving.defaultPrevented ).toBe( false );
    } );
} );

describe( 'the full screen\'s title and the logo', () => {
    it( 'ends the title where a top right logo starts, a share of the picture\'s width, and leaves it be elsewhere', async () => {
        let full : Element | null = null;
        Object.defineProperty( document, 'fullscreenEnabled', { configurable: true, value: true } );
        Object.defineProperty( document, 'fullscreenElement', { configurable: true, get: () => full } );
        Element.prototype.requestFullscreen = ( async function( this : Element ){ full = this; document.dispatchEvent( new Event( 'fullscreenchange' ) ); } ) as any;
        try {
            const top = async ( appearance : object ) => {
                full = null;
                const view = render( <EasyStreamApp client={ fakeClient( live( { tiles: [ person( 'u:1', 'Maya Lee' ) ] } ) ).asClient } title="Launch" appearance={ appearance } /> );
                await act( async () => { fireEvent.click( screen.getByLabelText( 'Full screen' ) ); } );
                const padding = view.container.querySelector<HTMLElement>( '.wplus-live-stream-top' )!.style.paddingRight;
                view.unmount();
                return padding;
            };
            expect( await top( { logo: 'https://site.example/logo.png', logoWidth: 12, logoInsetX: 3.3 } ) ).toBe( 'calc(15.3% + 8px)' );
            expect( await top( { logo: 'https://site.example/logo.png', logoWidth: 12 } ), 'the default distance, 14px' ).toBe( 'calc(12% + 22px)' );
            expect( await top( { logo: 'https://site.example/logo.png', logoPosition: 'bottom-right' } ) ).toBe( '' );
            expect( await top( {} ) ).toBe( '' );
        } finally {
            delete ( document as any ).fullscreenEnabled;
            delete ( document as any ).fullscreenElement;
            delete ( Element.prototype as any ).requestFullscreen;
        }
    } );
} );
