// @vitest-environment node
// The call screens' stylesheet as styles/calls/_call-stage.scss compiles: what a jsdom render cannot see of it.
import { expect, it } from 'vitest';
import { compileFile } from '../../styles/compile.mjs';

const css = await compileFile( 'calls/_call-stage.scss' );

// A rule's declarations, by its exact selector.
const rule = ( selector: string ) => {
    const at = css.indexOf( '\n' + selector + ' {' );
    return at < 0 ? null : css.slice( css.indexOf( '{', at ) + 1, css.indexOf( '}', at ) );
};
const DEVICES = '.wplus-call-wrap .wplus-call-devices ';

it( 'keeps each Effect Settings slider\'s ends by its own track, nearer it than the next slider\'s name, in a theme with tall inputs', () => {
    // BuddyX's `input[type="range"] { padding: 10px; min-height: 38px }` and its 1.75 line height made the 18 pixel
    // slider 38 tall: its ends stood 21 pixels below the track's middle and 10 above the next name (measured in
    // Chromium with a site's theme rules). Now 11 and 14.
    const range = rule( DEVICES + '.wplus-call-tune-row > input[type=range]' )!;
    expect( range ).toContain( 'height: 18px;' );
    expect( range, 'a theme\'s least height for inputs stretches the slider' ).toContain( 'min-height: 0;' );
    expect( range ).toContain( 'padding: 0;' );
    expect( rule( DEVICES + '.wplus-call-tune-row' ) ).toContain( 'gap: 2px;' );
    expect( rule( DEVICES + '.wplus-call-tune-sliders' ) ).toContain( 'gap: 14px;' );
    expect( rule( DEVICES + '.wplus-call-tune-name' ), 'a theme\'s line height spreads the name from its track' ).toContain( 'line-height: 16px;' );
    expect( rule( DEVICES + '.wplus-call-tune-ends' ), 'a theme\'s line height spreads the ends from their track' ).toContain( 'line-height: 14px;' );
} );

it( 'gives a group video tile the gutter the grid cuts its cells to pictures with, 4 pixels a side (TILE_GUTTER)', () => {
    // group-video-grid.tsx cuts a cell to its picture and the gutter round it, so the picture fills what is inside.
    const tile = rule( '.wplus-call-wrap.wplus-call-wrap-group .wplus-group-call-input-video' )!;
    expect( tile ).toContain( 'box-sizing: border-box;' );
    expect( tile ).toContain( 'padding: 4px;' );
} );

it( 'leaves the picture of a face drawn as letters over its letters on the 1:1 call screen, and sizes a plain picture as before', () => {
    // The ringing and the connected 1:1 screens draw the other person's face 100px in .wplus-call-animation. A face of
    // letters (AvatarFace's `letters`) has its picture absolute over them (presence/_presence.scss): the stage's rule
    // for pictures made it static, so it stood beside the letters in the circle and pushed them to its edge (Live
    // Support's visitor panel, 2026-11-17). Every rule of the stage that places a picture there leaves that one alone.
    const ANIMATION = '.wplus-call-wrap .wplus-video-container .wplus-call-animation ';
    const placing = [ ...css.matchAll( /^([^{}\n]*\.wplus-call-animation[^{}\n]*\bimg\b[^{}\n]*) \{([^}]*)\}/gm ) ]
        .filter( ( [ , , body ] ) => /\b(position|width|height|display):/.test( body ) )
        .map( ( [ , selector ] ) => selector );
    expect( placing.length ).toBeGreaterThan( 0 );
    for( const selector of placing ){
        for( const each of selector.split( ',' ) ) expect( each, each ).toContain( ':not(.wplus-avatar-letters__picture)' );
    }
    // A plain picture (Better Messages' faces, and a face without letters) still fills the 100px circle, static.
    const plain = rule( ANIMATION + 'img:not(.wplus-avatar-letters__picture)' )!;
    expect( plain ).toContain( 'position: static;' );
    expect( plain ).toContain( 'width: 100px;' );
    expect( plain ).toContain( 'height: 100px;' );
} );

it( 'leaves a reaction drawn as an image on a group audio avatar at its own size, not the avatar\'s', () => {
    // The mark of a reaction is inside the avatar there, so the avatar's rule for pictures sized the emoji 40px too, over
    // the mark's own 16, and the 28px mark squeezed it to 26 by 40.
    // Every rule for the pictures of that avatar passes the mark by.
    const AVATAR = '.wplus-call-wrap.wplus-group-audio-call-container .wplus-group-call-input-audio-inner .wplus-caller-info .wplus-info-avatar';
    const pictures = [ ...css.matchAll( /^([^{}]*?\.wplus-info-avatar[^{}]*?) \{/gm ) ]
        .flatMap( ( [ , selector ] ) => selector.split( ',' ).map( ( one ) => one.trim() ) )
        .filter( ( one ) => /\.wplus-info-avatar\b.*\bimg\b/.test( one ) && ! one.includes( '.wplus-tile-reaction img' ) );
    expect( pictures.length ).toBeGreaterThan( 0 );
    for( const one of pictures ) expect( one, one ).toMatch( /\.wplus-info-avatar > (img|:not\(\.wplus-tile-reaction\) img)(:not\(#\\9 \))?$/ );
    // The face's picture is still 40px, and the emoji 16.
    const face = rule( AVATAR + ' > img,\n' + AVATAR + ' > :not(.wplus-tile-reaction) img' )!;
    expect( face ).toContain( 'width: 40px;' );
    expect( face ).toContain( 'height: 40px;' );
    const emoji = rule( '.wplus-call-wrap .wplus-group-call-input-audio .wplus-info-avatar .wplus-tile-reaction img' )!;
    expect( emoji ).toContain( 'width: 16px;' );
    expect( emoji ).toContain( 'height: 16px;' );
} );

it( 'draws an emoji of the reactions row as large as its images, whatever a host resets its buttons to', () => {
    // Better Messages resets every button of its messenger with `body .bm-wrap button { font: inherit !important }`, which
    // made an emoji drawn as text the 13px of the row around it, half its images' 28 (Better Messages 3.3.5's review,
    // 2026-12-14, measured in Chromium). The size is important and outranks such a reset by its id.
    const text = rule( '.wplus-call-wrap .wplus-call-reaction:not(#\\9 )' )!;
    expect( text, 'no size of its own for a text emoji' ).not.toBeNull();
    expect( text ).toContain( 'font-size: 28px !important;' );
    expect( text ).toContain( 'line-height: 1 !important;' );
    expect( rule( '.wplus-call-wrap .wplus-call-reaction img' ) ).toContain( 'width: 28px;' );
} );

it( 'keeps REC in the others\' pill of a recording on a computer on a narrow bar, where the site\'s own pill drops it', () => {
    // On a bar under 600 pixels the site's REC pill keeps its dot and time and drops the word. The others' pill of a
    // recording on a computer has a name and no time: without the word it said nothing of a recording (a call between
    // two read "● Alex Novak", Better Messages 3.3.5's review, 2026-12-14).
    expect( css ).toMatch( /@container \(max-width: 599px\) \{\s*\.wplus-call-wrap \.wplus-call-rec-label,\s*\.wplus-call-wrap \.wplus-call-rec-stop-word \{\s*display: none;/ );
    expect( css ).toMatch( /@container \(max-width: 599px\) \{[^@]*\.wplus-call-wrap \.wplus-call-rec-pill--others \.wplus-call-rec-label \{\s*display: inline;/ );
} );
