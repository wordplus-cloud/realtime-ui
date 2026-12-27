import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi } from '../../src/host.ts';
import {
    AddressField, CountryField, DateField, Divider, DropdownField, EmailField, Heading, HiddenField, ManyOfField, NameField, NumberField,
    OneOfField, PhoneField, RatingField, ScaleField, TextBlock, TimeField, UrlField, addressLayout, countryName, countryOptions, COUNTRY_CODES,
} from '../../src/forms.ts';

// The fields of a form of the builder (forms/fields.tsx), on React and on Preact (vitest.config.ts runs this file in
// both): each the browser's own control in its label, the contract's kind on its box, groups in a fieldset with a
// legend, the words under it by the id an app gives.

beforeEach( () => configureUi( { translate: ( text: string ) => text, translatePlural: ( one: string, many: string, n: number ) => ( n === 1 ? one : many ) } ) );
afterEach( cleanup );

const box = ( container: HTMLElement ) => container.querySelector( '.wplus-form-field' )!;
// Typing: React hears change, Preact's onChange of a line is its input event.
const typeIn = ( element: Element, value: string ) => {
    fireEvent.input( element, { target: { value } } );
    fireEvent.change( element, { target: { value } } );
};

describe( 'lines of a kind', () => {
    it( 'draws an email, a phone, a website, a date and a time as the browser\'s own, the contract\'s kind on the box', () => {
        const cases: Array<[ React.ReactElement, string, string, string ]> = [
            [ <EmailField id="f-e" label="Email" />, 'email', 'email', 'email' ],
            [ <PhoneField id="f-e" label="Phone" />, 'tel', 'phone', 'tel' ],
            [ <UrlField id="f-e" label="Site" />, 'url', 'website', 'url' ],
            [ <DateField id="f-e" label="Day" min="2026-01-01" />, 'date', 'date', '' ],
            [ <TimeField id="f-e" label="Time" />, 'time', 'time', '' ],
        ];
        for ( const [ element, type, kind, autocomplete ] of cases ) {
            const { container, unmount } = render( element );
            const input = container.querySelector( 'input' )!;
            expect( [ input.type, box( container ).getAttribute( 'data-kind' ), input.getAttribute( 'autocomplete' ) ?? '' ] ).toEqual( [ type, kind, autocomplete ] );
            expect( container.querySelector( 'label' )!.htmlFor ).toBe( 'f-e' );
            unmount();
        }
    } );

    it( 'gives a number its lowest and highest, and what is typed', () => {
        const typed = vi.fn();
        const { container } = render( <NumberField id="f-n" label="How many" min={ 1 } max={ 10 } value="" onChange={ typed } help="From 1 to 10" /> );
        const input = container.querySelector( 'input' )!;
        expect( [ input.type, input.min, input.max, input.getAttribute( 'aria-describedby' ) ] ).toEqual( [ 'number', '1', '10', 'f-n-hint' ] );
        typeIn( input, '4' );
        expect( typed ).toHaveBeenCalledWith( '4' );
    } );

    it( 'says an error in the place of the help, and marks the control', () => {
        const { container } = render( <EmailField id="f-e" label="Email" help="Where the answer goes" error="Check the address" /> );
        expect( container.querySelector( '#f-e-hint' )!.textContent ).toBe( 'Check the address' );
        expect( container.querySelector( 'input' )!.getAttribute( 'aria-invalid' ) ).toBe( 'true' );
    } );
} );

