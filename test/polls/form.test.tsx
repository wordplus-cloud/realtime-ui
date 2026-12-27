import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi } from '../../src/index.ts';
import { PollForm } from '../../src/polls.ts';

const NOW = 1_800_000_000;
const clock = () => NOW;

beforeEach( () => configureUi( { translate: ( t: string ) => t, translatePlural: ( one: string, many: string, n: number ) => ( n === 1 ? one : many ) } ) );
afterEach( cleanup );

const fields = ( c: HTMLElement ) => [ ...c.querySelectorAll<HTMLInputElement>( '.wplus-poll-form__options input[type="text"]' ) ];
const type = ( el: HTMLInputElement | HTMLTextAreaElement, value: string ) => fireEvent.change( el, { target: { value } } );
const question = ( c: HTMLElement ) => c.querySelector<HTMLTextAreaElement>( '.wplus-poll-form__question' )!;
const create = ( c: HTMLElement ) => [ ...c.querySelectorAll<HTMLElement>( '.wplus-poll__action' ) ].find( ( b ) => b.textContent === 'Create poll' )!;
const switchOf = ( c: HTMLElement, label: string ) => [ ...c.querySelectorAll<HTMLLabelElement>( '.wplus-poll-form__switch' ) ].find( ( l ) => l.textContent === label )!.querySelector( 'input' )!;

