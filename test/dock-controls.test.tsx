// The dock's controls as asked for on 2026-10-30: the chat and the device settings at the start of every
// call's dock ("configure button should be on left side after chat, like it was before"), and no tooltip over a
// control whose popup is open ("more tooltip should not be shown when the popup is already opened").
import React, { createRef } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi, setUiUsers } from '../src/index.ts';
import { LAYOUT_KEY, type CallParticipant } from '../src/calls.ts';
import { fakeCall, fakeTrack, participant } from '../src/testing.ts';
import CallView from '../src/components/calls/call-screen.tsx';
import { ownTooltips } from '../src/inc/floater.ts';
import { setOwnTooltips } from '../src/inc/shared-parts.ts';

// The dock as a computer with a microphone, a camera and screen sharing draws it.
vi.mock( '../src/inc/calls/permissions.ts', async ( original ) => ( {
    ...await original<typeof import( '../src/inc/calls/permissions.ts' )>(),
    screenShareSupport: true,
    useConfigAvailable: () => true,
} ) );

beforeEach( () => {
    Object.defineProperty( navigator, 'mediaDevices', {
        configurable: true,
        value: { enumerateDevices: async () => [], getUserMedia: vi.fn( async () => { throw new Error( 'no device' ); } ) },
    } );
    configureUi( { translate: ( text ) => text, currentUserId: () => 42 } );
    setUiUsers( [ [ 34, { name: 'Ann' } ], [ 42, { name: 'Ben' } ], [ 43, { name: 'Cara' } ] ] );
    setOwnTooltips( ownTooltips() );
} );

afterEach( () => {
    cleanup();
    window.localStorage.clear();
    document.querySelectorAll( '.realtime-tooltip' ).forEach( ( tip ) => tip.remove() );
    setOwnTooltips( undefined );
} );

const draw = ( call: ReturnType<typeof fakeCall>, layout: 'private' | 'group-video' | 'group-audio' ) =>
    render( <CallView call={ { ...call, wrapper: createRef<HTMLDivElement>() as never } } layout={ layout } /> );

const people = () => new Map<string, CallParticipant>( [
    [ 'me', participant( 'me' ) ],
    [ 'user_34', participant( 'user_34', { video: fakeTrack(), audio: fakeTrack() } ) ],
    [ 'user_43', participant( 'user_43', { audio: fakeTrack() } ) ],
] );

const tip = () => [ ...document.querySelectorAll( '.realtime-tooltip' ) ].map( ( t ) => t.textContent ).join( '|' );

describe( 'the dock', () => {
    it( 'starts with the chat and the device settings, in a group video call, a group audio call and a call between two', async () => {
        for ( const layout of [ 'group-video', 'group-audio', 'private' ] as const ) {
            const call = fakeCall( { participants: people(), chatShown: true, chatToggle: () => {}, action: 'call_in_progress' } );
            const { container, unmount } = draw( call, layout );
            await act( async () => {} );
            const dock = container.querySelector( '.wplus-group-call-controls-buttons, .wplus-call-buttons' )!;
            const row = [ ...dock.children ].map( ( el ) => el.className.split( ' ' )[ 0 ] );

            expect( row.slice( 0, 2 ), layout ).toEqual( [ 'wplus-toggle-chat', 'wplus-configure-call' ] );
            expect( row.indexOf( 'wplus-configure-call' ), layout ).toBeLessThan( row.findIndex( ( c ) => /^wplus-(enable|disable)-mic$/.test( c ) ) );
            unmount();
        }
    } );

    it( 'shows no tooltip over a control whose popup is open, however the pointer comes back to it, and none as it closes', async () => {
        // The user's own tile hidden, so the call offers Participants (people-panel.tsx).
        window.localStorage.setItem( LAYOUT_KEY, JSON.stringify( { mode: 'auto', hideNoVideo: false, hideSelf: true } ) );
        const call = fakeCall( { participants: people(), adminMode: true, action: 'call_in_progress' } );
        const { container } = draw( call, 'group-video' );
        await act( async () => {} );

        for ( const cls of [ 'wplus-call-more', 'wplus-host-controls', 'wplus-call-people-toggle', 'wplus-configure-call' ] ) {
            const button = () => container.querySelector<HTMLElement>( '.' + cls )!;
            fireEvent.mouseEnter( button() );
            expect( tip(), cls ).not.toBe( '' );

            await act( async () => { fireEvent.click( button() ); } );
            expect( button().getAttribute( 'aria-expanded' ), cls ).toBe( 'true' );
            expect( tip(), cls ).toBe( '' );

            // Out into what it opened and back onto the button, or into a sheet drawn inside it, which enters it again.
            fireEvent.mouseLeave( button() );
            fireEvent.mouseEnter( button() );
            fireEvent.focus( button() );
            expect( tip(), cls ).toBe( '' );

            // Closed under the pointer: nothing comes back until the pointer enters it again.
            await act( async () => { fireEvent.click( button() ); } );
            expect( button().getAttribute( 'aria-expanded' ), cls ).toBe( 'false' );
            expect( tip(), cls ).toBe( '' );
            fireEvent.mouseLeave( button() );
            fireEvent.mouseEnter( button() );
            expect( tip(), cls ).not.toBe( '' );
            fireEvent.mouseLeave( button() );
        }
    } );
} );

