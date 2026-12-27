import React, { useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureUi } from '../src/host.ts';
import { CheckboxesField, ChoiceField, ConsentField, FilesField, ParagraphField, TextField, useStagedFiles, type ChatUploader } from '../src/chat.ts';

// The fields of a form (form-fields.tsx), on React and on Preact (vitest.config.ts runs this file in both): each the
// browser's own control in its label, its words under it by the id an app gives, an error in their place, and the
// files on the chat's own staging.

beforeEach( () => configureUi( { translate: ( text: string ) => text } ) );
afterEach( cleanup );

describe( 'a line and a paragraph', () => {
    it( 'draws a label for its control, the help under it by its id, and gives what is typed', () => {
        const typed = vi.fn();
        const { container } = render( <TextField id="f-email" label="Your email" type="email" name="lsf[email]" help="Where the answer goes." required autoComplete="email" onChange={ typed } value="" data={ { field: 'email' } } /> );
        const field = container.querySelector( '.wplus-form-field' )!;
        const input = container.querySelector( 'input' )!;

        expect( field.getAttribute( 'data-kind' ) ).toBe( 'email' );
        expect( field.getAttribute( 'data-field' ) ).toBe( 'email' );
        expect( container.querySelector( 'label' )!.htmlFor ).toBe( 'f-email' );
        expect( [ input.id, input.type, input.name, input.className, input.autocomplete ] ).toEqual( [ 'f-email', 'email', 'lsf[email]', 'wplus-form-field__control', 'email' ] );
        expect( input.required ).toBe( true );
        expect( input.getAttribute( 'aria-describedby' ) ).toBe( 'f-email-hint' );
        expect( input.hasAttribute( 'aria-invalid' ) ).toBe( false );
        expect( container.querySelector( '#f-email-hint' )!.textContent ).toBe( 'Where the answer goes.' );

        fireEvent.input( input, { target: { value: 'klaus@example.com' } } );
        fireEvent.change( input, { target: { value: 'klaus@example.com' } } );
        expect( typed ).toHaveBeenCalledWith( 'klaus@example.com' );
    } );

    it( 'says what is wrong in the place of its help, or is marked alone where the form says it', () => {
        const { container, rerender } = render( <TextField id="f-email" label="Your email" help="Where the answer goes." error="Did you mean klaus@example.com?" /> );
        const hint = container.querySelector( '#f-email-hint' )!;
        expect( hint.textContent ).toBe( 'Did you mean klaus@example.com?' );
        expect( hint.className ).toBe( 'wplus-form-field__hint is-error' );
        expect( container.querySelector( '.wplus-form-field' )!.className ).toBe( 'wplus-form-field is-invalid' );
        expect( container.querySelector( 'input' )!.getAttribute( 'aria-invalid' ) ).toBe( 'true' );

        rerender( <TextField id="f-name" label="Your name" invalid /> );
        expect( container.querySelector( '.wplus-form-field__hint' ) ).toBeNull();
        expect( container.querySelector( 'input' )!.getAttribute( 'aria-invalid' ) ).toBe( 'true' );
        expect( container.querySelector( 'input' )!.hasAttribute( 'aria-describedby' ) ).toBe( false );
    } );

    it( 'marks a label required or optional only when asked', () => {
        const { container, rerender } = render( <TextField id="a" label="Order number" /> );
        expect( container.querySelector( 'label' )!.textContent ).toBe( 'Order number' );
        rerender( <TextField id="a" label="Order number" mark="required" /> );
        expect( container.querySelector( '.wplus-form-field__mark' )!.getAttribute( 'aria-hidden' ) ).toBe( 'true' );
        expect( container.querySelector( 'label' )!.textContent ).toBe( 'Order number *' );
        rerender( <TextField id="a" label="Order number" mark="optional" /> );
        expect( container.querySelector( 'label' )!.textContent ).toBe( 'Order number (optional)' );
    } );

    it( 'takes several lines in a paragraph, and a datalist of answers beside a line', () => {
        const typed = vi.fn();
        const { container } = render( <>
            <ParagraphField id="msg" label="Your message" rows={ 5 } maxLength={ 5000 } onChange={ typed } value="" />
            <TextField id="product" label="Product" list="product-list"><datalist id="product-list"><option value="Kettle" /></datalist></TextField>
        </> );
        const area = container.querySelector( 'textarea' )!;
        expect( area.className ).toBe( 'wplus-form-field__control wplus-form-field__area' );
        expect( [ area.getAttribute( 'rows' ), area.getAttribute( 'maxlength' ) ] ).toEqual( [ '5', '5000' ] );
        fireEvent.input( area, { target: { value: 'Is my parcel lost?' } } );
        fireEvent.change( area, { target: { value: 'Is my parcel lost?' } } );
        expect( typed ).toHaveBeenCalledWith( 'Is my parcel lost?' );
        expect( container.querySelector( '#product' )!.getAttribute( 'list' ) ).toBe( 'product-list' );
        expect( container.querySelector( '[data-kind="text"] datalist' ) ).not.toBeNull();
    } );
} );

