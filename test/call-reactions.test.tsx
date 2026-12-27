// Emoji reactions in a call (components/calls/reactions.tsx): the dock's
// Reactions opens the emoji the site offers and sends the one pressed, the reactions the host passes rise over the stage
// with the sender's name and show on the sender's tile, and a call without them draws none of it.
import React, { createRef } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { configureUi, setUiUsers } from '../src/index.ts';
import { type CallParticipant } from '../src/calls.ts';
import { fakeCall, fakeTrack, participant } from '../src/testing.ts';
import CallView from '../src/components/calls/call-screen.tsx';
import { CallContext } from '../src/components/calls/context.ts';
import { TileReaction, reactionsPerLine } from '../src/components/calls/reactions.tsx';

beforeEach( () => {
    Object.defineProperty( navigator, 'mediaDevices', {
        configurable: true,
        value: { enumerateDevices: async () => [], getUserMedia: vi.fn( async () => { throw new Error( 'no device' ); } ) },
    } );
    configureUi( { translate: ( text ) => text, currentUserId: () => 42 } );
    setUiUsers( [ [ 34, { name: 'Ann' } ], [ 42, { name: 'Ben' } ] ] );
} );

afterEach( () => {
    cleanup();
    window.localStorage.clear();
    delete ( window as { wordplusPickers?: unknown } ).wordplusPickers;
    delete ( window as { wordplusPickersConfig?: unknown } ).wordplusPickersConfig;
} );

const LAYOUTS = [ 'group-video', 'group-audio', 'private' ] as const;

const people = () => new Map<string, CallParticipant>( [
    [ 'me', participant( 'me', { name: 'Ben' } ) ],
    [ 'user_34', participant( 'user_34', { name: 'Ann', video: fakeTrack(), audio: fakeTrack() } ) ],
] );

const draw = ( layout: typeof LAYOUTS[ number ], extra: Record<string, unknown> = {} ) => {
    const call = fakeCall( { participants: people(), action: 'call_in_progress', ...extra } as never );
    return render( <CallView call={ { ...call, wrapper: createRef<HTMLDivElement>() as never } } layout={ layout } /> );
};

const reactions = ( over: Record<string, unknown> = {} ) => ( { offered: [ '👍', '🎉' ], any: false, send: vi.fn(), feed: [], ...over } );

describe( 'Hide Reactions', () => {
    it.each( LAYOUTS )( 'hides both displays on %s, keeps sending and remembers the choice', async layout => {
        const rule = reactions( { feed: [ { id: 1, at: Date.now(), from: 'user_34', name: 'Ann', emoji: '👍' } ] } );
        const first = draw( layout, { reactions: rule } );
        const open = async ( container: HTMLElement ) => {
            await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-more' )! ); } );
            return container.querySelector( '.wplus-layout-hide-reactions' )!;
        };
        expect( first.container.querySelector( '.wplus-call-rising__item' ) ).toBeTruthy();
        const row = await open( first.container );
        fireEvent.click( row );
        expect( row.getAttribute( 'aria-checked' ) ).toBe( 'true' );
        expect( first.container.querySelector( '.wplus-call-rising__item, .wplus-tile-reaction' ) ).toBeNull();
        expect( first.container.querySelector( '.wplus-call-reactions-toggle' ) ).toBeTruthy();
        first.unmount();
        const next = draw( layout, { reactions: rule } );
        expect( next.container.querySelector( '.wplus-call-rising__item, .wplus-tile-reaction' ) ).toBeNull();
        const again = await open( next.container );
        fireEvent.click( again );
        expect( again.getAttribute( 'aria-checked' ) ).toBe( 'false' );
        expect( next.container.querySelector( '.wplus-call-rising__item' ) ).toBeNull();
    } );
} );