describe( 'PollForm', () => {
    it( 'is ready once it has a question and two options, and sends the definition as the server reads it', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        expect( create( container ).getAttribute( 'data-disabled' ) ).toBe( '1' );

        type( question( container ), '  Coming on Saturday? ' );
        type( fields( container )[ 0 ], 'Yes' );
        expect( create( container ).getAttribute( 'data-disabled' ) ).toBe( '1' );
        type( fields( container )[ 1 ], 'No' );
        expect( create( container ).getAttribute( 'data-disabled' ) ).toBeNull();

        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit ).toHaveBeenCalledWith( {
            question: 'Coming on Saturday?', options: [ { id: 1, text: 'Yes' }, { id: 2, text: 'No' } ],
            multiple: false, anonymous: true, quiz: null, closesAt: null, addOptions: false, hideResults: false,
        } );
    } );

    it( 'lets members add options and hides the results when switched on, and never adding to a quiz', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), 'Where?' );
        type( fields( container )[ 0 ], 'Office' );
        type( fields( container )[ 1 ], 'Cafe' );
        fireEvent.click( switchOf( container, 'Let members add options' ) );
        fireEvent.click( switchOf( container, 'Hide results until the poll ends' ) );
        expect( [ ...container.querySelectorAll( '.wplus-poll-form__note' ) ].map( ( n ) => n.textContent ) ).toContain( 'Anyone who can vote adds an option while the poll is open, up to 255 in all.' );

        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).toMatchObject( { addOptions: true, hideResults: true } );

        fireEvent.click( switchOf( container, 'Quiz mode' ) );
        expect( switchOf( container, 'Let members add options' ).disabled ).toBe( true );
    } );
    it( 'opens the next option as the last one is filled, past twelve, and leaves empty ones out', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), 'Lunch?' );
        for ( let i = 0; i < 12; i++ ) type( fields( container )[ i ], 'Place ' + ( i + 1 ) );
        expect( fields( container ).length ).toBe( 13 );

        type( fields( container )[ 4 ], '' );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ].options.map( ( o: { text: string } ) => o.text ) ).toEqual(
            [ 'Place 1', 'Place 2', 'Place 3', 'Place 4', 'Place 6', 'Place 7', 'Place 8', 'Place 9', 'Place 10', 'Place 11', 'Place 12' ],
        );
    } );

    it( 'limits how many options one person chooses, from two to one fewer than the options', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        const limit = () => container.querySelector<HTMLSelectElement>( '.wplus-poll-form__picks select' );
        type( question( container ), 'Your two favourites?' );
        [ 'Ann', 'Ben', 'Cy', 'Di' ].forEach( ( name, i ) => type( fields( container )[ i ], name ) );
        expect( limit() ).toBeNull();

        fireEvent.click( switchOf( container, 'Multiple answers' ) );
        expect( [ ...limit()!.options ].map( ( o ) => o.textContent ) ).toEqual( [ 'Any number', 'Up to 2 options', 'Up to 3 options' ] );
        fireEvent.change( limit()!, { target: { value: '2' } } );

        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).toMatchObject( { multiple: true, maxPicks: 2 } );

        // Members adding options may take it as high as the options there are now.
        fireEvent.click( switchOf( container, 'Let members add options' ) );
        expect( limit()!.options.length ).toBe( 4 );

        // A single-choice poll sends no limit.
        fireEvent.click( switchOf( container, 'Multiple answers' ) );
        expect( limit() ).toBeNull();
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 1 ][ 0 ] ).not.toHaveProperty( 'maxPicks' );
    } );

    it( 'drops a limit the options shrank under, and opens with a poll’s limit', async () => {
        const onSubmit = vi.fn();
        const value = { question: 'Q', options: [ 'A', 'B', 'C', 'D' ].map( ( text, i ) => ( { id: i + 1, text } ) ), multiple: true, anonymous: true, quiz: null, closesAt: null, addOptions: false, hideResults: false, maxPicks: 3 };
        const { container } = render( <PollForm now={ clock } value={ value } onSubmit={ onSubmit } /> );
        expect( container.querySelector<HTMLSelectElement>( '.wplus-poll-form__picks select' )!.value ).toBe( '3' );

        fireEvent.click( container.querySelectorAll<HTMLElement>( '.wplus-poll-form__remove' )[ 3 ] );
        expect( container.querySelector<HTMLSelectElement>( '.wplus-poll-form__picks select' )!.value ).toBe( '0' );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).not.toHaveProperty( 'maxPicks' );
    } );

    it( 'fills an option and the ones after it from a pasted list, one per line', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), 'Who wins?' );
        type( fields( container )[ 0 ], 'Ann' );

        fireEvent.paste( fields( container )[ 1 ], { clipboardData: { getData: () => 'Ben\r\n  Cy \n\nDi\n' } } );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'Ann', 'Ben', 'Cy', 'Di', '' ] );

        // Into the middle: the rest go after it, the options after them keep their order.
        fireEvent.paste( fields( container )[ 1 ], { clipboardData: { getData: () => 'Eve\nFay' } } );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'Ann', 'BenEve', 'Fay', 'Cy', 'Di', '' ] );

        // One line pastes as the field pastes it.
        const one = fireEvent.paste( fields( container )[ 5 ], { clipboardData: { getData: () => 'Gus' } } );
        expect( one ).toBe( true );
    } );

    it( 'marks a duplicate option under its own field and sends nothing', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), 'Q' );
        type( fields( container )[ 0 ], 'Yes' );
        type( fields( container )[ 1 ], '' );
        type( fields( container )[ 1 ], 'No' );
        type( fields( container )[ 2 ], 'yes' );

        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit ).not.toHaveBeenCalled();
        const third = container.querySelectorAll( '.wplus-poll-form__option' )[ 2 ];
        expect( third.querySelector( '.wplus-poll-form__error' )?.textContent ).toBe( 'This option is there already.' );
        expect( third.querySelector( 'input' )?.getAttribute( 'aria-invalid' ) ).toBe( 'true' );
    } );

    it( 'makes a quiz: its right answer by the place among the filled options, and one answer only', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), '2 + 2?' );
        type( fields( container )[ 0 ], '3' );
        // Filling the last field opens a third, and emptying it again leaves a gap between the two options.
        type( fields( container )[ 1 ], 'x' );
        type( fields( container )[ 1 ], '' );
        type( fields( container )[ 2 ], '4' );
        fireEvent.click( switchOf( container, 'Multiple answers' ) );
        fireEvent.click( switchOf( container, 'Quiz mode' ) );
        expect( switchOf( container, 'Multiple answers' ).disabled ).toBe( true );
        // A quiz waits for its answer.
        expect( create( container ).getAttribute( 'data-disabled' ) ).toBe( '1' );

        fireEvent.click( container.querySelectorAll<HTMLElement>( '.wplus-poll-form__answer' )[ 2 ] );
        type( container.querySelector<HTMLTextAreaElement>( '.wplus-poll-form__setting textarea' )!, 'Two pairs.' );
        await act( async () => { fireEvent.click( create( container ) ); } );

        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).toMatchObject( { multiple: false, quiz: { answer: 2, explanation: 'Two pairs.' }, options: [ { id: 1, text: '3' }, { id: 2, text: '4' } ] } );
    } );

    it( 'ends a poll in a day, or at a time chosen, held to the server’s clock', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), 'Q' );
        type( fields( container )[ 0 ], 'A' );
        type( fields( container )[ 1 ], 'B' );
        fireEvent.change( container.querySelector( 'select' )!, { target: { value: 'day' } } );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ].closesAt ).toBe( NOW + 86400 );

        fireEvent.change( container.querySelector( 'select' )!, { target: { value: 'custom' } } );
        const at = container.querySelector<HTMLInputElement>( 'input[type="datetime-local"]' )!;
        const past = new Date( ( NOW - 3600 ) * 1000 );
        const pad = ( n: number ) => String( n ).padStart( 2, '0' );
        type( at, `${ past.getFullYear() }-${ pad( past.getMonth() + 1 ) }-${ pad( past.getDate() ) }T${ pad( past.getHours() ) }:${ pad( past.getMinutes() ) }` );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit ).toHaveBeenCalledTimes( 1 );
        expect( container.querySelector( '.wplus-poll-form__error' )?.textContent ).toBe( 'Pick a time at least a minute from now.' );
    } );

    it( 'shows only the switches the host offers, and starts them as it says', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } features={ { quiz: false, deadline: false, addOptions: false, hideResults: false } } defaults={ { anonymous: false } } /> );
        expect( [ ...container.querySelectorAll( '.wplus-poll-form__switch' ) ].map( ( l ) => l.textContent ) ).toEqual( [ 'Anonymous voting', 'Multiple answers' ] );
        expect( container.querySelector( 'select' ) ).toBeNull();
        expect( container.querySelector( '.wplus-poll-form__note' )?.textContent ).toBe( 'Everyone sees who voted for each option.' );

        type( question( container ), 'Q' );
        type( fields( container )[ 0 ], 'A' );
        type( fields( container )[ 1 ], 'B' );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).toMatchObject( { anonymous: false, quiz: null, closesAt: null } );
    } );

    it( 'shows the host’s error when sending fails, and can be sent again', async () => {
        const showError = vi.fn();
        configureUi( { showError } );
        const onSubmit = vi.fn().mockRejectedValueOnce( new Error( 'offline' ) ).mockResolvedValueOnce( undefined );
        const { container } = render( <PollForm now={ clock } onSubmit={ onSubmit } /> );
        type( question( container ), 'Q' );
        type( fields( container )[ 0 ], 'A' );
        type( fields( container )[ 1 ], 'B' );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( showError ).toHaveBeenCalled();
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit ).toHaveBeenCalledTimes( 2 );
    } );

    const POLL = {
        question: 'Coming on Saturday?', options: [ { id: 1, text: 'Yes' }, { id: 2, text: 'No' }, { id: 3, text: 'Maybe' } ],
        multiple: false, anonymous: false, quiz: { answer: 2, explanation: 'Two.' }, closesAt: NOW + 7200, addOptions: false, hideResults: true,
    };
    const button = ( c: HTMLElement, label: string ) => [ ...c.querySelectorAll<HTMLElement>( '.wplus-poll__action' ) ].find( ( b ) => b.textContent === label )!;

    it( 'opens filled with a poll, its deadline as a time chosen, and sends it under the host’s words', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } value={ POLL } submitLabel="Save" onSubmit={ onSubmit } /> );
        expect( question( container ).value ).toBe( 'Coming on Saturday?' );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'Yes', 'No', 'Maybe', '' ] );
        expect( switchOf( container, 'Quiz mode' ).checked ).toBe( true );
        expect( switchOf( container, 'Anonymous voting' ).checked ).toBe( false );
        expect( switchOf( container, 'Hide results until the poll ends' ).checked ).toBe( true );
        expect( container.querySelectorAll( '.wplus-poll-form__answer' )[ 1 ].getAttribute( 'aria-checked' ) ).toBe( 'true' );
        expect( container.querySelector<HTMLSelectElement>( 'select' )!.value ).toBe( 'custom' );
        expect( create( container ) ).toBeUndefined();

        type( fields( container )[ 3 ], 'Later' );
        await act( async () => { fireEvent.click( button( container, 'Save' ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).toMatchObject( {
            question: 'Coming on Saturday?', options: [ { id: 1, text: 'Yes' }, { id: 2, text: 'No' }, { id: 3, text: 'Maybe' }, { id: 4, text: 'Later' } ],
            anonymous: false, quiz: { answer: 2, explanation: 'Two.' }, hideResults: true,
        } );
        // To the minute, as the field holds it.
        expect( NOW + 7200 - onSubmit.mock.calls[ 0 ][ 0 ].closesAt ).toBeLessThan( 60 );
    } );

    it( 'offers the deadline’s spans the host names', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } spans={ [ 'day', '3days' ] } onSubmit={ onSubmit } /> );
        expect( [ ...container.querySelectorAll( 'option' ) ].map( ( o ) => o.value ) ).toEqual( [ 'never', 'day', '3days', 'custom' ] );
        type( question( container ), 'Q' );
        type( fields( container )[ 0 ], 'A' );
        type( fields( container )[ 1 ], 'B' );
        fireEvent.change( container.querySelector( 'select' )!, { target: { value: '3days' } } );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ].closesAt ).toBe( NOW + 3 * 86400 );
    } );

    it( 'moves a filled option by its grip’s arrow keys, or Alt and the arrows from its field, the right answer with it', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } value={ { ...POLL, closesAt: null } } onSubmit={ onSubmit } /> );
        const grips = () => [ ...container.querySelectorAll<HTMLElement>( '.wplus-poll-form__grip' ) ];
        // The empty field at the end has a grip's room, and none to move by.
        expect( grips().map( ( g ) => g.getAttribute( 'data-idle' ) ) ).toEqual( [ null, null, null, '1' ] );

        fireEvent.keyDown( grips()[ 1 ], { key: 'ArrowUp' } );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'No', 'Yes', 'Maybe', '' ] );
        expect( document.activeElement ).toBe( grips()[ 0 ] );
        expect( container.querySelectorAll( '.wplus-poll-form__answer' )[ 0 ].getAttribute( 'aria-checked' ) ).toBe( 'true' );

        fireEvent.keyDown( fields( container )[ 1 ], { key: 'ArrowDown', altKey: true } );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'No', 'Maybe', 'Yes', '' ] );
        // Never past the last filled one.
        fireEvent.keyDown( grips()[ 2 ], { key: 'ArrowDown' } );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'No', 'Maybe', 'Yes', '' ] );

        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit.mock.calls[ 0 ][ 0 ] ).toMatchObject( { options: [ { text: 'No' }, { text: 'Maybe' }, { text: 'Yes' } ], quiz: { answer: 1 } } );
    } );

    it( 'changes only the words of a poll people voted in: the options in their places, the settings as they were', async () => {
        const onSubmit = vi.fn();
        // Its deadline past, as an ended poll's may be: no deadline is held to.
        const value = { ...POLL, closesAt: NOW - 60 };
        const { container } = render( <PollForm now={ clock } value={ value } wordingOnly submitLabel="Save" onSubmit={ onSubmit } /> );
        expect( container.querySelector( '.wplus-poll-form__wording' )?.textContent ).toBe( 'People have voted in this poll, so only its words can change.' );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'Yes', 'No', 'Maybe' ] );
        expect( container.querySelector( '.wplus-poll-form__grip' ) ).toBeNull();
        expect( container.querySelector( '.wplus-poll-form__remove' ) ).toBeNull();
        expect( container.querySelector( '.wplus-poll-form__switch' ) ).toBeNull();
        expect( container.querySelector( 'select' ) ).toBeNull();
        // A quiz's explanation is named, with no Quiz mode switch above it.
        expect( [ ...container.querySelectorAll( '.wplus-poll-form__label' ) ].map( ( l ) => l.textContent ) ).toEqual( [ 'Question', 'Options', 'Explanation' ] );

        // The right answer stays where it is.
        const marks = [ ...container.querySelectorAll<HTMLElement>( '.wplus-poll-form__answer' ) ];
        fireEvent.click( marks[ 0 ] );
        expect( marks.map( ( m ) => m.getAttribute( 'aria-checked' ) ) ).toEqual( [ 'false', 'true', 'false' ] );

        // Filling the last field opens none, and an emptied one holds the button back.
        type( fields( container )[ 2 ], 'Perhaps' );
        expect( fields( container ).length ).toBe( 3 );
        type( fields( container )[ 1 ], '' );
        expect( button( container, 'Save' ).getAttribute( 'data-disabled' ) ).toBe( '1' );
        type( fields( container )[ 1 ], 'Nope' );
        type( question( container ), 'Coming on Sunday?' );
        type( container.querySelector<HTMLTextAreaElement>( '.wplus-poll-form__setting textarea' )!, 'Because two.' );

        await act( async () => { fireEvent.click( button( container, 'Save' ) ); } );
        expect( onSubmit ).toHaveBeenCalledWith( {
            question: 'Coming on Sunday?', options: [ { id: 1, text: 'Yes' }, { id: 2, text: 'Nope' }, { id: 3, text: 'Perhaps' } ],
            multiple: false, anonymous: false, quiz: { answer: 2, explanation: 'Because two.' }, closesAt: NOW - 60, addOptions: false, hideResults: true,
        } );
    } );

    it( 'checks the words of a poll people voted in as a new one’s', async () => {
        const onSubmit = vi.fn();
        const { container } = render( <PollForm now={ clock } value={ { ...POLL, quiz: null } } wordingOnly onSubmit={ onSubmit } /> );
        expect( container.querySelector( '.wplus-poll-form__settings' ) ).toBeNull();
        type( fields( container )[ 2 ], 'yes' );
        await act( async () => { fireEvent.click( create( container ) ); } );
        expect( onSubmit ).not.toHaveBeenCalled();
        expect( container.querySelectorAll( '.wplus-poll-form__option' )[ 2 ].querySelector( '.wplus-poll-form__error' )?.textContent ).toBe( 'This option is there already.' );
    } );

    it( 'removes an option, keeping two fields at least', () => {
        const { container } = render( <PollForm now={ clock } onSubmit={ vi.fn() } /> );
        type( fields( container )[ 0 ], 'A' );
        type( fields( container )[ 1 ], 'B' );
        expect( fields( container ).length ).toBe( 3 );
        fireEvent.click( container.querySelectorAll<HTMLElement>( '.wplus-poll-form__remove' )[ 0 ] );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ 'B', '' ] );
        fireEvent.click( container.querySelectorAll<HTMLElement>( '.wplus-poll-form__remove' )[ 0 ] );
        expect( fields( container ).map( ( f ) => f.value ) ).toEqual( [ '', '' ] );
    } );
} );