describe( 'a choice and checkboxes', () => {
    it( 'draws a choice as radios under its legend, each answer {id}-{index}, as pills', () => {
        const picked = vi.fn();
        const { container } = render( <ChoiceField id="about" name="lsf[about]" label="What is it about" options={ [ 'An order', 'Wholesale' ] } value="Wholesale" onChange={ picked } required /> );
        const field = container.querySelector( 'fieldset.wplus-form-field' )!;
        expect( field.querySelector( 'legend' )!.textContent ).toBe( 'What is it about' );
        expect( field.querySelector( '.wplus-form-field__options' )!.getAttribute( 'data-look' ) ).toBe( 'pills' );
        const radios = Array.from( field.querySelectorAll<HTMLInputElement>( 'input[type="radio"]' ) );
        expect( radios.map( ( radio ) => [ radio.id, radio.name, radio.value, radio.checked ] ) ).toEqual( [ [ 'about-0', 'lsf[about]', 'An order', false ], [ 'about-1', 'lsf[about]', 'Wholesale', true ] ] );
        expect( field.querySelector( '.wplus-form-field__ring' ) ).toBeNull();
        fireEvent.click( radios[ 0 ]! );
        expect( picked ).toHaveBeenCalledWith( 'An order' );
    } );

    it( 'draws a choice as rows, each answer with a line under it', () => {
        const { container } = render( <ChoiceField id="dept" label="What is it about" look="rows" options={ [ { value: '4', label: 'Repairs', hint: 'Tom answers now' }, { value: '-1', label: 'Something else' } ] } defaultValue="4" /> );
        const rows = container.querySelectorAll( '.wplus-form-field__option' );
        expect( container.querySelector( '.wplus-form-field__options' )!.getAttribute( 'data-look' ) ).toBe( 'rows' );
        expect( rows ).toHaveLength( 2 );
        expect( rows[ 0 ]!.querySelector( '.wplus-form-field__ring' ) ).not.toBeNull();
        expect( rows[ 0 ]!.querySelector( 'strong' )!.textContent ).toBe( 'Repairs' );
        expect( rows[ 0 ]!.querySelector( '.wplus-form-field__option-hint' )!.textContent ).toBe( 'Tom answers now' );
        expect( rows[ 1 ]!.querySelector( '.wplus-form-field__option-hint' ) ).toBeNull();
        expect( ( container.querySelector( '#dept-0' ) as HTMLInputElement ).checked ).toBe( true );
    } );

    it( 'picks any of several checkboxes, each {name}[] for a form that posts', () => {
        function Kinds() {
            const [ value, setValue ] = useState<string[]>( [ 'Beans' ] );
            return <><CheckboxesField id="kinds" name="lsf[kinds]" label="What you buy" options={ [ 'Beans', 'Ground', 'Pods' ] } value={ value } onChange={ setValue } /><output>{ value.join( ',' ) }</output></>;
        }
        const { container } = render( <Kinds /> );
        const boxes = Array.from( container.querySelectorAll<HTMLInputElement>( 'input[type="checkbox"]' ) );
        expect( boxes.map( ( box ) => box.name ) ).toEqual( [ 'lsf[kinds][]', 'lsf[kinds][]', 'lsf[kinds][]' ] );
        expect( container.querySelectorAll( '.wplus-form-field__box svg' ) ).toHaveLength( 3 );
        fireEvent.click( boxes[ 2 ]! );
        expect( container.querySelector( 'output' )!.textContent ).toBe( 'Beans,Pods' );
        fireEvent.click( boxes[ 0 ]! );
        expect( container.querySelector( 'output' )!.textContent ).toBe( 'Pods' );
    } );

    it( 'ticks a box to agree, its words and their link beside it', () => {
        const ticked = vi.fn();
        const { container } = render( <ConsentField id="consent" name="lsf[consent]" required checked={ false } onChange={ ticked }>Kettle &amp; Bean may keep what I send, as the <a href="/privacy/">privacy policy</a> says.</ConsentField> );
        const box = container.querySelector<HTMLInputElement>( 'input[type="checkbox"]' )!;
        expect( container.querySelector( '.wplus-form-field' )!.getAttribute( 'data-kind' ) ).toBe( 'consent' );
        expect( [ box.id, box.name, box.value, box.required ] ).toEqual( [ 'consent', 'lsf[consent]', '1', true ] );
        expect( container.querySelector( '.wplus-form-field__check-text a' )!.getAttribute( 'href' ) ).toBe( '/privacy/' );
        fireEvent.click( box );
        expect( ticked ).toHaveBeenCalledWith( true );
    } );
} );