describe( 'the dock\'s Reactions', () => {
    it( 'keeps the dock open with every reaction disabled during a pause, including More', async () => {
        Object.assign( window, { wordplusPickersConfig: {}, wordplusPickers: { open: vi.fn() } } );
        const { container } = draw( 'group-video', { reactions: reactions( { any: true, paused: true } ) } );
        await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-reactions-toggle' )! ); } );
        const buttons = Array.from( document.querySelectorAll<HTMLButtonElement>( '.wplus-call-reaction' ) );
        expect( buttons ).toHaveLength( 3 );
        expect( buttons.every( b => b.disabled ) ).toBe( true );
    } );
    it( 'is not there where the call has no reactions', async () => {
        for ( const layout of LAYOUTS ) {
            const { container, unmount } = draw( layout );
            await act( async () => {} );
            expect( container.querySelector( '.wplus-call-reactions-toggle' ), layout ).toBeNull();
            unmount();
        }
    } );

    it( 'opens the offered emoji and sends the one pressed, in every kind of call', async () => {
        for ( const layout of LAYOUTS ) {
            const given = reactions();
            const { container, unmount } = draw( layout, { reactions: given } );
            await act( async () => {} );

            const toggle = container.querySelector<HTMLElement>( '.wplus-call-reactions-toggle' );
            expect( toggle, layout ).not.toBeNull();
            await act( async () => { fireEvent.click( toggle! ); } );

            const buttons = [ ...document.querySelectorAll<HTMLButtonElement>( '.wplus-call-reactions .wplus-call-reaction' ) ];
            expect( buttons.map( ( b ) => b.getAttribute( 'aria-label' ) ), layout ).toEqual( [ '👍', '🎉' ] );

            await act( async () => { fireEvent.click( buttons[ 1 ]! ); } );
            expect( given.send, layout ).toHaveBeenCalledWith( '🎉' );
            // it stays open for another
            expect( document.querySelector( '.wplus-call-reactions' ), layout ).not.toBeNull();
            unmount();
        }
    } );

    // Both place themselves against the call: drawn inside the dock of a call between two, which is placed on its own,
    // the row opened far below its button, out of sight, and the reactions rose within the dock's height.
    it( 'opens the row and raises the reactions in the call, not in its dock, in every kind of call', async () => {
        const DOCK = '.wplus-call-controls, [part="call-controls"], .wplus-call-buttons, .wplus-group-call-controls-v2, .wplus-group-call-controls-buttons';
        for ( const layout of LAYOUTS ) {
            const feed = [ { id: 1, emoji: '👍', from: 'user_34', name: 'Ann', at: Date.now() } ];
            const { container, unmount } = draw( layout, { reactions: reactions( { feed } ) } );
            await act( async () => {} );
            await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-reactions-toggle' )! ); } );

            const row = container.querySelector<HTMLElement>( '.wplus-call-reactions' );
            const rising = container.querySelector<HTMLElement>( '.wplus-call-rising' );
            expect( row, layout ).not.toBeNull();
            expect( rising, layout ).not.toBeNull();
            expect( row!.closest( DOCK ), layout ).toBeNull();
            expect( rising!.closest( DOCK ), layout ).toBeNull();
            expect( row!.closest( '.wplus-call-container' ), layout ).not.toBeNull();
            expect( rising!.closest( '.wplus-call-container' ), layout ).not.toBeNull();
            unmount();
        }
    } );

    it( 'is not there for someone who may not send, who still sees what others send', async () => {
        const now = Date.now();
        const { container } = draw( 'group-video', { reactions: reactions( { send: undefined, feed: [ { id: 1, emoji: '👍', from: 'user_34', name: 'Ann', at: now } ] } ) } );
        await act( async () => {} );
        expect( container.querySelector( '.wplus-call-reactions-toggle' ) ).toBeNull();
        expect( container.querySelector( '.wplus-call-rising__item' )?.textContent ).toBe( '👍Ann' );
    } );

    it( 'offers More Reactions with Any Emoji only where the page has the site\'s picker', async () => {
        const first = draw( 'group-video', { reactions: reactions( { any: true } ) } );
        await act( async () => {} );
        await act( async () => { fireEvent.click( first.container.querySelector( '.wplus-call-reactions-toggle' )! ); } );
        expect( document.querySelector( '.wplus-call-reaction-more' ) ).toBeNull();
        first.unmount();

        const open = vi.fn( async () => () => {} );
        Object.assign( window, { wordplusPickersConfig: {}, wordplusPickers: { open } } );
        const second = draw( 'group-video', { reactions: reactions( { any: true } ) } );
        await act( async () => {} );
        await act( async () => { fireEvent.click( second.container.querySelector( '.wplus-call-reactions-toggle' )! ); } );
        const more = document.querySelector<HTMLButtonElement>( '.wplus-call-reaction-more' );
        expect( more ).not.toBeNull();
        await act( async () => { fireEvent.click( more! ); } );
        expect( open ).toHaveBeenCalledWith( expect.objectContaining( { emoji: true, gifs: false, dark: true } ) );
    } );

    // The site's picker, open from More Reactions, as the SDK draws it: an element of its own on the page, its
    // emoji in its shadow root.
    const openPicker = async ( given: ReturnType<typeof reactions> ) => {
        const closed = vi.fn();
        let insert: ( ( emoji: string ) => void ) | undefined;
        const open = vi.fn( async ( options: { onInsert: ( emoji: string ) => void } ) => {
            insert = options.onInsert;
            return closed;
        } );
        Object.assign( window, { wordplusPickersConfig: {}, wordplusPickers: { open } } );
        const { container } = draw( 'group-video', { reactions: given } );
        await act( async () => {} );
        await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-reactions-toggle' )! ); } );
        await act( async () => { fireEvent.click( document.querySelector( '.wplus-call-reaction-more' )! ); } );
        expect( open ).toHaveBeenCalled();

        const element = document.createElement( 'wplus-pickers' );
        const emoji = document.createElement( 'button' );
        element.attachShadow( { mode: 'open' } ).append( emoji );
        document.body.append( element );
        onTestFinished( () => element.remove() );
        return { closed, emoji, insert: ( value: string ) => insert!( value ) };
    };

    // A press in it went to the document as a press outside the row (the picker is not in the row, and its shadow
    // root hides the emoji from `closest`), so the row closed, and the picker with it, before the emoji's click.
    it( 'stays open with the site\'s picker for a press in it, and sends what it gives', async () => {
        const given = reactions( { any: true } );
        const picker = await openPicker( given );

        await act( async () => { fireEvent.pointerDown( picker.emoji ); } );
        expect( document.querySelector( '.wplus-call-reactions' ) ).not.toBeNull();
        expect( picker.closed ).not.toHaveBeenCalled();
        await act( async () => { picker.insert( '🔥' ); } );
        expect( given.send ).toHaveBeenCalledWith( '🔥' );

        // a press anywhere else still closes both
        await act( async () => { fireEvent.pointerDown( document.body ); } );
        expect( document.querySelector( '.wplus-call-reactions' ) ).toBeNull();
        expect( picker.closed ).toHaveBeenCalled();
    } );

    // The picker closes on Escape before the page hears it and marks it taken: the row stays for the next Escape.
    it( 'leaves an Escape the picker took to the picker, and closes on the next', async () => {
        await openPicker( reactions( { any: true } ) );
        const take = ( event: KeyboardEvent ) => event.preventDefault();
        window.addEventListener( 'keydown', take, true );
        await act( async () => { fireEvent.keyDown( document.body, { key: 'Escape' } ); } );
        window.removeEventListener( 'keydown', take, true );
        expect( document.querySelector( '.wplus-call-reactions' ) ).not.toBeNull();

        await act( async () => { fireEvent.keyDown( document.body, { key: 'Escape' } ); } );
        expect( document.querySelector( '.wplus-call-reactions' ) ).toBeNull();
    } );

    // Six offered and More Reactions had More alone on a second line of a row six wide.
    it( 'puts as many to a line as leaves More Reactions none of its own', async () => {
        expect( [ 1, 2, 6, 7, 8, 9, 12, 13 ].map( reactionsPerLine ) ).toEqual( [ 1, 2, 6, 7, 4, 5, 6, 7 ] );

        Object.assign( window, { wordplusPickersConfig: {}, wordplusPickers: { open: vi.fn( async () => () => {} ) } } );
        const { container } = draw( 'group-video', { reactions: reactions( { any: true, offered: [ '👍', '❤️', '😂', '😮', '👏', '🎉' ] } ) } );
        await act( async () => {} );
        await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-reactions-toggle' )! ); } );
        const row = document.querySelector<HTMLElement>( '.wplus-call-reactions-row' )!;
        expect( row.querySelectorAll( '.wplus-call-reaction' ) ).toHaveLength( 7 );
        expect( row.style.getPropertyValue( '--wplus-call-reactions-line' ) ).toBe( '7' );
    } );
} );

