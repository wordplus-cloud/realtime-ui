import { describe, expect, it } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vectors from '../../src/components/forms/vectors.json';
import {
    ANSWER_ERRORS, DEFINITION_ERRORS, DEFINITION_WARNINGS, KINDS, LIMITS, TESTS, checkAnswer, checkAnswers, checkDefinition, evaluate,
    nextPage, pageOfField, pagesOf, sentAnswers, visible, withDefaults,
    type FormAnswers, type FormCondition, type FormDefinition, type FormField,
} from '../../src/components/forms/core.ts';

// The cases every implementation of the forms rules passes (vectors.json): the WordPlus SDK's PHP runs the same file.

const FORMS = vectors.forms as unknown as Record<string, FormDefinition>;
const formOf = ( form: unknown ): FormDefinition => ( typeof form === 'string' ? FORMS[ form ] : form as FormDefinition );
type Case = Record<string, unknown> & { name: string };
const cases = ( list: unknown ) => ( list as Case[] ).map( ( c ) => [ c.name, c ] as const );

describe( 'forms: the shared cases', () => {
    it( 'has the limits, kinds and tests the vectors name', () => {
        expect( LIMITS ).toEqual( vectors.constants.limits );
        expect( [ ...KINDS ] ).toEqual( vectors.constants.kinds );
        expect( [ ...TESTS ] ).toEqual( vectors.constants.tests );
    } );

    it.each( cases( vectors.evaluate ) )( 'evaluate: %s', ( _name, c ) => {
        expect( evaluate( c.condition as FormCondition | null, c.answers as FormAnswers, formOf( c.form ) ) ).toBe( c.expect );
    } );

    it.each( cases( vectors.visible ) )( 'visible: %s', ( _name, c ) => {
        expect( visible( formOf( c.form ), c.answers as FormAnswers ) ).toEqual( c.expect );
    } );

    it.each( cases( vectors.nextPage ) )( 'nextPage: %s', ( _name, c ) => {
        expect( nextPage( formOf( c.form ), c.page as string, c.answers as FormAnswers ) ).toBe( c.expect );
    } );

    it.each( cases( vectors.checkAnswer ) )( 'checkAnswer: %s', ( _name, c ) => {
        expect( checkAnswer( c.field as FormField, c.value ) ).toBe( c.expect );
    } );

    it.each( cases( vectors.checkAnswers ) )( 'checkAnswers: %s', ( _name, c ) => {
        expect( checkAnswers( formOf( c.form ), c.answers as FormAnswers, c.page as string | undefined ) ).toEqual( c.expect );
    } );

    it.each( cases( vectors.sentAnswers ) )( 'sentAnswers: %s', ( _name, c ) => {
        expect( sentAnswers( formOf( c.form ), c.answers as FormAnswers ) ).toEqual( c.expect );
    } );

    it.each( cases( vectors.checkDefinition ) )( 'checkDefinition: %s', ( _name, c ) => {
        expect( checkDefinition( formOf( c.form ), ( c.kinds as string[] | undefined ) ?? [] ) ).toEqual( c.expect );
    } );

    it( 'has a case for every error key it can give', () => {
        const text = JSON.stringify( vectors );
        const untested = [ ...ANSWER_ERRORS, ...DEFINITION_ERRORS, ...DEFINITION_WARNINGS ].filter( ( key ) => ! text.includes( `"${ key }"` ) );
        expect( untested ).toEqual( [] );
    } );
} );

describe( 'forms: beyond the shared cases', () => {
    it( 'reads a field whole from its id and kind', () => {
        const field = withDefaults( { id: 'a', kind: 'text' } );
        expect( field.checks.most ).toBe( 5 );
        expect( field.width ).toBe( 'full' );
        expect( field.shown ).toBe( 'buttons' );
        expect( field.default ).toEqual( { from: '', value: '', none: '' } );
        expect( field.other ).toBe( false );
    } );

    it( 'takes an answer that is no option only where the field asks Other', () => {
        const options = [ { value: 'a', label: 'A' } ];
        expect( checkAnswer( { id: 'o', kind: 'one', options, other: true }, 'words' ) ).toBeNull();
        expect( checkAnswer( { id: 'o', kind: 'one', options }, 'words' ) ).toBe( 'option' );
        expect( checkAnswer( { id: 'o', kind: 'many', options, other: true }, [ 'words' ] ) ).toBe( 'option' );
    } );

    it( 'reads a definition changed in place again', () => {
        const form: FormDefinition = { fields: [ { id: 'a', kind: 'text' } ] };
        expect( visible( form, {} ).fields ).toEqual( [ 'a' ] );
        form.fields!.push( { id: 'b', kind: 'text' } );
        expect( visible( form, {} ).fields ).toEqual( [ 'a', 'b' ] );
    } );

    it( 'names the pages and the page of each field', () => {
        const form = FORMS.opening;
        expect( pagesOf( form ).map( ( page ) => [ page.id, page.name, page.fields.map( ( field ) => field.id ) ] ) ).toEqual( [ [ '', '', [ 'topic' ] ], [ 'p2', 'Contact', [ 'email' ] ] ] );
        expect( [ pageOfField( form, 'topic' ), pageOfField( form, 'email' ), pageOfField( form, 'p2' ), pageOfField( form, 'gone' ) ] ).toEqual( [ '', 'p2', 'p2', null ] );
    } );

    it( 'reads nothing of Object itself', () => {
        expect( checkAnswer( { id: 'a', kind: 'text', checks: { shape: 'constructor' } }, 'x' ) ).toBe( null );
        expect( evaluate( { all: [ { field: 'constructor', test: 'filled' } ] }, {}, { fields: [] } ) ).toBe( false );
        expect( evaluate( { all: [ { field: 'a', test: 'filled' } ] }, Object.create( { a: 'inherited' } ), { fields: [ { id: 'a', kind: 'text' } ] } ) ).toBe( false );
    } );

    it( 'tests a pattern on a long answer quickly, a slow one refused', () => {
        const started = Date.now();
        for ( const pattern of [ '(a|aa)+', '(a+)+', '((a*))*', '(a{1,3})+' ] ) {
            expect( checkAnswer( { id: 'a', kind: 'paragraph', checks: { shape: 'custom', pattern } }, 'a'.repeat( 999 ) + '!' ) ).toBe( null );
        }
        expect( Date.now() - started ).toBeLessThan( 1000 );
    } );

    it( 'bundles with nothing but itself', async () => {
        const { build } = await import( 'esbuild' );
        const src = join( dirname( fileURLToPath( import.meta.url ) ), '..', '..', 'src' );
        const result = await build( { entryPoints: [ join( src, 'components/forms/core.ts' ) ], bundle: true, write: false, format: 'esm', minify: true, metafile: true, logLevel: 'error' } );
        expect( Object.keys( result.metafile.inputs ).map( ( input ) => input.replace( /^.*?src\//, 'src/' ) ) ).toEqual( [ 'src/components/forms/core.ts' ] );
    } );
} );