// An app's settings that refuse the camera or screen sharing (the context's cameraAllowed and screenShareAllowed, Live
// Support's Video off and Screen sharing off): no control for either in any dock, nor its key, a press of the context's
// own turns nothing on, and a camera or a screen already on is turned off. Better Messages, which says neither, keeps
// both (allowed-media.ts).
describe( 'what the app refuses', () => {
    const controls = ( container: HTMLElement ) => ( {
        camera: !! container.querySelector( '.wplus-enable-video, .wplus-disable-video' ),
        screen: !! container.querySelector( '.wplus-switch-share-screen' ),
    } );

    it( 'draws the camera and sharing in every dock unless refused, and neither where refused', async () => {
        for ( const layout of [ 'group-video', 'private' ] as const ) {
            const shown = draw( fakeCall( { participants: people(), action: 'call_in_progress' } ), layout );
            await act( async () => {} );
            expect( controls( shown.container ), layout ).toEqual( { camera: true, screen: true } );
            shown.unmount();

            const refused = draw( fakeCall( { participants: people(), action: 'call_in_progress', cameraAllowed: false, screenShareAllowed: false } ), layout );
            await act( async () => {} );
            expect( controls( refused.container ), layout ).toEqual( { camera: false, screen: false } );
            refused.unmount();
        }
        const audio = draw( fakeCall( { participants: people(), action: 'call_in_progress', screenShareAllowed: false } ), 'group-audio' );
        await act( async () => {} );
        expect( controls( audio.container ).screen ).toBe( false );
    } );

    it( 'turns nothing refused on by its key or the context, as it does where allowed', async () => {
        // Alt V and Alt S, the camera's and the screen's keys (inc/calls/keys.ts).
        const keys = async () => act( async () => {
            fireEvent.keyDown( document.body, { key: 'v', code: 'KeyV', altKey: true } );
            fireEvent.keyDown( document.body, { key: 's', code: 'KeyS', altKey: true } );
        } );
        const turnedOn = ( call: ReturnType<typeof fakeCall> ) => call.calls.filter( ( c ) => c === 'enableCamera' || c === 'enableShareScreen' );

        const allowed = fakeCall( { participants: people(), action: 'call_in_progress' } );
        const shown = draw( allowed, 'private' );
        await act( async () => {} );
        await keys();
        expect( turnedOn( allowed ) ).toEqual( [ 'enableCamera', 'enableShareScreen' ] );
        shown.unmount();

        const refused = fakeCall( { participants: people(), action: 'call_in_progress', cameraAllowed: false, screenShareAllowed: false } );
        draw( refused, 'private' );
        await act( async () => {} );
        await keys();
        expect( turnedOn( refused ) ).toEqual( [] );
    } );

    it( 'turns off a camera and a screen that were on', async () => {
        for ( const layout of [ 'private', 'group-video' ] as const ) {
            const call = fakeCall( {
                participants: people(), action: 'call_in_progress', cameraAllowed: false, screenShareAllowed: false,
                myCameraTrack: fakeTrack(), myCameraTrackRef: { current: fakeTrack() }, myScreenVideoTrack: fakeTrack(), myScreenVideoTrackRef: { current: fakeTrack() },
            } );
            const { unmount } = draw( call, layout );
            await act( async () => {} );
            expect( call.calls, layout ).toContain( 'disableCamera' );
            expect( call.calls, layout ).toContain( 'disableShareScreen' );
            unmount();
        }
    } );
} );

