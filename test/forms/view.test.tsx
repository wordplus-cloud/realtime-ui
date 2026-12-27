import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi } from '../../src/host.ts';
import { FormErrors, FormView, Steps, errorText, type FormDefinition } from '../../src/forms.ts';

// FormView (forms/view.tsx): a whole definition drawn, on React and on Preact. Its pages with their steps and Next
// checked per page, its conditions live, its errors after a send or after leaving a field and gone once fixed, the
// answers kept in the browser for 7 days, and the builder's canvas.

beforeEach( () => {
    configureUi( { translate: ( text: string ) => text, translatePlural: ( one: string, many: string, n: number ) => ( n === 1 ? one : many ) } );
    try { window.localStorage.clear(); } catch { /* none */ }
} );
afterEach( cleanup );

const ORDER: FormDefinition = {
    key: 'order-problem', owner: 'wordplus-support', version: 3,
    fields: [
        { id: 'p1', kind: 'page', name: 'Your order' },
        { id: 'what', kind: 'one', label: 'What went wrong', required: true, options: [ { value: 'damaged', label: 'Arrived damaged' }, { value: 'late', label: 'It is late' } ] },
        { id: 'order', kind: 'text', label: 'Order number', width: 'half', checks: { min: 6 } },
        { id: 'photos', kind: 'files', label: 'Photos', show: { all: [ { field: 'what', test: 'is', value: 'damaged' } ] } },
        { id: 'p2', kind: 'page', name: 'What happened', show: { all: [ { field: 'what', test: 'not', value: 'late' } ] } },
        { id: 'details', kind: 'paragraph', label: 'Tell us about it' },
        { id: 'p3', kind: 'page', name: 'How to reach you' },
        { id: 'email', kind: 'email', label: 'Your email', required: true },
        { id: 'agree', kind: 'consent', required: true, text: 'Kettle and Bean may keep what I send' },
        { id: 'from', kind: 'hidden' },
    ],
};

const input = ( container: HTMLElement, id: string ) => container.querySelector( '#wplus-form-order-problem-' + id ) as HTMLInputElement;
const button = ( container: HTMLElement, words: string ) => [ ...container.querySelectorAll( 'button' ) ].find( ( one ) => one.textContent === words ) as HTMLButtonElement;
const click = async ( element: Element ) => { await act( async () => { fireEvent.click( element ); } ); };
// Typing: React hears change, Preact's onChange of a line is its input event.
const type = ( element: Element, value: string ) => act( () => {
    fireEvent.input( element, { target: { value } } );
    fireEvent.change( element, { target: { value } } );
} );