describe( 'choices', () => {
    const OPTIONS = [ { value: 'damaged', label: 'Arrived damaged' }, { value: 'late', label: 'It is late' } ];

    it( 'shows one of as buttons, a list or a dropdown', () => {
        const { container, rerender } = render( <OneOfField id="f-o" label="What went wrong" options={ OPTIONS } /> );
        expect( container.querySelector( 'fieldset legend' )!.textContent ).toBe( 'What went wrong' );
        expect( container.querySelector( '.wplus-form-field__options' )!.getAttribute( 'data-look' ) ).toBe( 'pills' );
        rerender( <OneOfField id="f-o" label="What went wrong" options={ OPTIONS } shown="list" /> );
        expect( container.querySelector( '.wplus-form-field__options' )!.getAttribute( 'data-look' ) ).toBe( 'rows' );
        rerender( <OneOfField id="f-o" label="What went wrong" options={ OPTIONS } shown="dropdown" /> );
        const select = container.querySelector( 'select' )!;
        expect( [ select.id, select.options.length, select.options[ 0 ].value, select.options[ 0 ].textContent ] ).toEqual( [ 'f-o', 3, '', 'Choose one' ] );
    } );

    it( 'gives what a dropdown picks', () => {
        const picked = vi.fn();
        const { container } = render( <DropdownField id="f-d" label="Pick" options={ OPTIONS } value="" onChange={ picked } required /> );
        fireEvent.change( container.querySelector( 'select' )!, { target: { value: 'late' } } );
        expect( picked ).toHaveBeenCalledWith( 'late' );
        expect( container.querySelector( 'select' )!.required ).toBe( true );
    } );

    it( 'searches many of, keeps a box it hides in the form, and says how many are chosen', () => {
        const many = Array.from( { length: 9 }, ( _, i ) => ( { value: 'v' + i, label: 'Answer ' + i } ) );
        const changed = vi.fn();
        const { container } = render( <ManyOfField id="f-m" label="Which" name="f[m]" options={ many } value={ [ 'v1' ] } onChange={ changed } /> );
        const search = container.querySelector( 'input[type=search]' ) as HTMLInputElement;
        expect( search.getAttribute( 'aria-controls' ) ).toBe( 'f-m-list' );
        typeIn( search, 'answer 8' );
        const shown = [ ...container.querySelectorAll( '.wplus-form-field__check' ) ].filter( ( one ) => ! ( one as HTMLElement ).hidden );
        expect( shown.map( ( one ) => one.textContent ) ).toEqual( [ 'Answer 8' ] );
        expect( ( container.querySelector( '#f-m-1' ) as HTMLInputElement ).checked ).toBe( true );
        expect( ( container.querySelector( '#f-m-1' ) as HTMLInputElement ).name ).toBe( 'f[m][]' );
        expect( container.querySelector( '#f-m-count' )!.textContent ).toBe( '1 chosen' );
        fireEvent.click( container.querySelector( '#f-m-8' )! );
        expect( changed ).toHaveBeenCalledWith( [ 'v1', 'v8' ] );
        typeIn( search, 'nothing like it' );
        expect( container.querySelector( '.wplus-form-field__none' )!.textContent ).toBe( 'No answers match' );
    } );

    it( 'leaves the search out of a short list', () => {
        const { container } = render( <ManyOfField id="f-m" label="Which" options={ [ { value: 'a', label: 'A' } ] } /> );
        expect( container.querySelector( 'input[type=search]' ) ).toBeNull();
    } );
} );

describe( 'people and places', () => {
    it( 'draws a name as one box, or first and last in a fieldset', () => {
        const changed = vi.fn();
        const { container, rerender } = render( <NameField id="f-n" label="Your name" value="Ann Lee" /> );
        expect( box( container ).getAttribute( 'data-kind' ) ).toBe( 'name' );
        expect( container.querySelector( 'input' )!.getAttribute( 'autocomplete' ) ).toBe( 'name' );
        rerender( <NameField id="f-n" label="Your name" name="f[n]" parts={ 2 } value={ { first: 'Ann' } } onChange={ changed } required /> );
        expect( container.querySelector( 'legend' )!.textContent ).toContain( 'Your name' );
        const last = container.querySelector( '#f-n-last' ) as HTMLInputElement;
        expect( [ last.name, last.getAttribute( 'autocomplete' ), last.required ] ).toEqual( [ 'f[n][last]', 'family-name', true ] );
        typeIn( last, 'Lee' );
        expect( changed ).toHaveBeenCalledWith( { first: 'Ann', last: 'Lee' } );
    } );

    it( 'writes an address in its country\'s order, the country last', () => {
        const { container, rerender } = render( <AddressField id="f-a" label="Address" value={ { country: 'US' } } /> );
        const order = () => [ ...container.querySelectorAll( '.wplus-form-field__sub' ) ].map( ( one ) => one.getAttribute( 'data-part' ) );
        const words = () => [ ...container.querySelectorAll( '.wplus-form-field__sub-label' ) ].map( ( one ) => one.textContent );
        expect( order() ).toEqual( [ 'line', 'city', 'region', 'postcode', 'country' ] );
        expect( words() ).toEqual( [ 'Street and number', 'City', 'State', 'ZIP code', 'Country' ] );
        rerender( <AddressField id="f-a" label="Address" value={ { country: 'PT' } } /> );
        expect( order() ).toEqual( [ 'line', 'postcode', 'city', 'country' ] );
        rerender( <AddressField id="f-a" label="Address" country="BR" /> );
        expect( order() ).toEqual( [ 'line', 'city', 'region', 'postcode', 'country' ] );
        expect( ( container.querySelector( '#f-a-country' ) as HTMLSelectElement ).value ).toBe( 'BR' );
    } );

    it( 'gives each line of an address with the country it shows', () => {
        const changed = vi.fn();
        const { container } = render( <AddressField id="f-a" label="Address" country="PT" value={ {} } onChange={ changed } required /> );
        typeIn( container.querySelector( '#f-a-city' )!, 'Porto' );
        expect( changed ).toHaveBeenCalledWith( { country: 'PT', city: 'Porto' } );
        expect( ( container.querySelector( '#f-a-postcode' ) as HTMLInputElement ).required ).toBe( false );
        expect( ( container.querySelector( '#f-a-line' ) as HTMLInputElement ).required ).toBe( true );
    } );

    it( 'names the countries in the page\'s language, by their codes', () => {
        expect( COUNTRY_CODES ).toHaveLength( 250 );
        expect( countryName( 'PT', 'en' ) ).toBe( 'Portugal' );
        expect( countryName( 'DE', 'de' ) ).toBe( 'Deutschland' );
        const options = countryOptions( 'en' );
        expect( options.find( ( one ) => one.value === 'PT' )!.label ).toBe( 'Portugal' );
        expect( options[ 0 ].label.localeCompare( options[ 1 ].label, 'en' ) ).toBeLessThanOrEqual( 0 );
        const { container } = render( <CountryField id="f-c" label="Country" language="en" value="PT" /> );
        expect( box( container ).getAttribute( 'data-kind' ) ).toBe( 'country' );
        expect( ( container.querySelector( 'select' ) as HTMLSelectElement ).value ).toBe( 'PT' );
        expect( addressLayout( 'XX' ).rows ).toEqual( [ [ 'line' ], [ 'city', 'region' ], [ 'postcode' ] ] );
    } );
} );