// A raised hand for everyone (the context's handsForAll): someone who can send may raise one too, to say they would
// like to speak next, in a participatory call as in broadcast. Without it, only someone who can't send has the hand, as
// before; a moderator never does, and a call that takes no raised hands offers none (moderation.ts, offersHand()).
describe( 'raised hands for everyone', () => {
    const hand = ( container: HTMLElement ) => container.querySelector<HTMLElement>( '.wplus-raise-hand, .wplus-lower-hand' );

    it( 'offers someone who can send a hand in a group video and audio call only with handsForAll', async () => {
        for ( const layout of [ 'group-video', 'group-audio' ] as const ) {
            const before = draw( fakeCall( { participants: people(), action: 'call_in_progress' } ), layout );
            await act( async () => {} );
            expect( hand( before.container ), layout ).toBeNull();
            before.unmount();

            const call = fakeCall( { participants: people(), action: 'call_in_progress', handsForAll: true } );
            const { container, unmount } = draw( call, layout );
            await act( async () => {} );
            expect( hand( container )?.className, layout ).toBe( 'wplus-raise-hand' );
            await act( async () => { fireEvent.click( hand( container )! ); } );
            expect( call.calls, layout ).toContain( 'raiseHand' );
            unmount();

            const raised = draw( fakeCall( { participants: people(), action: 'call_in_progress', handsForAll: true, myHandRaised: true } ), layout );
            await act( async () => {} );
            expect( hand( raised.container )?.className, layout ).toContain( 'wplus-lower-hand' );
            raised.unmount();
        }
    } );

    it( 'keeps it after the microphone and the camera, before Participants', async () => {
        window.localStorage.setItem( LAYOUT_KEY, JSON.stringify( { mode: 'auto', hideNoVideo: false, hideSelf: true } ) );
        const { container } = draw( fakeCall( { participants: people(), action: 'call_in_progress', handsForAll: true } ), 'group-video' );
        await act( async () => {} );
        const row = [ ...container.querySelector( '.wplus-group-call-controls-buttons' )!.children ].map( ( el ) => el.className.split( ' ' )[ 0 ] );
        const at = row.indexOf( 'wplus-raise-hand' );
        expect( at ).toBeGreaterThan( row.findIndex( ( c ) => /^wplus-(enable|disable)-mic$/.test( c ) ) );
        expect( at ).toBeGreaterThan( row.findIndex( ( c ) => /^wplus-(enable|disable)-video$/.test( c ) ) );
        const toggle = row.indexOf( 'wplus-call-people-toggle' );
        if ( toggle !== -1 ) expect( at ).toBeLessThan( toggle );
    } );

    it( 'offers a moderator one only with handsForAll, and none where the call takes no raised hands', async () => {
        for ( const layout of [ 'group-video', 'group-audio' ] as const ) {
            const before = draw( fakeCall( { participants: people(), action: 'call_in_progress', adminMode: true } ), layout );
            await act( async () => {} );
            expect( hand( before.container ), layout ).toBeNull();
            before.unmount();

            const call = fakeCall( { participants: people(), action: 'call_in_progress', handsForAll: true, adminMode: true } );
            const host = draw( call, layout );
            await act( async () => {} );
            expect( hand( host.container )?.className, layout ).toBe( 'wplus-raise-hand' );
            await act( async () => { fireEvent.click( hand( host.container )! ); } );
            expect( call.calls, layout ).toContain( 'raiseHand' );
            host.unmount();

            const without = draw( fakeCall( { participants: people(), action: 'call_in_progress', handsForAll: true, moderation: [ 'remove_participant' ] } ), layout );
            await act( async () => {} );
            expect( hand( without.container ), layout ).toBeNull();
            without.unmount();
        }
    } );

    it( 'still offers someone who can\'t send a hand without it, in broadcast and where the call takes hands', async () => {
        for ( const layout of [ 'group-video', 'group-audio' ] as const ) {
            const broadcast = draw( fakeCall( { participants: people(), action: 'call_in_progress', canPublish: false, callMode: 'broadcast' } ), layout );
            await act( async () => {} );
            expect( hand( broadcast.container ), layout ).not.toBeNull();
            broadcast.unmount();

            const listener = draw( fakeCall( { participants: people(), action: 'call_in_progress', canPublish: false } ), layout );
            await act( async () => {} );
            expect( hand( listener.container ), layout ).not.toBeNull();
            listener.unmount();
        }
    } );
} );