describe( 'the form drawn', () => {
    it( 'shows the first page with its steps, and a field when its condition holds', async () => {
        const { container } = render( <FormView form={ ORDER } /> );
        expect( container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 1 of 3, Your order' );
        expect( container.querySelector( '.wplus-form-steps__next' )!.textContent ).toBe( 'Next: What happened' );
        expect( container.querySelector( '[data-field=photos]' ) ).toBeNull();
        await click( input( container, 'what-0' ) );
        expect( container.querySelector( '[data-field=photos]' ) ).not.toBeNull();
        expect( container.querySelector( '.wplus-form__cell.is-half' )!.querySelector( '#wplus-form-order-problem-order' ) ).not.toBeNull();
        expect( button( container, 'Next' ).type ).toBe( 'submit' );
    } );

    it( 'checks a page at Next, a summary with a link to each answer, focused, gone once fixed', async () => {
        const { container } = render( <FormView form={ ORDER } /> );
        await click( button( container, 'Next' ) );
        const summary = container.querySelector( '.wplus-form-errors' ) as HTMLElement;
        expect( summary.getAttribute( 'role' ) ).toBe( 'alert' );
        expect( summary.querySelector( 'strong' )!.textContent ).toBe( '1 answer needs a look before sending' );
        expect( summary.querySelector( 'a' )!.getAttribute( 'href' ) ).toBe( '#wplus-form-order-problem-what-0' );
        expect( summary.querySelector( 'a' )!.textContent ).toBe( 'What went wrong: Choose an answer' );
        expect( document.activeElement ).toBe( summary );
        expect( container.querySelector( '#wplus-form-order-problem-what-hint' )!.textContent ).toBe( 'Choose an answer' );
        expect( container.querySelector( '.wplus-form-steps__here' )!.textContent ).toContain( 'Step 1 of 3' );
        await click( input( container, 'what-1' ) );
        expect( container.querySelector( '.wplus-form-errors' ) ).toBeNull();
        expect( container.querySelector( '#wplus-form-order-problem-what-hint' ) ).toBeNull();
    } );

    it( 'skips a page its condition hides, and Back goes where the visitor came from', async () => {
        const { container } = render( <FormView form={ ORDER } /> );
        await click( input( container, 'what-1' ) );
        expect( container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 1 of 2, Your order' );
        await click( button( container, 'Next' ) );
        expect( container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 2 of 2, How to reach you' );
        expect( container.querySelector( '.wplus-form-steps__next' )!.textContent ).toBe( 'Last step' );
        expect( button( container, 'Send' ) ).toBeTruthy();
        await click( button( container, 'Back' ) );
        expect( container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 1 of 2, Your order' );
        expect( button( container, 'Back' ) ).toBeUndefined();
    } );

    it( 'says a required field is empty once the visitor leaves it', async () => {
        const { container } = render( <FormView form={ { fields: [ { id: 'email', kind: 'email', label: 'Your email', required: true } ] } } storageKey={ null } /> );
        const email = container.querySelector( 'input' )!;
        expect( container.querySelector( '#wplus-form-form-email-hint' ) ).toBeNull();
        await act( () => { fireEvent.focusOut( email ); } );
        expect( container.querySelector( '#wplus-form-form-email-hint' )!.textContent ).toBe( 'Fill this in' );
    } );

    it( 'says what is wrong once the visitor leaves the field, and not before', async () => {
        const { container } = render( <FormView form={ ORDER } /> );
        const order = input( container, 'order' );
        await type( order, 'KB-1' );
        expect( container.querySelector( '#wplus-form-order-problem-order-hint' ) ).toBeNull();
        await act( () => { fireEvent.focusOut( order ); } );
        expect( container.querySelector( '#wplus-form-order-problem-order-hint' )!.textContent ).toBe( 'Write at least 6 characters' );
        expect( order.getAttribute( 'aria-invalid' ) ).toBe( 'true' );
        await type( order, 'KB-1094' );
        expect( container.querySelector( '#wplus-form-order-problem-order-hint' ) ).toBeNull();
    } );

    it( 'sends the answers that show, none hidden, with the words the visitor agreed to, then thanks', async () => {
        const sent = vi.fn();
        const { container } = render( <FormView form={ { ...ORDER, after: { thanks: 'Thank you, ticket on its way' } } } initial={ { from: 'newsletter', details: 'hidden later' } } onSubmit={ sent } /> );
        await click( input( container, 'what-1' ) );
        await click( button( container, 'Next' ) );
        await type( input( container, 'email' ), 'lea@example.com' );
        await click( button( container, 'Send' ) );
        expect( sent ).not.toHaveBeenCalled();
        expect( container.querySelector( '.wplus-form-errors a' )!.textContent ).toBe( 'Agreement: Agree to send' );
        await click( input( container, 'agree' ) );
        await click( button( container, 'Send' ) );
        expect( sent ).toHaveBeenCalledTimes( 1 );
        const answers = sent.mock.calls[ 0 ][ 0 ];
        expect( Object.keys( answers ).sort() ).toEqual( [ 'agree', 'email', 'from', 'what' ] );
        expect( answers.what ).toBe( 'late' );
        expect( answers.from ).toBe( 'newsletter' );
        expect( answers.agree ).toMatchObject( { agreed: true, words: 'Kettle and Bean may keep what I send' } );
        expect( container.querySelector( '.wplus-form__done' )!.textContent ).toBe( 'Thank you, ticket on its way' );
        expect( container.querySelector( '[role=status]' ) ).not.toBeNull();
    } );

    it( 'keeps the form open with the answers the server refused, on their page', async () => {
        const sent = vi.fn().mockResolvedValue( { errors: { email: 'email' } } );
        const { container } = render( <FormView form={ { fields: [ { id: 'email', kind: 'email', label: 'Your email' } ] } } onSubmit={ sent } storageKey={ null } /> );
        await type( container.querySelector( 'input[type=email]' )!, 'lea@example.com' );
        await click( button( container, 'Send' ) );
        expect( sent ).toHaveBeenCalledTimes( 1 );
        expect( container.querySelector( '.wplus-form__done' ) ).toBeNull();
        expect( container.querySelector( '.wplus-form-errors a' )!.textContent ).toBe( 'Your email: Check the address, it does not look like an email' );
    } );

    it( 'keeps the answers in the browser 7 days, and forgets them once sent', async () => {
        const key = 'wplus-form:wordplus-support:order-problem:3';
        const { container, unmount } = render( <FormView form={ ORDER } /> );
        await type( input( container, 'order' ), 'KB-1094' );
        expect( JSON.parse( window.localStorage.getItem( key )! ).answers ).toEqual( { order: 'KB-1094' } );
        unmount();
        const again = render( <FormView form={ ORDER } /> );
        expect( input( again.container, 'order' ).value ).toBe( 'KB-1094' );
        again.unmount();
        window.localStorage.setItem( key, JSON.stringify( { at: Date.now() - 8 * 24 * 3600 * 1000, answers: { order: 'old' }, page: null } ) );
        const late = render( <FormView form={ ORDER } /> );
        expect( input( late.container, 'order' ).value ).toBe( '' );
        expect( window.localStorage.getItem( key ) ).toBeNull();
    } );

    it( 'never lets a value kept in the browser stand over a hidden value of the server, nor keeps one', async () => {
        const key = 'wplus-form:wordplus-support:order-problem:3';
        window.localStorage.setItem( key, JSON.stringify( { at: Date.now(), answers: { order: 'KB-1094', from: 'old-campaign' }, page: null, back: [] } ) );
        const sent = vi.fn();
        const { container } = render( <FormView form={ { ...ORDER, fields: ORDER.fields!.filter( ( field ) => ! field.required && field.kind !== 'page' ) } }
                                                initial={ { from: 'newsletter' } } onSubmit={ sent } /> );
        expect( input( container, 'order' ).value ).toBe( 'KB-1094' );
        expect( input( container, 'from' ).value ).toBe( 'newsletter' );
        await type( input( container, 'order' ), 'KB-1095' );
        expect( JSON.parse( window.localStorage.getItem( key )! ).answers ).toEqual( { order: 'KB-1095' } );
    } );

    it( 'comes back on the page it was left on, Back still going where the visitor came from', async () => {
        const first = render( <FormView form={ ORDER } /> );
        await click( input( first.container, 'what-1' ) );
        await click( button( first.container, 'Next' ) );
        first.unmount();
        const again = render( <FormView form={ ORDER } /> );
        expect( again.container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 2 of 2, How to reach you' );
        await click( button( again.container, 'Back' ) );
        expect( again.container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 1 of 2, Your order' );
    } );

    it( 'keeps the files that went up through Next and Back, and sends their ids', async () => {
        const uploader = vi.fn( async ( file: File ) => ( { id: 'up-' + file.name.replace( /\W/g, '-' ), url: '/up/' + file.name, name: file.name, type: file.type, size: file.size } ) );
        const sent = vi.fn();
        const form: FormDefinition = { key: 'damage', fields: [
            { id: 'p1', kind: 'page', name: 'Photos' },
            { id: 'photos', kind: 'files', label: 'Photos of the damage' },
            { id: 'p2', kind: 'page', name: 'More' },
            { id: 'note', kind: 'text', label: 'Anything else' },
        ] };
        const { container } = render( <FormView form={ form } uploader={ uploader } onSubmit={ sent } storageKey={ null } /> );
        const picker = container.querySelector( 'input[type=file]' ) as HTMLInputElement;
        await act( async () => { fireEvent.change( picker, { target: { files: [ new File( [ 'x' ], 'lid.jpg', { type: 'image/jpeg' } ) ] } } ); } );
        await act( async () => { await Promise.resolve(); } );
        expect( uploader ).toHaveBeenCalledTimes( 1 );
        expect( container.querySelectorAll( '.wplus-staged-chip, .wplus-staged-files > *' ).length ).toBeGreaterThan( 0 );
        await click( button( container, 'Next' ) );
        await click( button( container, 'Back' ) );
        expect( container.querySelectorAll( '.wplus-staged-chip, .wplus-staged-files > *' ).length ).toBeGreaterThan( 0 );
        await click( button( container, 'Next' ) );
        await click( button( container, 'Send' ) );
        expect( sent ).toHaveBeenCalledWith( { photos: [ 'up-lid-jpg' ] } );
    } );

    it( 'goes on where the browser cannot keep anything', async () => {
        const store = Object.getOwnPropertyDescriptor( window, 'localStorage' );
        Object.defineProperty( window, 'localStorage', { configurable: true, get: () => { throw new Error( 'blocked' ); } } );
        try {
            const { container } = render( <FormView form={ ORDER } /> );
            await type( input( container, 'order' ), 'KB-1094' );
            expect( input( container, 'order' ).value ).toBe( 'KB-1094' );
        } finally {
            if ( store ) Object.defineProperty( window, 'localStorage', store );
        }
    } );

    it( 'takes Other with its line on one of, the words typed as the answer', async () => {
        const sent = vi.fn();
        const form: FormDefinition = { key: 'o', fields: [ { id: 'what', kind: 'one', label: 'What went wrong', required: true, other: true, options: [ { value: 'late', label: 'It is late' } ] } ] };
        const { container } = render( <FormView form={ form } storageKey={ null } onSubmit={ sent } /> );
        const other = container.querySelector( '#wplus-form-o-what-1' ) as HTMLInputElement;
        expect( other.value ).toBe( '__other' );
        expect( other.closest( 'label' )!.textContent ).toBe( 'Other' );
        const line = container.querySelector( '#wplus-form-o-what-other' ) as HTMLInputElement;
        expect( line.name ).toBe( 'wplus_form_other[what]' );
        await click( other );
        expect( other.checked ).toBe( true );
        await click( button( container, 'Send' ) );
        expect( sent ).not.toHaveBeenCalled();
        await type( line, 'The box was wet' );
        expect( other.checked ).toBe( true );
        await click( button( container, 'Send' ) );
        expect( sent.mock.calls[ 0 ][ 0 ] ).toEqual( { what: 'The box was wet' } );
    } );

    it( 'takes Other on checkboxes as one item of the list beside the boxes ticked', async () => {
        const sent = vi.fn();
        const form: FormDefinition = { key: 'c', fields: [ { id: 'want', kind: 'checkboxes', label: 'What would help', other: true, options: [ { value: 'refund', label: 'A refund' } ] } ] };
        const { container } = render( <FormView form={ form } storageKey={ null } onSubmit={ sent } /> );
        await click( container.querySelector( '#wplus-form-c-want-0' )! );
        await click( container.querySelector( '#wplus-form-c-want-1' )! );
        await type( container.querySelector( '#wplus-form-c-want-other' )!, 'A call' );
        await click( button( container, 'Send' ) );
        expect( sent.mock.calls[ 0 ][ 0 ] ).toEqual( { want: [ 'refund', 'A call' ] } );
    } );

    it( 'draws the pages as the form says: a bar, no next name, no Back, its own words, nothing kept', async () => {
        const form: FormDefinition = { ...ORDER, steps: { progress: 'bar', names: false, back: false, keep: false }, words: { next: 'Go on', send: 'Ask us', back: 'Before' } };
        const { container } = render( <FormView form={ form } /> );
        expect( container.querySelector( 'form' )!.className ).toBe( 'wplus-form wplus-form--bar wplus-form--no-names wplus-form--no-back' );
        expect( container.querySelector( '.wplus-form-steps.is-bar' ) ).not.toBeNull();
        expect( container.querySelector( '.wplus-form-steps__next' ) ).toBeNull();
        await click( input( container, 'what-1' ) );
        await type( input( container, 'order' ), 'KB-1094' );
        await click( button( container, 'Go on' ) );
        expect( button( container, 'Before' ) ).toBeUndefined();
        expect( button( container, 'Ask us' ) ).not.toBeUndefined();
        expect( window.localStorage.length ).toBe( 0 );
    } );

    it( 'leaves the steps out with progress none, and puts labels inside with a placeholder to read', () => {
        const { container } = render( <FormView form={ { ...ORDER, steps: { progress: 'none' }, look: { labels: 'inside' } } } /> );
        expect( container.querySelector( '.wplus-form-steps' ) ).toBeNull();
        expect( container.querySelector( 'form' )!.classList.contains( 'wplus-form--inside' ) ).toBe( true );
        expect( input( container, 'order' ).getAttribute( 'placeholder' ) ).toBe( ' ' );
        const named = render( <FormView form={ { key: 'n', look: { labels: 'inside' }, fields: [ { id: 'who', kind: 'name', label: 'Your name' } ] } } storageKey={ null } /> );
        expect( named.container.querySelector( '#wplus-form-n-who' )!.getAttribute( 'placeholder' ), 'a name of one box too' ).toBe( ' ' );
    } );

    it( 'draws an owner\'s kind by its own renderer', async () => {
        const { container } = render( <FormView storageKey={ null } form={ { fields: [ { id: 'which', kind: 'order', label: 'Which order' } ] } }
            renderField={ ( field, context ) => <button type="button" id={ context.id } onClick={ () => context.onChange( { id: 1094 } ) }>{ field.label }</button> } /> );
        expect( container.querySelector( '#wplus-form-form-which' )!.textContent ).toBe( 'Which order' );
    } );
} );

describe( 'the builder\'s canvas', () => {
    it( 'shows every field and page, none checked, the chosen one marked, chips under each, a press choosing', () => {
        const chosen = vi.fn();
        const { container } = render( <FormView form={ ORDER } builder={ { selected: 'email', onSelect: chosen, chips: ( field ) => field.show ? <span className="chip">Shown when</span> : null } } /> );
        expect( container.querySelector( 'form' ) ).toBeNull();
        expect( container.querySelectorAll( '.wplus-form__page' ) ).toHaveLength( 3 );
        expect( container.querySelector( '[data-field=photos]' ) ).not.toBeNull();
        expect( container.querySelector( '[data-field=email].is-selected' ) ).not.toBeNull();
        expect( container.querySelectorAll( '.chip' ) ).toHaveLength( 2 );
        expect( [ ...container.querySelectorAll( '.wplus-form__page-name' ) ].map( ( one ) => one.textContent ) ).toEqual( [ 'Your order', 'What happened', 'How to reach you' ] );
        expect( container.querySelector( '.wplus-form__inert' )!.hasAttribute( 'inert' ) ).toBe( true );
        fireEvent.click( container.querySelector( '[data-field=details] .wplus-form__pick' )! );
        expect( chosen ).toHaveBeenCalledWith( 'details' );
        fireEvent.keyDown( container.querySelector( '[data-field=what] .wplus-form__pick' )!, { key: 'Enter' } );
        expect( chosen ).toHaveBeenCalledWith( 'what' );
        expect( window.localStorage.length ).toBe( 0 );
    } );
} );

describe( 'steps, the summary and the words of errors', () => {
    it( 'says the step, its name and the next', () => {
        const { container } = render( <Steps names={ [ 'Your order', 'What happened', 'How to reach you' ] } at={ 1 } /> );
        expect( container.querySelector( '.wplus-form-steps__here' )!.textContent ).toBe( 'Step 2 of 3, What happened' );
        expect( container.querySelectorAll( '.wplus-form-steps__bars i.is-done' ) ).toHaveLength( 1 );
    } );

    it( 'draws nothing with no errors, a count with them', () => {
        const { container, rerender } = render( <FormErrors errors={ [] } /> );
        expect( container.innerHTML ).toBe( '' );
        rerender( <FormErrors errors={ [ { id: 'a', label: 'A', message: 'Fill this in' }, { id: 'b', label: 'B', message: 'Fill this in' } ] } /> );
        expect( container.querySelector( 'strong' )!.textContent ).toBe( '2 answers need a look before sending' );
    } );

    it( 'says each error in words, the field\'s own message first', () => {
        expect( errorText( { id: 'a', kind: 'text', checks: { min: 6 } }, 'too_short' ) ).toBe( 'Write at least 6 characters' );
        expect( errorText( { id: 'a', kind: 'text', checks: { shape: 'custom', message: 'Like KB-1094' } }, 'pattern' ) ).toBe( 'Like KB-1094' );
        expect( errorText( { id: 'a', kind: 'text', checks: { message: 'Like KB-1094' } }, 'required' ) ).toBe( 'Fill this in' );
        expect( errorText( { id: 'a', kind: 'files' }, 'required' ) ).toBe( 'Add a file' );
        expect( errorText( { id: 'a', kind: 'checkboxes', checks: { max: 1 } }, 'too_many' ) ).toBe( 'Choose at most 1 answer' );
        expect( errorText( { id: 'a', kind: 'text' }, 'nothing known' ) ).toBe( 'Check this answer' );
    } );
} );