describe( 'the modules the reactions draw with', () => {
    // Better Messages builds the call screens with the classic JSX runtime (its babel's @babel/react), where JSX is
    // React.createElement: a module with JSX and no React of its own throws "React is not defined" there, which this
    // package's own build and tests never see. Easy Stream's parts were written for the automatic runtime, and the
    // reactions draw with one (EmojiGlyph), so every module they take in is checked: compiled as Better Messages
    // compiles it, a module that comes out calling React.createElement names React itself.
    it( 'each name React where they have JSX', () => {
        const root = resolve( dirname( fileURLToPath( import.meta.url ) ), '../src/components/calls/reactions.tsx' );
        const seen = new Set<string>();
        const missing: string[] = [];
        const walk = ( file: string ) => {
            if( seen.has( file ) ) return;
            seen.add( file );
            const source = readFileSync( file, 'utf8' );
            if( file.endsWith( '.tsx' ) ) {
                const classic = ts.transpileModule( source, { fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 } } ).outputText;
                if( classic.includes( 'React.createElement(' ) && ! /^import (React\b|\* as React\b)/m.test( source ) ) missing.push( file );
            }
            for( const [ , path ] of source.matchAll( /^(?:import|export)\b[^;]*?\bfrom\s+['"](\.{1,2}\/[^'"]+\.tsx?)['"]/gms ) ) walk( resolve( dirname( file ), path ) );
        };
        walk( root );
        expect( missing ).toEqual( [] );
        expect( [ ...seen ].some( ( file ) => file.endsWith( 'emoji-glyph.tsx' ) ) ).toBe( true );
    } );
} );

