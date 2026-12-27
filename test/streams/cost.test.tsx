import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {EasyStreamApp, type StreamRecording} from "../../src/components/streams/index.ts";
import {costOf, pricedQuality} from "../../src/components/streams/cost.tsx";
import type {EasyStreamState} from "@wordplus/realtime-client/streams";
import {byTip, fakeClient} from "./fake.tsx";

// What a stream costs as it runs, for a host the site tells it: the chip among the studio's figures and its card, the
// line under the quality before going live, and the summary's figure. Nothing of it for a host who is not told.

beforeEach( () => window.localStorage.clear() );
afterEach( () => {
    cleanup();
    vi.unstubAllGlobals();
} );

const admin = { identity: 'u:1', role: 'host' as const, name: 'Host', chat: 'write' as const, mod: true, cost: true };
const live = { id: 's', state: 'live' as const, started_at: Date.now() - 125_000, ended_at: null };
const usage = { included_left_seconds: 1200 * 60, credits_left: 50_000, borrowed_seconds: 0, allowance_seconds: 300_000, admit: true, unmetered_viewers: 50, credit_price: { per_1000: 0.2, currency: 'USD' }, buy_url: 'https://www.wordplus.cloud/credits', at: 1 };
// 90 watching in Full HD at High, each counting 1.67: 150, a hundred above the fifty.
const paid = { at: 1, viewers: 90, counted: 150, unmetered: 50, rate: 100, stream: { viewers: 90, weight: 1.67, counted: 150, rate: 100, credits: 1840 } };
const free = { at: 1, viewers: 25, counted: 41.67, unmetered: 50, rate: 0, stream: { viewers: 25, weight: 1.67, counted: 41.67, rate: 0, credits: 0 } };
const chip = () => document.querySelector<HTMLButtonElement>( '.wplus-live-stream-cost > button' );
const card = () => screen.getByRole( 'dialog', { name: 'What this stream costs now' } );
const lines = () => Object.fromEntries( [ ...card().querySelectorAll( '.wplus-live-stream-cost__line' ) ].map( ( l ) => [ l.querySelector( 'dt' )!.textContent, l.querySelector( 'dd' )!.textContent ] ) );
// The table's rows: what, a minute, so far.
const rows = () => [ ...card().querySelectorAll( 'tbody tr, tfoot tr' ) ].map( ( r ) => [ ...r.children ].map( ( c ) => c.textContent ) );
const recording = ( state : 'on' | 'off' ) : StreamRecording => ( { state, can: true, start: async () => {}, stop: async () => {} } );
const flush = () => act( async () => {} );