describe( 'files', () => {
    // An uploader that keeps each file a moment, as the app's route would, or refuses one in its own words.
    const uploader: ChatUploader = ( file, progress ) => new Promise( ( resolve, reject ) => {
        progress( 0.5 );
        setTimeout( () => ( file.name.endsWith( '.exe' ) ? reject( new Error( 'parcel.exe cannot be sent.' ) ) : resolve( { id: 'f1', url: '/files/1', name: file.name, type: file.type, size: file.size } ) ), 5 );
    } );

    function Photos( { help }: { help?: string } ) {
        const files = useStagedFiles( uploader, { maxFiles: 2 } );
        return <FilesField id="files" name="lsf_files_files[]" label="Photos or files" help={ help } files={ files } accept=".png,.jpg" />;
    }

    it( 'draws the box to choose them from or drop them on, the input in the layout and named for its label', () => {
        const { container } = render( <Photos help="Pictures and documents, up to 5, 10 MB each." /> );
        const input = container.querySelector<HTMLInputElement>( 'input[type="file"]' )!;
        expect( container.querySelector( '.wplus-form-field__label' )!.id ).toBe( 'files-label' );
        expect( input.getAttribute( 'aria-labelledby' ) ).toBe( 'files-label' );
        expect( input.className ).toBe( 'wplus-attachments-input wplus-form-field__file' );
        expect( [ input.multiple, input.accept, input.name ] ).toEqual( [ true, '.png,.jpg', 'lsf_files_files[]' ] );
        expect( container.querySelector( 'label.wplus-form-field__choose' )!.getAttribute( 'for' ) ).toBe( 'files' );
        expect( container.querySelector( '.wplus-form-field__drop-text' )!.textContent ).toBe( 'Choose files or drop them here' + 'Pictures and documents, up to 5, 10 MB each.' );
        expect( container.querySelector( '.wplus-form-field__drop-icon' ) ).not.toBeNull();
        expect( container.querySelector( '.wplus-staged-files' ) ).toBeNull();
    } );

    it( 'stages each file picked as the chat does: going up, then ready, or refused in the words of the app', async () => {
        const { container } = render( <Photos /> );
        const input = container.querySelector<HTMLInputElement>( 'input[type="file"]' )!;
        const label = new File( [ 'x' ], 'parcel-label.png', { type: 'image/png' } );
        const bad = new File( [ 'x' ], 'parcel.exe', { type: 'application/octet-stream' } );
        await act( async () => {
            fireEvent.change( input, { target: { files: [ label, bad ] } } );
        } );
        const chips = () => Array.from( container.querySelectorAll( '.wplus-staged-chip' ) );
        expect( chips().map( ( chip ) => chip.getAttribute( 'data-status' ) ) ).toEqual( [ 'uploading', 'uploading' ] );
        expect( chips()[ 0 ]!.querySelector( '.wplus-staged-chip__status' )!.textContent ).toBe( 'Uploading… 50%' );
        await act( async () => {
            await new Promise( ( resolve ) => setTimeout( resolve, 20 ) );
        } );
        expect( chips().map( ( chip ) => chip.getAttribute( 'data-status' ) ) ).toEqual( [ 'done', 'error' ] );
        expect( chips()[ 1 ]!.querySelector( '.wplus-staged-chip__status' )!.textContent ).toBe( 'parcel.exe cannot be sent.' );
        expect( input.value ).toBe( '' );

        // Removed: gone from under the box.
        await act( async () => {
            fireEvent.click( chips()[ 1 ]!.querySelector( '.wplus-staged-chip__remove' )! );
        } );
        expect( chips().map( ( chip ) => chip.querySelector( '.wplus-staged-chip__name' )!.textContent ) ).toEqual( [ 'parcel-label.png' ] );
    } );

    it( 'shows the drop strip over the box while files are dragged over it, and takes them dropped', async () => {
        const { container } = render( <Photos /> );
        const drop = container.querySelector( '.wplus-form-field__drop' )!;
        const files = [ new File( [ 'x' ], 'tracking.png', { type: 'image/png' } ) ];
        const transfer = { types: [ 'Files' ], files, dropEffect: 'none' };
        fireEvent.dragEnter( drop, { dataTransfer: transfer } );
        expect( drop.querySelector( '.wplus-attachments-dropzone' )!.hasAttribute( 'data-over' ) ).toBe( true );
        await act( async () => {
            fireEvent.drop( drop, { dataTransfer: transfer } );
        } );
        expect( drop.querySelector( '.wplus-attachments-dropzone' ) ).toBeNull();
        expect( container.querySelector( '.wplus-staged-chip__name' )!.textContent ).toBe( 'tracking.png' );
    } );
} );
