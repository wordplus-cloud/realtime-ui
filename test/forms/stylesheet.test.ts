// @vitest-environment node
// The forms' stylesheet as styles/forms/*.scss compiles, and their words as the package's translator gives them.
import { expect, it } from 'vitest';
import { compilePart } from '../../styles/compile.mjs';
import { addLanguages, translator } from '../../src/inc/translations.ts';
import { addFormLanguages } from '../../src/inc/form-languages.ts';

it( 'compiles the forms with the chat\'s fields, and lays the cells out by the width of the form itself', async () => {
    const css = await compilePart( 'forms/forms' );
    expect( css ).toContain( '.wplus-form-field__control' );
    expect( css ).toContain( 'container-type: inline-size;' );
    expect( css ).toMatch( /@container \(max-width: 599px\) \{\s*\.wplus-form__cell\.is-half,\s*\.wplus-form__cell\.is-third \{\s*grid-column: span 6;/ );
    expect( css ).toContain( 'var(--wplus-form-field-accent, rgba(var(--wplus-color-accent), 1))' );
    expect( css ).toContain( '.wplus-form__button:not(#\\9 )' );
    // A form's stylesheet alone keeps a field of files' own input out of sight, as the chat's does its picker.
    expect( css ).toMatch( /\.wplus-form-field__file:not\(#\\9 \) \{[^}]*opacity: 0;/ );
    // Other's line shows while Other is picked, and the pages and labels follow the form's classes.
    expect( css ).toMatch( /\.wplus-form-field__input\[value=("?)__other\1\]:checked/ );
    expect( css ).toContain( '.wplus-form--no-back .wplus-form__button.is-second' );
    expect( css ).toContain( '.wplus-form--bar .wplus-form-steps__bars' );
    expect( css ).toContain( '.wplus-form--inside' );
} );

it( 'compiles the hosted forms with neither the tokens nor the armor', async () => {
    const css = await compilePart( 'forms/forms-hosted' );
    expect( css ).toContain( '.wplus-form__grid' );
    expect( css ).not.toContain( '--wplus-color-' );
    expect( css ).not.toContain( ':not(#\\9' );
} );

it( 'translates the forms\' words in the shared domain, beside what the domain had', () => {
    addLanguages( 'bp-better-messages', { de: { 'Test\u0004Kept': 'Behalten' } } );
    addFormLanguages();
    const de = translator( 'de' );
    expect( de.translate( 'Next', 'Form: the button to the next page', 'bp-better-messages' ) ).toBe( 'Weiter' );
    expect( de.translate( 'Kept', 'Test', 'bp-better-messages' ) ).toBe( 'Behalten' );
    expect( de.translatePlural( '%d answer needs a look before sending', '%d answers need a look before sending', 2, 'Form errors: their summary', 'bp-better-messages' ) )
        .toBe( '%d Antworten müssen vor dem Senden geprüft werden' );
    expect( translator( 'pl' ).translatePlural( 'Write at least %d character', 'Write at least %d characters', 5, 'Form error', 'bp-better-messages' ) ).toBe( 'Wpisz co najmniej %d znaków' );
    // The shared words of the domain still come from the shared files.
    expect( de.translate( '(optional)', 'Form field', 'bp-better-messages' ) ).toBe( '(optional)' );
} );