describe( 'what a stream costs', () => {
    it( 'is said a minute, in credits and in money, and its card says why and how long the credits last', async () => {
        const { asClient, update } = fakeClient( { you: admin, stream: live, viewers: 90, usage, cost: paid, sendQuality: '1080p', sendDetail: 'high', devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( chip()!.textContent ).toBe( '100 credits a minute≈ $0.02' );
        expect( chip()!.getAttribute( 'aria-expanded' ) ).toBe( 'false' );
        fireEvent.click( byTip( 'What this stream costs' ) );
        expect( chip()!.getAttribute( 'aria-expanded' ) ).toBe( 'true' );

        const text = card().textContent!;
        expect( text ).toContain( '≈ $0.02 a minute, ≈ $1.20 an hour' );
        expect( text ).toContain( '50 of 50 unmetered' );
        expect( text ).toContain( '100 take credits' );
        expect( text ).toContain( '90 viewers count as 150, because in 1080p with High detail each one counts as 1.67.' );
        // A page that cannot record says nothing of a recording.
        expect( rows() ).toEqual( [ [ 'Viewers', '100', '1,840' ], [ 'Total', '100≈ $0.02', '1,840≈ $0.37' ] ] );
        expect( lines() ).toEqual( { 'Credits left': '51,200', 'At this pace they last': '8 h 32 min' } );
        expect( text ).toContain( 'Your plan still has 1,200 credits this month, and they go first.' );
        expect( within( card() ).getByText( 'Buy credits' ).getAttribute( 'href' ) ).toBe( usage.buy_url );
        const bar = card().querySelectorAll<HTMLElement>( '.wplus-live-stream-cost__bar span' );
        expect( parseFloat( bar[ 0 ].style.width ) ).toBeCloseTo( 33.33, 1 );
        expect( parseFloat( bar[ 1 ].style.width ) ).toBeCloseTo( 66.67, 1 );

        // It follows the stream while it is open.
        act( () => { update( { cost: { ...paid, rate: 200, counted: 250, stream: { ...paid.stream, rate: 200, counted: 250, credits: 1857 } } } ); } );
        expect( chip()!.textContent ).toContain( '200 credits a minute' );
        expect( lines()[ 'At this pace they last' ] ).toBe( '4 h 16 min' );

        // Escape closes it, back on its button, and a press elsewhere does too.
        fireEvent.keyDown( card(), { key: 'Escape' } );
        expect( screen.queryByRole( 'dialog', { name: 'What this stream costs now' } ) ).toBeNull();
        expect( document.activeElement ).toBe( chip() );
        fireEvent.click( chip()! );
        fireEvent.pointerDown( document.body );
        expect( screen.queryByRole( 'dialog', { name: 'What this stream costs now' } ) ).toBeNull();
    } );

    it( 'names the quality a viewer is counted in, the one that goes out', async () => {
        const at = ( sendQuality : EasyStreamState['sendQuality'], sendDetail : EasyStreamState['sendDetail'], weight : number, here = true ) => pricedQuality( { sendQuality, sendDetail }, weight, here );
        // the size and the detail chosen, as the cloud weighs each, exactly or to two decimals
        expect( [ at( '720p', 'standard', 0.5 ), at( '1080p', 'standard', 1 ), at( '1440p', 'standard', 5 / 3 ), at( '2160p', 'standard', 3.33 ) ] )
            .toEqual( [ '720p with Standard detail', '1080p with Standard detail', '1440p with Standard detail', '2160p with Standard detail' ] );
        expect( [ at( '720p', 'high', 1 ), at( '1080p', 'high', 1.67 ), at( '1440p', 'high', 2.5 ), at( '2160p', 'high', 5 ) ] )
            .toEqual( [ '720p with High detail', '1080p with High detail', '1440p with High detail', '2160p with High detail' ] );
        // a smaller picture goes out than was chosen, and is counted as what it is
        expect( at( '1440p', 'high', 1.67 ) ).toBe( '1080p with High detail' );
        // an encoder over its bitrate counts at that, and another device sends in a detail this one doesn't know
        expect( at( '1080p', 'standard', 5 / 3 ) ).toBe( 'a quality of up to 7.5 Mbps' );
        expect( at( '1080p', 'high', 5 / 3, false ) ).toBe( 'a quality of up to 7.5 Mbps' );
        expect( at( '1080p', 'high', 6 ) ).toBe( 'a quality of up to 20.4 Mbps' );

        // One viewer isn't counted twice in a sentence, 1.7 and 1.67, and a quality that counts one says so too.
        const one = { ...free, viewers: 1, counted: 5 / 3, stream: { ...free.stream, viewers: 1, weight: 5 / 3, counted: 5 / 3 } };
        const { asClient, update } = fakeClient( { you: admin, stream: live, viewers: 1, usage, cost: one, sendQuality: '1440p', sendDetail: 'standard', devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        fireEvent.click( chip()! );
        const why = () => card().querySelector( '.wplus-live-stream-cost__why' )!.textContent;
        expect( why() ).toBe( 'In 1440p with Standard detail, each viewer counts as 1.67.' );
        act( () => { update( { sendQuality: '1080p', cost: { ...one, viewers: 12, counted: 12, stream: { ...one.stream, viewers: 12, weight: 1, counted: 12 } } } ); } );
        expect( why() ).toBe( 'In 1080p with Standard detail, each viewer counts as 1.' );
        // the host's camera and sound off at this device, and never on: sent by another
        act( () => { update( { devices: { camera: false, microphone: false }, sentHere: false } ); } );
        expect( why() ).toBe( 'In a quality of up to 5 Mbps, each viewer counts as 1.' );
    } );

    it( 'says that nothing is taken while everyone is within the unmetered viewers', async () => {
        const { asClient } = fakeClient( { you: admin, stream: live, viewers: 25, usage, cost: free, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( chip()!.textContent ).toBe( 'No cost now' );
        expect( chip()!.className ).toContain( 'wplus-live-stream-chip--good' );
        fireEvent.click( chip()! );
        expect( card().textContent ).toContain( 'Nothing right now' );
        expect( card().textContent ).toContain( 'Everyone watching is within your unmetered viewers.' );
        expect( card().textContent ).toContain( '42 of 50 unmetered' );
        expect( card().textContent ).not.toContain( 'take credits' );
        expect( rows() ).toEqual( [ [ 'Viewers', '0', '0' ], [ 'Total', '0', '0' ] ] );
        expect( lines() ).toEqual( { 'Credits left': '51,200' } );
    } );

    it( 'warns as the credits run out, and says what is borrowed once they have', async () => {
        const { asClient, update } = fakeClient( { you: admin, stream: live, viewers: 90, usage: { ...usage, included_left_seconds: 0, credits_left: 1200 }, cost: paid, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();

        expect( chip()!.className ).toContain( 'wplus-live-stream-chip--warn' );
        fireEvent.click( chip()! );
        expect( lines()[ 'At this pace they last' ] ).toBe( '12 min' );
        expect( card().textContent ).toContain( 'The price is what credits cost to buy.' );

        act( () => { update( { usage: { ...usage, included_left_seconds: 0, credits_left: 0, borrowed_seconds: 60_000 } } ); } );
        expect( lines()[ 'Borrowed from next month' ] ).toBe( '1,000 of 5,000' );
        expect( lines()[ 'At this pace they last' ] ).toBe( '40 min' );
        expect( lines() ).not.toHaveProperty( 'Credits left' );
    } );

    it( 'names everything that takes credits, a row each with what it takes a minute and has taken, and all of it together', async () => {
        const with_ = ( beside : NonNullable<NonNullable<EasyStreamState['cost']>['stream']>['beside'], rate = 0 ) => ( { ...paid, beside_rate: rate, stream: { ...paid.stream, beside } } );
        const { asClient, update } = fakeClient( { you: admin, stream: live, viewers: 90, usage, cost: with_( [] ), devices: { camera: true, microphone: true } } );
        const { rerender } = render( <EasyStreamApp client={ asClient } recording={ recording( 'off' ) } /> );
        await flush();
        fireEvent.click( chip()! );
        // What could take some, though it takes none now.
        expect( rows() ).toEqual( [ [ 'Viewers', '100', '1,840' ], [ 'Recording', 'Off', '0' ], [ 'Total', '100≈ $0.02', '1,840≈ $0.37' ] ] );
        expect( [ ...card().querySelectorAll( 'thead th' ) ].map( ( h ) => h.textContent ) ).toEqual( [ 'What takes credits', 'A minute', 'So far' ] );

        // Started: the cloud counts it a few seconds later.
        rerender( <EasyStreamApp client={ asClient } recording={ recording( 'on' ) } /> );
        expect( rows()[ 1 ] ).toEqual( [ 'Recording', '…', '0' ] );
        act( () => { update( { cost: with_( [ { kind: 'recording', rate: 10, credits: 125 }, { kind: 'rtmp', rate: 15, credits: 187.5 } ], 25 ) } ); } );
        expect( rows() ).toEqual( [ [ 'Viewers', '100', '1,840' ], [ 'Recording', '10', '125' ], [ 'Streaming over RTMP', '15', '188' ], [ 'Total', '125≈ $0.03', '2,153≈ $0.43' ] ] );
        expect( chip()!.textContent ).toBe( '125 credits a minute≈ $0.03' );
        expect( lines()[ 'At this pace they last' ] ).toBe( '6 h 49 min' );
        expect( lines() ).not.toHaveProperty( 'All live streams of the site' );

        // Stopped, what it took stays. One this studio does not know counts all the same.
        rerender( <EasyStreamApp client={ asClient } recording={ recording( 'off' ) } /> );
        act( () => { update( { cost: with_( [ { kind: 'recording', rate: 0, credits: 130 }, { kind: 'later', rate: 2, credits: 4 } ], 2 ) } ); } );
        expect( rows() ).toEqual( [ [ 'Viewers', '100', '1,840' ], [ 'Recording', 'Off', '130' ], [ 'Other', '2', '4' ], [ 'Total', '102≈ $0.02', '1,974≈ $0.39' ] ] );

        // The summary counts all of it.
        act( () => { update( { stream: { ...live, state: 'ended', ended_at: Date.now() } } ); } );
        expect( screen.getByText( /^Credits taken/ ).closest( '.wplus-live-stream-summary__figure' )!.querySelector( 'dd' )!.textContent ).toBe( '1,974' );
    } );

    it( 'says a recording alone while everyone is within the unmetered viewers', async () => {
        const { asClient } = fakeClient( { you: admin, stream: live, viewers: 25, usage, cost: { ...free, beside_rate: 1, stream: { ...free.stream, beside: [ { kind: 'recording', rate: 1, credits: 12.5 } ] } }, devices: { camera: true, microphone: true } } );
        render( <EasyStreamApp client={ asClient } recording={ recording( 'on' ) } /> );
        await flush();
        expect( chip()!.textContent ).toBe( '1 credit a minute< $0.01' );
        expect( chip()!.className ).not.toContain( 'wplus-live-stream-chip--good' );
        fireEvent.click( chip()! );
        expect( card().textContent ).not.toContain( 'Nothing right now' );
        expect( rows() ).toEqual( [ [ 'Viewers', '0', '0' ], [ 'Recording', '1', '13' ], [ 'Total', '1< $0.01', '13< $0.01' ] ] );
    } );

    it( 'counts the other live streams of the site, their recordings too', () => {
        const both = costOf( { cost: { ...paid, viewers: 130, rate: 140, beside_rate: 3, stream: { ...paid.stream, beside: [ { kind: 'recording', rate: 1, credits: 2 } ] } }, usage }, true )!;
        expect( both ).toMatchObject( { rate: 101, taken: 1842, site: 143 } );
        expect( Math.floor( both.minutes! ) ).toBe( Math.floor( 51_200 / 143 ) );
        // Another stream nobody watches, being recorded.
        expect( costOf( { cost: { ...paid, beside_rate: 1, stream: { ...paid.stream, beside: [] } }, usage }, false ) ).toMatchObject( { rate: 100, site: 101 } );
    } );

    it( 'says a recording at the price it knows where the cloud names nothing beside the viewers, and not what it took', () => {
        const older = costOf( { cost: { ...paid, viewers: 130, rate: 140 }, usage }, true )!;
        expect( older ).toMatchObject( { rate: 110, taken: 1840, whole: false, site: 150 } );
        expect( older.rows ).toEqual( [ { kind: 'viewers', rate: 100, taken: 1840 }, { kind: 'recording', rate: 10, taken: null } ] );
        // Without the price of credits (a cloud before it), credits alone.
        expect( costOf( { cost: paid, usage: { ...usage, credit_price: null } }, null ) ).toMatchObject( { price: null, rate: 100, rows: [ { kind: 'viewers', rate: 100, taken: 1840 } ], site: null } );
        expect( costOf( { cost: null, usage }, false ) ).toBeNull();
    } );

    it( 'is said under the quality before going live, and in the summary after', async () => {
        const { asClient, update } = fakeClient( { you: admin, usage, devices: { camera: true, microphone: true }, sendQuality: '1440p', sendDetail: 'high', allowed: { quality: '2160p', detail: 'high' } } );
        window.localStorage.setItem( 'wplus-live-stream-send-quality', '"1440p"' );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        act( () => { update( { sendQuality: '1440p', sendDetail: 'high' } ); } );
        expect( document.body.textContent ).toContain( 'Up to 20 viewers at once take no credits. Each one above them takes 2.5 credits a minute, ≈ $0.03 an hour.' );
        act( () => { update( { sendQuality: '1080p', sendDetail: 'standard' } ); } );
        expect( document.body.textContent ).toContain( 'Up to 50 viewers at once take no credits. Each one above them takes 1 credit a minute, ≈ $0.01 an hour.' );

        // A larger one chosen for a screen shared later: what goes out now, and what it is from then on.
        act( () => { update( { chosenQuality: '1440p', gives: '1080p' } ); } );
        expect( document.body.textContent ).toContain( 'Each one above them takes 1 credit a minute, ≈ $0.01 an hour. With a screen shared in 1440p, up to 30 viewers at once take no credits. Each one above them takes 1.67 credits a minute, ≈ $0.02 an hour.' );

        // Each size above the camera's has its own price, while the one that goes out now stays the same.
        act( () => { update( { chosenQuality: '1440p', sendDetail: 'high' } ); } );
        const now = 'Up to 30 viewers at once take no credits. Each one above them takes 1.67 credits a minute, ≈ $0.02 an hour.';
        expect( document.body.textContent ).toContain( now + ' With a screen shared in 1440p, up to 20 viewers at once take no credits. Each one above them takes 2.5 credits a minute, ≈ $0.03 an hour.' );
        act( () => { update( { chosenQuality: '2160p' } ); } );
        expect( document.body.textContent ).toContain( now + ' With a screen shared in 2160p, up to 10 viewers at once take no credits. Each one above them takes 5 credits a minute, ≈ $0.06 an hour.' );
        // Without the price of credits, credits alone, and nothing more once the larger one goes out.
        act( () => { update( { usage: { ...usage, credit_price: null } } ); } );
        expect( document.body.textContent ).toContain( 'With a screen shared in 2160p, up to 10 viewers at once take no credits. Each one above them takes 5 credits a minute.' );
        act( () => { update( { usage, gives: '2160p', sendQuality: '2160p' } ); } );
        expect( document.body.textContent ).toContain( 'Up to 10 viewers at once take no credits. Each one above them takes 5 credits a minute, ≈ $0.06 an hour.' );
        expect( document.body.textContent ).not.toContain( 'With a screen shared in' );

        act( () => { update( { stream: live, cost: paid } ); } );
        act( () => { update( { stream: { ...live, state: 'ended', ended_at: Date.now() } } ); } );
        expect( screen.getByText( 'Credits taken · ≈ $0.37' ).textContent, 'the price on one line' ).toBe( 'Credits taken · ≈\u00a0$0.37' );
        const figure = screen.getByText( 'Credits taken · ≈ $0.37' ).closest( '.wplus-live-stream-summary__figure' )!;
        expect( figure.querySelector( 'dd' )!.textContent ).toBe( '1,840' );
    } );

    it( 'is not for a host the site does not tell: no price, no credits to buy', async () => {
        const member = { ...admin, cost: false };
        const { asClient, update } = fakeClient( { you: member, usage, devices: { camera: true, microphone: true }, allowed: { quality: '2160p', detail: 'high' } } );
        render( <EasyStreamApp client={ asClient } /> );
        await flush();
        act( () => { update( { sendQuality: '1440p', sendDetail: 'high' } ); } );
        expect( document.body.textContent ).not.toMatch( /credit|unmetered/i );

        act( () => { update( { stream: live, viewers: 90, usage: { ...usage, admit: false } } ); } );
        expect( chip() ).toBeNull();
        const warning = document.querySelector<HTMLElement>( '.wplus-live-stream-studio__status .wplus-live-stream-chip--warn' )!;
        expect( warning.getAttribute( 'data-wplus-live-stream-tip' ) ).toBe( 'The credits of this site are used up. Those watching stay, and new viewers may have to wait.' );
        expect( warning.querySelector( 'a' ) ).toBeNull();
    } );
} );
