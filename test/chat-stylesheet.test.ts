// @vitest-environment node
// The chat's stylesheet as styles/chat/*.scss compiles: what a jsdom render cannot see of it.
import { expect, it } from 'vitest';
import { compileFile, compilePart } from '../styles/compile.mjs';

const attachments = await compileFile( 'chat/_attachments.scss' );
const messages = await compileFile( 'chat/_messages.scss' );
const composer = await compilePart( 'chat/composer' );

// A rule's declarations, by its exact selector.
const rule = ( css: string, selector: string ) => {
    const at = css.indexOf( '\n' + selector + ' {' );
    return at < 0 ? null : css.slice( css.indexOf( '{', at ) + 1, css.indexOf( '}', at ) );
};

it( 'lets a refused file say why in full, wrapping under its name, where a file on its way keeps to one line', () => {
    // "roastery-tour.pdf is larger than 10 MB" was cut to "roastery-tour.pd…" in a 180px chip.
    const refused = rule( attachments, '.wplus-staged-chip[data-status=error] .wplus-staged-chip__status' )!;
    expect( refused, 'the rule of a refused chip' ).not.toBeNull();
    expect( refused ).toContain( 'white-space: normal;' );
    expect( refused ).toContain( 'overflow-wrap: anywhere;' );
    expect( rule( attachments, '.wplus-staged-chip__status' ) ).toContain( 'white-space: nowrap;' );
} );

it( 'reads a message and its time in the direction of their own words, in a chat of the other direction', () => {
    // Not a text holding the inline meta's spacer (Better Messages' bubbles), whose pinned copy keeps the chat's side.
    const own = rule( messages, '.wplus-msg-bubble__text:not(:has(> [data-variant=spacer])),\n.wplus-msg-meta__time' )!;
    expect( own, 'the rule of the text and the time' ).not.toBeNull();
    expect( own ).toContain( 'unicode-bidi: plaintext;' );
    expect( messages ).not.toContain( '\n.wplus-msg-bubble__text,\n' );
} );

it( 'shows the composer\'s placeholder by data-empty, never by an :empty the field could match', () => {
    // An :empty on the field had Chromium restyle the whole of a page with :empty inside a :has() at every key typed:
    // 18 ms a key on www.wordplus.org's Messages page (src/inc/hooks/empty-mark.ts).
    expect( composer ).not.toContain( ':empty' );
    expect( rule( composer, '.wplus-composer .wplus-editor-content[data-empty]::before' ) ).toContain( 'content: attr(placeholder);' );
} );