describe( 'reactions on the stage', () => {
    it( 'rise with the sender\'s name and show on the sender\'s tile', async () => {
        // The video grid lays out its tiles in the room it measures, which a test's DOM has none of (desktop-grid.test.tsx).
        const size = vi.spyOn( Element.prototype, 'getBoundingClientRect' ).mockImplementation( function( this: Element ){
            const height = this.classList?.contains( 'wplus-group-call-controls-v2' ) ? 60 : 780;
            return { width: 1000, height, top: 0, left: 0, right: 1000, bottom: height, x: 0, y: 0, toJSON(){} } as DOMRect;
        } );
        onTestFinished( () => size.mockRestore() );
        const now = Date.now();
        const feed = [
            { id: 1, emoji: '👍', from: 'user_34', name: 'Ann', at: now - 500 },
            { id: 2, emoji: '🎉', from: 'me', name: 'Ben', at: now },
        ];
        for ( const layout of [ 'group-video', 'group-audio' ] as const ) {
            const { container, unmount } = draw( layout, { reactions: reactions( { feed } ) } );
            await act( async () => {} );

            const rising = [ ...container.querySelectorAll( '.wplus-call-rising__item' ) ].map( ( item ) => item.textContent );
            expect( rising, layout ).toEqual( [ '👍Ann', '🎉Ben' ] );
            expect( container.querySelector( '.wplus-call-rising' )?.getAttribute( 'aria-hidden' ), layout ).toBe( 'true' );

            expect( container.querySelector( '[data-key="user_34"] .wplus-tile-reaction' )?.textContent, layout ).toBe( '👍' );
            expect( container.querySelector( '[data-key="me"] .wplus-tile-reaction' )?.textContent, layout ).toBe( '🎉' );
            unmount();
        }
    } );

    it.each( [
        [ 'left', 0, 24 ], [ 'center', 38, 62 ], [ 'right', 76, 100 ], [ 'random', 0, 100 ], [ undefined, 0, 100 ],
    ] as const )( 'keeps each %s reaction on its original path and clock when more arrive', async ( placement, min, max ) => {
        vi.useFakeTimers();
        try {
            const at = Date.now() - 250;
            const feed = Array.from( { length: 10 }, ( _, id ) => ( { id, emoji: '👍', from: 'user_34', name: 'Ann', at } ) );
            const screen = ( count: number ) => {
                const call = fakeCall( { participants: people(), action: 'call_in_progress',
                    reactions: reactions( { placement, feed: feed.slice( 0, count ) } ) } as never );
                return <CallView call={ { ...call, wrapper: createRef<HTMLDivElement>() as never } } layout="group-video" />;
            };
            const { container, rerender } = render( screen( 1 ) );
            const item = container.querySelector<HTMLElement>( '.wplus-call-rising__item' )!;
            const path = item.style.cssText;
            expect( item.style.animationDelay ).toBe( '-250ms' );
            await act( async () => { vi.advanceTimersByTime( 700 ); } );
            rerender( screen( 10 ) );
            expect( container.querySelector( '.wplus-call-rising__item' ) ).toBe( item );
            expect( item.style.cssText ).toBe( path );
            const positions = Array.from( container.querySelectorAll<HTMLElement>( '.wplus-call-rising__item' ),
                node => parseFloat( node.style.getPropertyValue( '--wplus-rise-x' ) ) );
            expect( new Set( positions ).size ).toBeGreaterThan( 1 );
            for ( const x of positions ) {
                expect( x ).toBeGreaterThanOrEqual( min );
                expect( x ).toBeLessThanOrEqual( max );
            }
        } finally {
            vi.useRealTimers();
        }
    } );

    it( 'extends the same badge mid-fade and swaps just the glyph for a different reaction', async () => {
        vi.useFakeTimers();
        try {
            const view = ( id: number, emoji: string ) => {
                const feed = [ { id, emoji, from: 'user_34', name: 'Ann', at: Date.now() } ];
                const call = fakeCall( { reactions: reactions( { feed } ) } );
                return <CallContext.Provider value={ call }><TileReaction tileKey="user_34" /></CallContext.Provider>;
            };
            const { container, rerender } = render( view( 1, '👍' ) );
            await act( async () => {} );
            const badge = () => container.querySelector<HTMLElement>( '.wplus-tile-reaction' );
            const first = badge()!;
            const glyph = first.firstElementChild;
            await act( async () => { vi.advanceTimersByTime( 3700 ); } );
            expect( first.hasAttribute( 'data-fading' ) ).toBe( true );
            rerender( view( 2, '👍' ) );
            await act( async () => { vi.advanceTimersByTime( 600 ); } );
            expect( badge() ).toBe( first );
            expect( first.firstElementChild ).toBe( glyph );
            expect( first.hasAttribute( 'data-fading' ) ).toBe( false );
            rerender( view( 3, '🎉' ) );
            expect( badge() ).toBe( first );
            expect( first.firstElementChild ).not.toBe( glyph );
            expect( first.textContent ).toBe( '🎉' );
            await act( async () => { vi.advanceTimersByTime( 4100 ); } );
            expect( badge() ).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    } );

    // Better Messages draws its chat's emoji from its own sheet, in the set the site chose. Its calls drew the device's
    // unless another WordPlus plugin had put the SDK's window.wordplusEmoji on the page.
    it( 'draw in the app\'s own set wherever an emoji shows, whatever the page shares', async () => {
        const shared = vi.fn( async () => true );
        Object.assign( window, { wordplusEmoji: { set: 'apple', has: () => true, ready: shared, split: ( emoji: string ) => [ { emoji, src: 'https://site.example/shared.png' } ] } } );
        configureUi( { Emoji: ( { emoji } ) => <i className="own-emoji">{ emoji }</i> } );
        onTestFinished( () => {
            configureUi( { Emoji: undefined } );
            delete ( window as { wordplusEmoji?: unknown } ).wordplusEmoji;
        } );
        const { container } = draw( 'group-audio', { reactions: reactions( { feed: [ { id: 1, emoji: '🎉', from: 'user_34', name: 'Ann', at: Date.now() } ] } ) } );
        await act( async () => { fireEvent.click( container.querySelector( '.wplus-call-reactions-toggle' )! ); } );

        const own = ( within: string ) => [ ...document.querySelectorAll( within + ' .own-emoji' ) ].map( ( one ) => one.textContent );
        expect( own( '.wplus-call-reactions' ) ).toEqual( [ '👍', '🎉' ] );
        expect( own( '.wplus-call-rising' ) ).toEqual( [ '🎉' ] );
        expect( own( '[data-key="user_34"] .wplus-tile-reaction' ) ).toEqual( [ '🎉' ] );
        expect( shared ).not.toHaveBeenCalled();
        expect( document.querySelector( '.wplus-live-stream-emoji-image' ) ).toBeNull();
    } );

    it( 'leaves out those shown long enough', async () => {
        const { container } = draw( 'group-video', { reactions: reactions( { feed: [ { id: 1, emoji: '👍', from: 'user_34', name: 'Ann', at: Date.now() - 5000 } ] } ) } );
        await act( async () => {} );
        expect( container.querySelector( '.wplus-call-rising' ) ).toBeNull();
        expect( container.querySelector( '.wplus-tile-reaction' ) ).toBeNull();
    } );

    it( 'goes by itself once shown', async () => {
        vi.useFakeTimers();
        try {
            const { container } = draw( 'group-video', { reactions: reactions( { feed: [ { id: 1, emoji: '👍', from: 'user_34', name: 'Ann', at: Date.now() } ] } ) } );
            await act( async () => {} );
            expect( container.querySelector( '.wplus-call-rising__item' ) ).not.toBeNull();
            await act( async () => { vi.advanceTimersByTime( 4100 ); } );
            expect( container.querySelector( '.wplus-call-rising__item' ) ).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    } );

    it( 'draws an emoji as text, never as markup', async () => {
        const { container } = draw( 'group-video', { reactions: reactions( { feed: [ { id: 1, emoji: '<b>x</b>', from: 'user_34', name: '<i>Ann</i>', at: Date.now() } ] } ) } );
        await act( async () => {} );
        expect( container.querySelector( '.wplus-call-rising b, .wplus-call-rising i' ) ).toBeNull();
        expect( container.querySelector( '.wplus-call-rising__name' )?.textContent ).toBe( '<i>Ann</i>' );
    } );
} );