describe( 'feedback', () => {
    it( 'draws stars as radios, each said as a count of the stars, those up to the one chosen filled', () => {
        const rated = vi.fn();
        const { container } = render( <RatingField id="f-r" label="How was it" value={ 3 } onChange={ rated } /> );
        const radios = [ ...container.querySelectorAll( 'input[type=radio]' ) ] as HTMLInputElement[];
        expect( radios.map( ( one ) => one.getAttribute( 'aria-label' ) ) ).toEqual( [ '1 star of 5', '2 stars of 5', '3 stars of 5', '4 stars of 5', '5 stars of 5' ] );
        expect( radios.map( ( one ) => one.name ) ).toEqual( Array( 5 ).fill( 'f-r' ) );
        expect( container.querySelectorAll( '.wplus-form-field__star.is-on' ) ).toHaveLength( 3 );
        expect( radios[ 2 ].checked ).toBe( true );
        fireEvent.click( radios[ 4 ] );
        expect( rated ).toHaveBeenCalledWith( 5 );
        expect( container.querySelector( 'legend' )!.textContent ).toBe( 'How was it' );
    } );

    it( 'draws a scale from 0 to 10, its ends said with the numbers at them', () => {
        const picked = vi.fn();
        const { container } = render( <ScaleField id="f-s" label="How likely" ends={ [ 'Not likely', 'Very likely' ] } onChange={ picked } /> );
        const radios = [ ...container.querySelectorAll( 'input[type=radio]' ) ] as HTMLInputElement[];
        expect( radios.map( ( one ) => one.value ) ).toEqual( [ '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10' ] );
        expect( [ radios[ 0 ].getAttribute( 'aria-label' ), radios[ 5 ].getAttribute( 'aria-label' ), radios[ 10 ].getAttribute( 'aria-label' ) ] ).toEqual( [ '0, Not likely', null, '10, Very likely' ] );
        fireEvent.click( radios[ 9 ] );
        expect( picked ).toHaveBeenCalledWith( 9 );
    } );
} );

describe( 'layout and hidden', () => {
    it( 'draws a heading of its level, words as paragraphs, a line and a hidden value', () => {
        const { container } = render( <>
            <Heading level={ 3 }>Your business</Heading>
            <TextBlock text={ 'One line.\n\nAnother <b>not bold</b>' } />
            <Divider />
            <HiddenField id="f-h" name="f[h]" value="newsletter" />
        </> );
        expect( container.querySelector( 'h3.wplus-form-heading' )!.textContent ).toBe( 'Your business' );
        expect( [ ...container.querySelectorAll( '.wplus-form-text p' ) ].map( ( p ) => p.textContent ) ).toEqual( [ 'One line.', 'Another <b>not bold</b>' ] );
        expect( container.querySelector( 'b' ) ).toBeNull();
        expect( container.querySelector( 'hr.wplus-form-divider' ) ).not.toBeNull();
        const hidden = container.querySelector( 'input[type=hidden]' ) as HTMLInputElement;
        expect( [ hidden.name, hidden.value ] ).toEqual( [ 'f[h]', 'newsletter' ] );
    } );

    it( 'keeps a heading between levels 2 and 4', () => {
        const { container } = render( <><Heading level={ 1 }>A</Heading><Heading level={ 6 }>B</Heading></> );
        expect( [ ...container.querySelectorAll( '.wplus-form-heading' ) ].map( ( one ) => one.tagName ) ).toEqual( [ 'H2', 'H4' ] );
    } );
} );
