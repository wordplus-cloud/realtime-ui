// @vitest-environment node
// The streams' stylesheet as styles/streams/_streams.scss compiles: what a jsdom render cannot see of it.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileFile } from '../../styles/compile.mjs';

const css = await compileFile( 'streams/_streams.scss' );

// What every rule of the streams starts with, so it outranks a theme's by two classes.
const SCOPE = ':root:root ';

// A rule's declarations, by its exact selector (without the scope), outside or inside an at-rule.
const rule = ( selector: string ) => {
    const at = css.search( new RegExp( '\\n\\s*' + ( SCOPE + selector ).replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) + ' \\{' ) );
    return at < 0 ? null : css.slice( css.indexOf( '{', at ) + 1, css.indexOf( '}', at ) );
};

// Every selector of every style rule, whatever at-rules hold it.
const selectors = () => {
    const found: string[] = [];
    css.replace( /(^|[{};])\s*([^{};@]+?)\s*\{/g, ( match, before, list: string ) => {
        if( ! /^(from|to|[\d.]+%)$/.test( list ) ) found.push( ...list.split( /,(?![^(]*\))/ ).map( ( s ) => s.trim() ) );
        return match;
    } );
    return found;
};

it( 'outranks a theme\'s reset by two classes in every rule, whatever order the stylesheets load in', () => {
    // A theme's `[type="button"], button { display: inline-block; padding: .5rem 1rem; border-radius: 3px }`, as strong
    // as one class and loaded after this stylesheet (a cache plugin had combined it first), put a button's icon over its
    // words and gave it the theme's corners and colours.
    const all = selectors();
    expect( all.length ).toBeGreaterThan( 500 );
    const outside = all.filter( ( s ) => ! s.startsWith( SCOPE ) );
    // Only the custom properties stay at one class, so a site still sets them with one.
    expect( outside ).toEqual( [ '.wplus-live-stream-theme', '.wplus-live-stream-theme--dark', '.wplus-live-stream-theme--auto' ] );
    for( const s of outside ) expect( css.slice( css.indexOf( s + ' {' ) ).split( '}' )[0] ).not.toMatch( /\n\s+(?!--|color-scheme)[a-z-]+:/ );
    // Nowhere the scope in the middle of a selector, where it would match nothing.
    expect( all.filter( ( s ) => s.indexOf( SCOPE.trim(), 1 ) > 0 ) ).toEqual( [] );
} );

it( 'starts the streams\' own buttons and fields from the browser\'s style, and leaves a Better Messages room\'s alone', () => {
    // What their rules do not say (the theme's transition, user-select and nowrap) is not the theme's either.
    expect( rule( '[class*=wplus-live-stream-]:where(button, input, select, textarea)' ) ).toContain( 'all: revert;' );
    // First, so the streams' own rules of a class, as strong and later, say what they say.
    expect( css.indexOf( 'all: revert;' ) ).toBeLessThan( css.indexOf( SCOPE + '.wplus-live-stream-button {' ) );
} );

it( 'hides an element of the streams with the hidden attribute, which the reset to the browser\'s style undid', () => {
    // The studio's file input for pictures of the host is `hidden`: after `all: revert`, a page showed it as "Choose File".
    expect( rule( '[class*=wplus-live-stream-][hidden]' ) ).toContain( 'display: none;' );
    expect( css.indexOf( SCOPE + '[class*=wplus-live-stream-][hidden]' ) ).toBeGreaterThan( css.indexOf( 'all: revert;' ) );
} );

it( 'gives a Better Messages room\'s field in the stream 16px on a touch screen, on the page and over the picture', () => {
    // Safari on an iPhone zooms the page into a field under 16px: Better Messages draws it at 15px, over the picture 14px.
    const touch = css.split( '@media (hover: none) and (pointer: coarse)' ).slice( 1 ).map( ( b ) => b.slice( 0, b.indexOf( '}\n}' ) + 3 ) );
    expect( touch.some( ( b ) => b.includes( SCOPE + '.wplus-live-stream-bm-room .wplus-editor-content:not(#\\9 )' ) && b.includes( 'font-size: 16px;' ) ) ).toBe( true );
    expect( touch.some( ( b ) => b.includes( '.wplus-live-stream-theme--full .wplus-live-stream-bm-room .wplus-editor-content' ) && b.includes( 'font-size: 16px;' ) ) ).toBe( true );
} );

it( 'keeps an upright picture at its cap with the chat joined to it or over it, as beside or under it', () => {
    // Joined, as wide as its column, it was 1000 by 1778 on a computer; over it on the page, 1340 by 2382.
    const cap = 'width: min(100%, min(80vh, 780px) * 9 / 16);';
    expect( rule( '.wplus-live-stream-theme--upright .wplus-live-stream-stage' ) ).toContain( cap );
    const joined = '.wplus-live-stream-theme--chat-attached.wplus-live-stream-theme--upright:not(.wplus-live-stream-theme--full) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-stage';
    expect( rule( joined ) ).toContain( cap );
    expect( rule( joined ) ).toContain( 'justify-self: end;' );
    // After the joined layout's own width (100%), which it outranks by the upright class.
    expect( css.indexOf( SCOPE + joined ) ).toBeGreaterThan( css.indexOf( SCOPE + '.wplus-live-stream-theme--chat-attached:not(.wplus-live-stream-theme--full) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-stage' ) );
    const over = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture:not(.wplus-live-stream-theme--full).wplus-live-stream-theme--upright .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
    expect( rule( over + ' .wplus-live-stream-stage' ) ).toContain( 'justify-self: center;' );
    expect( rule( over + ' .wplus-live-stream-app__side' ) ).toContain( 'width: min(420px, 100%, min(80vh, 780px) * 9 / 16);' );
} );

it( 'draws a tile black under its picture, and grey only where it shows a person without one', () => {
    // A phone held sideways in full screen paints the strips by its notch in the colour of what it finds at the edge.
    // Passing over the picture, whose own black it does not take, it took the tile's grey beside the picture's black bars.
    expect( rule( '.wplus-live-stream-tile' ) ).toContain( 'background: #1b1d21;' );
    expect( rule( '.wplus-live-stream-tile:has(> .wplus-live-stream-video)' ) ).toContain( 'background: #000;' );
    expect( rule( '.wplus-live-stream-video' ) ).toContain( 'background: #000;' );
} );

it( 'keeps the effects\' tiles, their cross and their settings line in their own colours in a theme\'s hovered and focused buttons', () => {
    // A theme's `button:hover, button:focus { background-color: #1175e9; color: #fff }`, a class and an element at most,
    // gave the tiles its blue. Their own rule, three classes with the scope, outranks it in every state.
    for( const [ name, color, background ] of [
        [ 'effects__pick', 'var(--wplus-live-stream-muted)', 'var(--wplus-live-stream-surface-2)' ],
        [ 'effects__remove', '#fff', 'rgba(0, 0, 0, 0.6)' ],
        [ 'effects__tune-head', 'var(--wplus-live-stream-text)', 'none' ],
    ] ){
        const own = rule( '.wplus-live-stream-' + name );
        expect( own, name ).not.toBeNull();
        expect( own ).toContain( 'color: ' + color + ';' );
        expect( own ).toContain( 'background: ' + background + ';' );
    }
    // Their own hover and choice still outrank it.
    expect( rule( '.wplus-live-stream-effects__pick:hover' ) ).toContain( 'color: var(--wplus-live-stream-text);' );
    expect( rule( '.wplus-live-stream-effects__pick[aria-checked=true]' ) ).toContain( 'color: var(--wplus-live-stream-accent);' );
} );

it( 'lets a screen taller than the picture start at the top and scroll, and drops the countdown\'s clock on a phone', () => {
    // Before a scheduled stream on a phone (412 pixels wide), the words, the countdown and Add to calendar ran out of
    // the 16:9 picture at both edges, centred.
    const screen = rule( '.wplus-live-stream-screen' )!;
    expect( screen ).toContain( 'justify-content: center;' );
    expect( screen ).toContain( 'justify-content: safe center;' );
    expect( screen.indexOf( 'justify-content: center;' ) ).toBeLessThan( screen.indexOf( 'justify-content: safe center;' ) );
    expect( screen ).toContain( 'overflow: hidden auto;' );

    // On a phone its clock goes and its lines draw closer: the words, a countdown of days, when and Add to calendar
    // then fit a 380 by 214 picture, measured in Chromium at 412 pixels wide.
    const narrow = css.slice( css.indexOf( '@container (max-width: 420px)' ) );
    expect( narrow ).toMatch( /:root:root \.wplus-live-stream-screen:has\(\.wplus-live-stream-countdown\) \{\s*gap: 4px;\s*padding: 8px 12px;/ );
    expect( narrow ).toMatch( /:root:root \.wplus-live-stream-screen:has\(\.wplus-live-stream-countdown\) \.wplus-live-stream-countdown \{\s*margin: 0;/ );
    expect( narrow ).toMatch( /:root:root \.wplus-live-stream-screen:has\(\.wplus-live-stream-countdown\) \.wplus-live-stream-screen__icon \{\s*display: none;/ );
} );

it( 'shows the chat field\'s placeholder by data-empty, never by an :empty on the field', () => {
    // An :empty on the field had Chromium restyle the whole of a page with :empty inside a :has() at every key typed
    // (src/inc/hooks/empty-mark.ts).
    expect( selectors().filter( ( selector ) => /chat__editable[^\s>+~]*:empty/.test( selector ) ) ).toEqual( [] );
    expect( rule( '.wplus-live-stream-chat__editable[data-empty]::before' ) ).toContain( 'content: attr(data-placeholder);' );
} );

it( 'draws a Better Messages room over the picture in the full screen in the look of the stream\'s own chat there', () => {
    // The room's own look over a picture read as a messenger laid on the stream: one's own messages on the right in
    // outlined bubbles with their times and ticks, the day and the start of the conversation, a bar of attach, emoji,
    // video and voice buttons across the bottom: it looks like the stream's own chat over the picture instead.
    const ROOM = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture.wplus-live-stream-theme--full .wplus-live-stream-bm-room ';
    const of = ( selector: string ) => {
        const wanted = SCOPE + ROOM + selector + ':not(#\\9 )';
        const found: string[] = [];
        css.replace( /(?<=^|[{};])\s*([^{};@]+?)\s*\{([^{}]*)\}/g, ( match, list: string, body: string ) => {
            if( list.split( /,(?![^(]*\))/ ).map( ( s ) => s.trim() ).includes( wanted ) ) found.push( body );
            return match;
        } );
        return found.join( '\n' );
    };
    for( const hidden of [ '.wplus-day-sep', '.wplus-history-start', '.wplus-msg-meta', '.wplus-composer__attach-wrap', '.wplus-composer__picker ~ .wplus-icon-btn[data-emphasis=none]' ] ){
        expect( of( hidden ), hidden ).toMatch( /display: none;/ );
    }
    // No "Say hi" in an empty room, which stood dim under the fade: the field alone,
    // as the stream's own chat over the picture has it.
    expect( of( '.wplus-empty-thread' ) ).toMatch( /display: none;/ );
    expect( rule( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app__side > .wplus-live-stream-chat .wplus-live-stream-chat__empty' ) ).toContain( 'display: none;' );
    // Every message on the left, one's own too, a small avatar beside the name and the words.
    expect( of( '.wplus-msg-stack' ) ).toMatch( /flex-direction: row;/ );
    expect( of( '.wplus-msg-stack__bubbles' ) ).toMatch( /align-items: flex-start;/ );
    expect( of( '.wplus-msg-stack__avatar' ) ).toMatch( /width: 26px;/ );
    // The face at 26px too, over Better Messages' own size in its style attribute (32px), which ran out of the column
    // into the gap, the words almost on it.
    for( const face of [ '.wplus-msg-stack__avatar .wplus-avatar-wrap', '.wplus-msg-stack__avatar .wplus-avatar' ] ){
        expect( of( face ), face ).toMatch( /--wplus-avatar-size: 26px !important;[^]*width: 26px !important;[^]*height: 26px !important;/ );
    }
    expect( of( '.wplus-msg-stack' ) ).toMatch( /gap: 8px;/ );
    // No bubble: the words on the picture.
    expect( of( '.wplus-msg-bubble' ) ).toMatch( /padding: 0;[^]*background: none;/ );
    // The newest just above the field, not the room's short conversation kept at the top.
    expect( of( '.wplus-msg-day' ) ).toMatch( /margin-bottom: 0;/ );
    // The send button stays, the voice button where it comes while the field is empty: only the attach and the video
    // message go, and nothing keyed on what is typed, which would restyle the room at every key.
    expect( of( '.wplus-icon-btn' ) ).toBe( '' );
    expect( selectors().filter( ( s ) => s.includes( '.wplus-live-stream-bm-room' ) && /:has\([^)]*(data-empty|:empty)/.test( s ) ) ).toEqual( [] );
} );

it( 'puts a Better Messages room\'s message actions over the picture at the end of the line, and its gate and guest line on the picture', () => {
    // Beside the words of a message without a bubble, the round reaction button stood over the end of a short one, and an
    // own message's strip opened out of the column's left edge, its star alone left on the column.
    const ROOM = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture.wplus-live-stream-theme--full .wplus-live-stream-bm-room ';
    const of = ( selector: string ) => {
        const wanted = SCOPE + ROOM + selector + ':not(#\\9 )';
        const found: string[] = [];
        css.replace( /(?<=^|[{};])\s*([^{};@]+?)\s*\{([^{}]*)\}/g, ( match, list: string, body: string ) => {
            if( list.split( /,(?![^(]*\))/ ).map( ( s ) => s.trim() ).includes( wanted ) ) found.push( body );
            return match;
        } );
        return found.join( '\n' );
    };
    // The message's parts the line's width, so its end is the column's whoever wrote it.
    for( const part of [ '.wplus-msg-body', '.wplus-msg-main', '.wplus-msg-main > .wplus-msg-bubble' ] ) expect( of( part ), part ).toContain( 'width: 100%;' );
    // The actions at the end of the first line, in one order for every message, the round reaction button after them.
    const strip = of( '.wplus-msg-stack .wplus-msg-body .wplus-hover-actions' );
    expect( strip ).toMatch( /top: -4px;[^]*right: 30px;[^]*left: auto;[^]*flex-direction: row;/ );
    expect( strip ).toContain( 'transform: none;' );
    expect( of( '.wplus-reaction-trigger' ) ).toMatch( /top: -3px;[^]*right: 0;[^]*bottom: auto;[^]*left: auto;/ );
    // On a dark plate while the message is hovered or tapped, so the words under them do not show through.
    expect( of( '.wplus-msg-body:hover .wplus-hover-actions' ) ).toContain( 'background: rgba(0, 0, 0, 0.65);' );
    expect( of( '.wplus-msg-body[data-actions=open] .wplus-hover-actions' ) ).toContain( 'background: rgba(0, 0, 0, 0.65);' );

    // The gate, a guest's own line and a closed field on the picture, not in Better Messages' panel, which stood across
    // the picture in the page's colours.
    for( const part of [ '.wplus-room-gate', '.wplus-guest-info', '.wplus-composer-restricted' ] ) expect( of( part ), part ).toMatch( /border-top: 0;[^]*background: none;[^]*color: #fff;/ );
    // Its plain button in the field's look, over Better Messages' own !important; the main one keeps the accent.
    expect( of( '.wplus-room-gate__btn:not(.wplus-room-gate__btn--primary)' ) ).toMatch( /border-color: rgba\(255, 255, 255, 0.3\) !important;[^]*background: rgba\(0, 0, 0, 0.45\) !important;[^]*color: #fff !important;/ );
    expect( of( '.wplus-room-gate__btn--primary' ) ).toBe( '' );
    expect( of( '.wplus-guest-info .wplus-guest-info-actions a' ) ).toContain( 'color: #fff;' );

    // A deleted message and one the browser cannot read stand as the others, no bubble and no time across the picture.
    for( const part of [ '.wplus-msg-deleted', '.wplus-msg-encrypted', '.wplus-msg-encrypted:hover' ] ) expect( of( part ), part ).toMatch( /padding: 0;[^]*background: none;[^]*color: rgba\(255, 255, 255, 0.7\);/ );
    for( const part of [ '.wplus-msg-deleted__spacer', '.wplus-msg-deleted__time', '.wplus-msg-encrypted__time' ] ) expect( of( part ), part ).toContain( 'display: none;' );
} );

it( 'stands a short conversation of the stream\'s own chat on its field over the picture, not under the fade at the top', () => {
    // Over the picture the list fades out towards its top. Its first messages stood at the top as in any list, so they
    // were faded from the start in the full screen: they come in from the foot instead.
    const CHAT = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app__side > .wplus-live-stream-chat ';
    const list = rule( CHAT + '.wplus-live-stream-chat__list' )!;
    expect( list ).toContain( 'display: flex;' );
    expect( list ).toContain( 'flex-direction: column;' );
    // The fade is the room's, where the list stands, so a short list is not faded by its own height.
    expect( rule( CHAT + '.wplus-live-stream-chat__body' ) ).toContain( 'mask-image: linear-gradient(to bottom, transparent, #000 38%);' );
    expect( list ).not.toContain( 'mask-image' );
    // As tall as its messages under an auto margin, never justify-content: flex-end, which would leave the oldest messages
    // of a long conversation out of reach above the top.
    expect( list ).toContain( 'flex: 0 1 auto;' );
    expect( list ).toContain( 'margin-top: auto;' );
    expect( rule( CHAT + '.wplus-live-stream-chat__list > *' ) ).toContain( 'flex-shrink: 0;' );
    expect( list ).not.toContain( 'flex-end' );
} );

it( 'lets a finger scroll the chat over the picture: the list itself takes it, not only its messages', () => {
    // Safari on an iPhone scrolled nothing in a phone's full screen, where the list took no pointer and its messages did:
    // a drag on a message moved no list. The side over the picture still takes none, so a tap above a short conversation
    // goes to the picture.
    const CHAT = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app__side > .wplus-live-stream-chat ';
    expect( rule( CHAT + '.wplus-live-stream-chat__list' ) ).toContain( 'pointer-events: auto;' );
    expect( rule( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-app__side' ) ).toContain( 'pointer-events: none;' );
} );

it( 'fades no message of a chat that stands below the picture, on the dark under it, the stream\'s own or a room', () => {
    // A wide picture at the top of a phone held upright, the chat under it on black: its top message was dim, a fade into
    // a picture that was not there.
    const BELOW = '.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--chat-below) > .wplus-live-stream-app__side ';
    for( const selector of [ BELOW + '.wplus-live-stream-chat__body', BELOW + '.wplus-live-stream-bm-room .wplus-msg-list:not(#\\9 )' ] ){
        expect( css ).toContain( SCOPE + selector );
    }
    const at = css.indexOf( SCOPE + BELOW + '.wplus-live-stream-chat__body' );
    expect( css.slice( css.indexOf( '{', at ) + 1, css.indexOf( '}', at ) ) ).toContain( 'mask-image: none;' );
    // After the fades it undoes, as strong as them or stronger.
    expect( at ).toBeGreaterThan( css.indexOf( SCOPE + '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app__side > .wplus-live-stream-chat .wplus-live-stream-chat__body' ) );
    expect( at ).toBeGreaterThan( css.lastIndexOf( 'mask-image: linear-gradient' ) );
} );

// The at-rule holding a selector's rule, and that rule's declarations: [the at-rule's prelude, its declarations].
const within = ( selector: string ) => {
    const found: [string, string][] = [];
    const re = /@(media|supports|container)([^{]*)\{/g;
    for( let m = re.exec( css ); m; m = re.exec( css ) ){
        // The at-rule's block, to its matching brace.
        let depth = 1, end = re.lastIndex;
        for( ; end < css.length && depth > 0; end++ ){
            if( css[ end ] === '{' ) depth++;
            else if( css[ end ] === '}' ) depth--;
        }
        const block = css.slice( re.lastIndex, end );
        const at = block.indexOf( SCOPE + selector + ' {' );
        if( at >= 0 ) found.push( [ m[2]!.trim(), block.slice( block.indexOf( '{', at ) + 1, block.indexOf( '}', at ) ) ] );
    }
    return found;
};

it( 'keeps the stage joined to the chat as wide as its column, so the chat never covers the player\'s Full screen', () => {
    // A grid item with a shape (aspect-ratio) sizes from its height: at least 280px tall gave 498px of 16:9 in a column
    // of 437px on a Pixel held sideways, the chat beside it over the player's bar and its Full screen.
    const stage = rule( '.wplus-live-stream-theme--chat-attached:not(.wplus-live-stream-theme--full) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-stage' )!;
    expect( stage ).toContain( 'min-height: 280px;' );
    expect( stage ).toContain( 'width: 100%;' );
    expect( stage ).toContain( 'min-width: 0;' );
} );

it( 'keeps the column of a player joined to its chat out of the way with the chat hidden too, so the picture never blinks', () => {
    // The column's display changed with the chat (contents, then flex) rebuilt the box of everything in it, the
    // picture's too, which Safari showed black until its next frame, at every Hide chat and Show chat on an iPhone.
    const joined = '.wplus-live-stream-theme--chat-attached:not(.wplus-live-stream-theme--full) .wplus-live-stream-app';
    expect( rule( joined + ':not(.wplus-live-stream-app--no-chat) .wplus-live-stream-app__main' ) ).toContain( 'display: contents;' );
    expect( rule( joined + '.wplus-live-stream-app--no-chat > .wplus-live-stream-app__main' ) ).toContain( 'display: contents;' );
    // its parts as the column had them: 12px apart, never wider than the column, an upright picture in the middle
    expect( rule( joined + '.wplus-live-stream-app--no-chat' ) ).toContain( 'row-gap: 12px;' );
    expect( rule( joined + '.wplus-live-stream-app--no-chat > .wplus-live-stream-app__main > *' ) ).toContain( 'min-width: 0;' );
    expect( rule( '.wplus-live-stream-theme--chat-attached.wplus-live-stream-theme--upright:not(.wplus-live-stream-theme--full) .wplus-live-stream-app--no-chat .wplus-live-stream-stage' ) ).toContain( 'justify-self: center;' );
    // the full screen with the chat over the picture, whose column is out of the way while the chat is over it
    const full = '.wplus-live-stream-theme--chat-over.wplus-live-stream-theme--full .wplus-live-stream-app.wplus-live-stream-app--no-chat';
    expect( rule( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-app__main' ) ).toContain( 'display: contents;' );
    expect( rule( full + ' > .wplus-live-stream-app__main' ) ).toContain( 'display: contents;' );
    expect( rule( full ) ).toContain( 'grid-template-rows: minmax(0, 1fr);' );
    // the whole screen whatever the picture's shape, as the column stretched it
    expect( rule( full + ' .wplus-live-stream-stage' ) ).toMatch( /grid-column: 1;[^]*grid-row: 1;[^]*width: 100%;[^]*height: 100%;[^]*aspect-ratio: auto;/ );
} );

it( 'keeps the player on a phone held sideways no taller than the screen, its badge and its bar both in sight', () => {
    const capped = within( '.wplus-live-stream-theme:not(.wplus-live-stream-theme--full):not(.wplus-live-stream-theme--upright) .wplus-live-stream-app__main > .wplus-live-stream-stage' );
    expect( capped.map( ( [ at ] ) => at ) ).toEqual( [ '(orientation: landscape) and (max-height: 500px)' ] );
    // As wide as its column, the picture inside it at its shape, and the small viewport's height where the browser
    // knows it, so the browser's own bars do not hide the foot of the player.
    expect( capped[0]![1] ).toMatch( /width: 100%;[^]*max-height: 100vh;[^]*max-height: 100svh;/ );
    // The viewer's player alone: as wide as its column, it made the studio's picture, which is as wide as fits the
    // height it has, 278px tall in its 240px over the host's buttons on a Pixel 7 held sideways.
    const landscape = css.slice( css.indexOf( '@media (orientation: landscape) and (max-height: 500px)' ) );
    expect( landscape.slice( 0, landscape.indexOf( '}' ) ) ).not.toMatch( /studio-page|bm-stage/ );
} );

it( 'gives the chat\'s field at least 16px on a touch screen, where an iPhone zooms the page into a smaller one', () => {
    expect( rule( '.wplus-live-stream-input' ) ).toContain( 'font-size: 0.95em;' );
    const touch = within( '.wplus-live-stream-input' );
    expect( touch ).toEqual( [ [ '(hover: none) and (pointer: coarse)', expect.stringContaining( 'font-size: max(16px, 0.95em);' ) ] ] );
} );

it( 'makes the player most of a phone\'s screen tall on the page where the site puts the chat over the picture there', () => {
    // Never taller than the screen held sideways; a settings page's preview of a phone names its height.
    const tall = rule( '.wplus-live-stream-theme.wplus-live-stream-theme--phone-over.wplus-live-stream-theme--chat-on-picture:not(.wplus-live-stream-theme--full) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-stage' )!;
    expect( tall ).toContain( 'aspect-ratio: auto;' );
    // Sass writes the calc() inside clamp() without its name, as CSS reads it the same.
    expect( tall ).toContain( 'height: min(var(--wplus-live-stream-phone-height, clamp(420px, 100svh - 96px, 820px)), 100svh);' );
} );

it( 'fills a phone\'s full screen with the stage where the chat is over the picture, whatever the picture\'s shape', () => {
    // An upright picture stood at the screen's left, 237 by 422 on a phone of 390 by 844, as its shape's rules for the full
    // screen (with the chat under it) were a class stronger than the chat over it, and the chat ran out of it over the page.
    const phone = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture.wplus-live-stream-theme--full .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-stage';
    const fill = rule( phone )!;
    for( const declaration of [ 'width: 100%;', 'height: 100%;', 'aspect-ratio: auto;' ] ) expect( fill ).toContain( declaration );
    // Stronger than every rule that sizes a shape's stage in the full screen and could hold there.
    const classes = ( s : string ) => ( s.match( /\.[a-z]/g ) ?? [] ).length;
    const shapes = selectors().map( ( s ) => s.slice( SCOPE.length ) ).filter( ( s ) => /theme--full\b/.test( s ) && /theme--(upright|standard)\b/.test( s )
        && s.endsWith( '.wplus-live-stream-stage' ) && ! /:not\(\.wplus-live-stream-theme--(full|chat-on-picture|phone)\)/.test( s ) );
    expect( shapes.length ).toBeGreaterThan( 0 );
    for( const s of shapes ) expect( classes( s ), s ).toBeLessThan( classes( phone ) );
} );

it( 'on a phone upright with the chat over the picture, keeps each moment\'s screen and Turn sound on above the chat, and the picture at the top', () => {
    const upright = ( part : string ) => within( '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) ' + part );
    expect( upright( '.wplus-live-stream-app__side' ) ).toEqual( [ [ 'wplus-live-stream-shell (max-width: 600px)', expect.stringContaining( 'height: min(58%, 520px);' ) ] ] );
    // The field at the very foot: no strip kept there for the controls.
    expect( upright( '.wplus-live-stream-app__side' )[0]![1] ).toContain( 'margin-bottom: 0;' );
    expect( upright( '.wplus-live-stream-screen' )[0]![1] ).toContain( 'bottom: min(58%, 520px);' );
    // The cover with it in a wide picture's place, not zoomed over the whole stage behind the chat, at the end of a stream
    // as before its start. After an upright picture,
    // which filled the stage, it still fills it.
    expect( within( '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture:not(.wplus-live-stream-theme--upright) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-cover' ) )
        .toEqual( [ [ 'wplus-live-stream-shell (max-width: 600px)', expect.stringContaining( 'bottom: min(58%, 520px);' ) ] ] );
    expect( upright( '.wplus-live-stream-cover' ) ).toEqual( [] );
    // The controls over the picture at its foot, or just above the chat, standing on that line, the field at the very
    // foot.
    const bar = upright( '.wplus-live-stream-bar' )[0]![1];
    expect( bar ).toContain( 'top: min(var(--wplus-live-stream-picture-bottom, 100%), 100% - min(58%, 520px));' );
    expect( bar ).toContain( 'bottom: auto;' );
    expect( bar ).toContain( 'transform: translateY(-100%);' );
    expect( upright( '.wplus-live-stream-bar.wplus-live-stream-bar--hidden' )[0]![1] ).toContain( 'transform: translateY(calc(-100% + 6px));' );
    // Under the chat at the foot where the picture goes on under the chat, an upright one filling the screen, and the chat
    // standing on them while they show, back at the foot as they rest: just above the chat they crossed the middle of the
    // picture, and under the title they stood apart from the chat they serve. Not under a wide picture at the top, whose foot
    // they stay at.
    const under = '.wplus-live-stream-stage--picture:not(.wplus-live-stream-stage--chat-below) > .wplus-live-stream-bar';
    expect( upright( under ) ).toEqual( [ [ 'wplus-live-stream-shell (max-width: 600px)', expect.stringMatching( /top: auto;[^]*bottom: 0;[^]*transform: none;/ ) ] ] );
    expect( upright( under + '.wplus-live-stream-bar--hidden' )[0]![1] ).toContain( 'transform: translateY(6px);' );
    const showing = ':has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--picture:not(.wplus-live-stream-stage--chat-below):not(.wplus-live-stream-stage--idle)) ';
    const phoneApp = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
    expect( within( phoneApp + showing + '> .wplus-live-stream-app__side' ) ).toEqual( [ [ 'wplus-live-stream-shell (max-width: 600px)', expect.stringContaining( 'transform: translateY(-52px);' ) ] ] );
    expect( within( phoneApp + ' > .wplus-live-stream-app__side' )[0]![1] ).toContain( 'transition: transform 0.25s;' );
    // No strip kept for them at the foot while they rest: the side's own place is the foot.
    expect( within( phoneApp + ':has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--picture:not(.wplus-live-stream-stage--chat-below).wplus-live-stream-stage--idle) > .wplus-live-stream-app__side' ) ).toEqual( [] );
    // The picture at the top on a phone held upright whatever the room's shape, the keyboard's too.
    expect( upright( '.wplus-live-stream-video--contain' )[0]![1] ).toContain( 'object-position: 50% 0%;' );
    // Turn sound on in the middle of the picture, clear of the controls at its foot.
    expect( upright( '.wplus-live-stream-unmute' )[0]![1] ).toContain( 'top: calc(min(var(--wplus-live-stream-picture-bottom, 100%), 100% - min(58%, 520px)) / 2);' );
    // A picture shown whole in a tile taller than wide, where the chat is over the picture, at the tile's top.
    expect( within( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-video--contain' ) )
        .toEqual( [ [ '(max-aspect-ratio: 1 / 1)', expect.stringContaining( 'object-position: 50% 0%;' ) ] ] );
} );

it( 'on a phone with the chat over the picture keeps the name and a sharer\'s camera at the picture\'s foot', () => {
    // The muted microphone by the name stood by the field under the chat in a phone's full screen.
    const phone = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) ';
    const foot = 'min(var(--wplus-live-stream-picture-bottom, 100%), 100% - min(58%, 520px))';
    expect( within( phone + '.wplus-live-stream-tiles--n1 > .wplus-live-stream-tile .wplus-live-stream-tile__name' )[0]![1] ).toContain( 'bottom: calc(100% - ' + foot + ' + 8px);' );
    expect( within( phone + '.wplus-live-stream-tiles__corner' )[0]![1] ).toContain( 'bottom: calc(100% - ' + foot + ' + 14px);' );
    // Over a picture going on under the chat, the chat rises 52px onto the controls as they show, and the name, the camera
    // and the reactions above it rise with it.
    const showing = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat):has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--picture:not(.wplus-live-stream-stage--chat-below):not(.wplus-live-stream-stage--idle)) ';
    expect( within( showing + '.wplus-live-stream-tiles--n1 > .wplus-live-stream-tile .wplus-live-stream-tile__name' )[0]![1] ).toContain( 'bottom: calc(100% - ' + foot + ' + 60px);' );
    expect( within( showing + '.wplus-live-stream-tiles__corner' )[0]![1] ).toContain( 'bottom: calc(100% - ' + foot + ' + 66px);' );
    expect( within( showing + '.wplus-live-stream-floating' )[0]![1] ).toContain( 'bottom: calc(100% - ' + foot + ' + 52px);' );
} );

it( 'with the chat over the picture, puts the name on the one picture at its lower right, clear of the chat, and reactions rise from a phone\'s picture foot', () => {
    expect( rule( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-tiles--n1 > .wplus-live-stream-tile .wplus-live-stream-tile__name' ) )
        .toMatch( /left: auto;[^]*right: calc\(var\(--wplus-live-stream-picture-right, 0px\) \+ 8px\);/ );
    const phone = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) ';
    expect( within( phone + '.wplus-live-stream-floating' )[0]![1] ).toContain( 'bottom: calc(100% - min(var(--wplus-live-stream-picture-bottom, 100%), 100% - min(58%, 520px)));' );
} );

it( 'lays a person without a picture over their tile, and leaves a row of who is here in its line', () => {
    // Both have the class wplus-live-stream-person. The tile's rule named no tile, so each row of the chat's list was
    // laid over the last, a column in the middle, its name in the picture's white.
    const tile = rule( '.wplus-live-stream-theme .wplus-live-stream-tile .wplus-live-stream-person' );
    expect( tile ).toContain( 'position: absolute;' );
    expect( tile ).toContain( 'flex-direction: column;' );
    expect( rule( '.wplus-live-stream-theme .wplus-live-stream-person' ) ).toBeNull();
    // Nothing that lays a person out names the class without the tile before it, but the list's own row.
    expect( css.match( /\n[^\n{]*\.wplus-live-stream-person(?![\w-])[^\n{]* \{[^}]*position: absolute;/g ) ).toEqual( [ expect.stringContaining( '.wplus-live-stream-tile .wplus-live-stream-person {' ) ] );

    // And the row names its list, so its hover, the panel's colour, is not laid over a tile.
    const row = rule( '.wplus-live-stream-people__list .wplus-live-stream-person' )!;
    expect( row ).toContain( 'display: flex;' );
    expect( row ).toContain( 'align-items: center;' );
    expect( row ).not.toContain( 'position:' );
    expect( rule( '.wplus-live-stream-person' ) ).toBeNull();
    expect( rule( '.wplus-live-stream-person:hover' ) ).toBeNull();
    expect( rule( '.wplus-live-stream-people__list .wplus-live-stream-person__name' ) ).toContain( 'text-overflow: ellipsis;' );
    expect( rule( '.wplus-live-stream-people__list .wplus-live-stream-person--banned .wplus-live-stream-person__name' ) ).toContain( 'color: var(--wplus-live-stream-muted);' );
    // The list is named once in each of the row's rules.
    expect( css ).not.toMatch( /people__list[^{,]*people__list/ );
    expect( css ).toMatch( /\n:root:root \.wplus-live-stream-people__list \.wplus-live-stream-person:hover,\s*:root:root \.wplus-live-stream-people__list \.wplus-live-stream-person:focus-within \{/ );
    expect( css ).toMatch( /@container \(max-height: 90px\) \{\s*:root:root \.wplus-live-stream-theme \.wplus-live-stream-tile \.wplus-live-stream-person__name \{\s*display: none;/ );
} );

it( 'joins the chat to the player in a ready layout where the site joins them: under the picture in one column, beside it in two', () => {
    // The Live stream block's ready layouts put the chat in a column of its own, 16px from the picture, whatever the site
    // chose for it: a site with the chat joined to the player saw it apart. The rules for the parts inside ask the
    // layout's width by its name, not the width of the part they are in.
    expect( rule( '.wplus-live-stream-layout' ) ).toContain( 'container-name: wplus-live-stream-layout;' );
    const JOINED = '.wplus-live-stream-layout--joined ';
    expect( rule( JOINED + '.wplus-live-stream-layout__grid' ) ).toContain( 'gap: 0;' );
    expect( rule( JOINED + '.wplus-live-stream-layout__main' ) ).toContain( 'display: contents;' );
    // and with the chat away, so nothing around the picture changes its display at Hide chat and Show chat: the parts one
    // under the other 12px apart, as the column has them
    const AWAY = '.wplus-live-stream-layout--joined-away ';
    expect( rule( AWAY + '.wplus-live-stream-layout__main' ) ).toContain( 'display: contents;' );
    expect( rule( AWAY + '.wplus-live-stream-layout__grid' ) ).toContain( 'row-gap: 12px;' );
    expect( rule( AWAY + '.wplus-live-stream-layout__main > *' ) ).toContain( 'min-width: 0;' );
    // One column: the picture, the chat right under it, the details under both.
    expect( rule( JOINED + '.wplus-live-stream-layout__main > :has(.wplus-live-stream-part--player)' ) ).toContain( 'grid-row: 1;' );
    expect( rule( JOINED + '.wplus-live-stream-layout__main > :has(.wplus-live-stream-part--chat)' ) ).toContain( 'grid-row: 2;' );
    expect( css ).toContain( SCOPE + JOINED + '.wplus-live-stream-layout__side,' );
    const details = rule( JOINED + '.wplus-live-stream-layout__main > :not(:has(.wplus-live-stream-part--player, .wplus-live-stream-part--chat))' )!;
    expect( details ).toContain( 'grid-column: 1/-1;' );
    expect( details ).toContain( 'margin-top: 12px;' );
    expect( rule( JOINED + '.wplus-live-stream-part--player:not(.wplus-live-stream-theme--full) .wplus-live-stream-stage' ) ).toContain( 'border-bottom-left-radius: 0;' );
    const under = rule( JOINED + '.wplus-live-stream-part--chat .wplus-card--thread-embed:not(#\\9 )' )!;
    expect( under ).toContain( 'border-top-style: none;' );
    expect( css ).toContain( SCOPE + JOINED + '.wplus-live-stream-part--chat > .wplus-live-stream-chat,' );

    // Two columns, from the layout's 600px as its own grid has them: the chat beside the picture, which is at least the
    // chat's least height there, so the two stand as tall as each other.
    const BESIDE = '.wplus-live-stream-layout--joined:not(.wplus-live-stream-layout--below) ';
    const two = 'wplus-live-stream-layout (min-width: 600px)';
    expect( within( BESIDE + '.wplus-live-stream-layout__side' ) ).toEqual( [ [ two, expect.stringContaining( 'grid-column: 2;' ) ] ] );
    expect( within( BESIDE + '.wplus-live-stream-layout__side' )[0]![1] ).toContain( 'grid-row: 1;' );
    const stage = within( BESIDE + '.wplus-live-stream-part--player:not(.wplus-live-stream-theme--full) .wplus-live-stream-stage' );
    expect( stage.map( ( [ at ] ) => at ) ).toEqual( [ two ] );
    const least = /const CHAT_MIN_PX = (\d+);/.exec( readFileSync( new URL( '../../src/components/streams/parts.tsx', import.meta.url ), 'utf8' ) )![1];
    // No taller than the window, though: a phone held sideways is about 340px tall, and the player's bar went below it.
    expect( stage[0]![1] ).toContain( 'min-height: min(' + least + 'px, 100vh);' );
    expect( stage[0]![1] ).toContain( 'min-height: min(' + least + 'px, 100svh);' );
    expect( stage[0]![1] ).toContain( 'border-radius: var(--wplus-live-stream-radius) 0 0 var(--wplus-live-stream-radius);' );
    const beside = within( BESIDE + '.wplus-live-stream-part--chat .wplus-card--thread-embed:not(#\\9 )' );
    expect( beside.map( ( [ at ] ) => at ) ).toEqual( [ two ] );
    expect( beside[0]![1] ).toContain( 'border-top-style: solid;' );
    expect( beside[0]![1] ).toContain( 'border-left-style: none;' );
    // Its grid's own two columns start at the same width.
    expect( within( '.wplus-live-stream-layout--side .wplus-live-stream-layout__grid' ).map( ( [ at ] ) => at ) ).toContain( '(min-width: 600px)' );
} );

it( 'draws the cards of a choice before going live, Voice or Music and the quality, as tall as the tallest of their row', () => {
    // The setup's field centres what it holds, so a card with a shorter note sat in the middle of a taller one's height.
    expect( rule( '.wplus-live-stream-setup__field' ) ).toContain( 'align-items: center;' );
    const cards = rule( '.wplus-live-stream-quality' );
    expect( cards ).toContain( 'align-items: stretch;' );
    // Later in the stylesheet than the field, which it outranks by that alone.
    expect( css.indexOf( SCOPE + '.wplus-live-stream-quality {' ) ).toBeGreaterThan( css.indexOf( SCOPE + '.wplus-live-stream-setup__field {' ) );
} );

it( 'lays a settings page\'s preview of a phone\'s full screen out as the phone held upright, the chat over the picture there left to its own rules', () => {
    // The preview is a box in a wide window, which the window's own width never calls narrow: its class says the phone is
    // upright. Where the chat is over the picture its rules hold, the picture at the top: the upright layout's, one class
    // stronger, squeezed the picture into a strip above the chat.
    const portrait = selectors().filter( ( s ) => s.includes( 'theme--portrait' ) );
    expect( portrait.length ).toBeGreaterThan( 0 );
    for( const s of portrait ) expect( s ).toContain( '.wplus-live-stream-theme--portrait:not(.wplus-live-stream-theme--chat-on-picture)' );
} );

it( 'draws the line over a Better Messages room under the picture in a full screen dark, and hides the room\'s header in a phone\'s full screen', () => {
    // The page's theme's line stood as a white stripe across the top of the room, which is dark in full screen: dark as
    // the line beside the picture is.
    const side = '.wplus-live-stream-theme.wplus-live-stream-theme--full .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-app__side';
    expect( rule( side ) ).toContain( 'border-top: 1px solid var(--wplus-live-stream-border);' );
    expect( rule( side + ':has(> .wplus-live-stream-bm-room)' ) ).toContain( 'border-top-color: rgba(255, 255, 255, 0.08);' );
    expect( rule( '.wplus-live-stream-theme--full .wplus-live-stream-app__side:has(> .wplus-live-stream-bm-room)' ) ).toContain( 'border-left-color: rgba(255, 255, 255, 0.08);' );
    // The room's header in a phone's full screen, under the picture or over it, held upright or sideways: the picture
    // says what is live, and a phone has little height to spare. A computer's full screen keeps it beside the picture.
    expect( rule( '.wplus-live-stream-theme--phone.wplus-live-stream-theme--full .wplus-live-stream-bm-room .wplus-thread-header:not(#\\9 )' ) ).toContain( 'display: none;' );
    expect( selectors().filter( ( s ) => s.includes( 'wplus-thread-header' ) && ! s.includes( 'theme--phone' ) && ! s.includes( 'theme--chat-on-picture' ) ) ).toEqual( [] );
} );

it( 'keeps a Better Messages room\'s composer 16px off an iPhone\'s keyboard in the stream, not by what the keyboard covers as well', () => {
    // Better Messages adds what the keyboard covers of the page to that gap, for its messenger over the whole page. The
    // player already fits itself to the room above the keyboard: in an iPhone simulator the gap came to 353px, the field
    // right under the picture and no room left for the messages.
    const typed = 'body.wplus-mobile-device-ios.wplus-reply-area-focused .wplus-live-stream-theme .wplus-live-stream-bm-room .wplus-composer:not(#\\9 )';
    expect( rule( typed ) ).toContain( 'border-bottom: 16px solid transparent;' );
    // Over the picture too, where the room's composer has no border: stronger than that rule by an element.
    const over = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture.wplus-live-stream-theme--full .wplus-live-stream-bm-room .wplus-composer:not(#\\9 )';
    expect( rule( over ) ).toContain( 'border: 0;' );
    const weight = ( s : string ) => [ ( s.match( /#/g ) ?? [] ).length, ( s.match( /\.|:root/g ) ?? [] ).length, ( s.match( /(^|\s)[a-z]+/g ) ?? [] ).length ];
    expect( weight( SCOPE + typed ) ).toEqual( [ 1, 7, 1 ] );
    expect( weight( SCOPE + over ) ).toEqual( [ 1, 7, 0 ] );
} );

it( 'paints a phone\'s screen under a Better Messages room below the picture in the room\'s colour, not black, while the keyboard rises', () => {
    const side = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--full:not(.wplus-live-stream-theme--chat-on-picture) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) > .wplus-live-stream-app__side:has(> .wplus-live-stream-bm-room)';
    const found = within( side );
    // Held upright, where the chat is under the picture, the whole width: never beside it or over it, where the shadow
    // would cover the picture.
    expect( found.map( ( [ at ] ) => at ) ).toEqual( [ '(orientation: portrait)', 'wplus-live-stream-shell (max-width: 760px)' ] );
    // Below the column alone, its top where it is.
    expect( found[1]![1] ).toContain( 'box-shadow: 0 100vh 0 100vh rgba(var(--wplus-color-card-bg), 1);' );
    expect( selectors().filter( ( s ) => s === SCOPE + side ) ).toHaveLength( 1 );
} );

it( 'keeps a full screen with the chat over a picture narrower than the screen the whole screen, the chat over the picture and no wider', () => {
    // The picture's shape outranked the full screen's: the player stood at the left as narrow as an upright picture, the
    // chat running out of it over the page's colour. Held at the picture's shape in the middle, its live row and controls
    // had only the picture's width, the title cut, and in a settings page's preview the last button out of the player:
    // it is the whole screen, as with the chat beside it, the picture at its shape in its middle.
    for( const [ shape, ratio ] of [ [ 'upright', '9 / 16' ], [ 'standard', '4 / 3' ] ] ){
        const full = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture.wplus-live-stream-theme--full.wplus-live-stream-theme--' + shape;
        const app = full + ':not(.wplus-live-stream-theme--phone) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
        // Never on a phone: its shell shrinks above the keyboard while someone types, and the chat measured by it with it.
        expect( selectors().filter( ( s ) => s.startsWith( SCOPE + full + ' ' ) ) ).toEqual( [] );
        expect( rule( app ) ).toContain( 'container-type: size;' );
        expect( rule( app ) ).toContain( 'background: #000;' );
        const stage = rule( app + ' .wplus-live-stream-stage' )!;
        expect( stage ).toContain( 'justify-self: stretch;' );
        expect( stage ).toContain( 'width: auto;' );
        expect( stage ).toContain( 'aspect-ratio: auto;' );
        expect( stage ).not.toContain( 'max-width' );
        const side = rule( app + ' .wplus-live-stream-app__side' )!;
        expect( side ).toContain( 'margin-left: max(0px, (100cqw - 100cqh * ' + ratio + ') / 2);' );
        expect( side ).toContain( 'width: min(420px, 100%, 100cqh * ' + ratio + ');' );
    }
} );

it( 'lowers the chat over the picture on a computer and on a phone held sideways into the controls\' room while they rest, and raises it as they show', () => {
    // Kept above the controls, it stood over an empty band once they had gone (a computer's full screen).
    const app = '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture:not(.wplus-live-stream-theme--phone) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
    const room = /margin-bottom: (\d+px);/.exec( rule( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-app__side' )! )![1];
    expect( room ).toBe( '52px' );
    // As far as the room it keeps for them, and in their time.
    expect( rule( app + ':has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--idle) > .wplus-live-stream-app__side' ) ).toContain( 'transform: translateY(' + room + ');' );
    expect( rule( app + ' > .wplus-live-stream-app__side' ) ).toContain( 'transition: transform 0.25s;' );
    expect( rule( '.wplus-live-stream-bar' ) ).toContain( 'transition: opacity 0.25s, transform 0.25s;' );
    expect( within( app + ' > .wplus-live-stream-app__side' ) ).toEqual( [ [ '(prefers-reduced-motion: reduce)', '\n    transition: none;\n  ' ] ] );
    // A phone held sideways the same, its player wider than a phone held upright: its field taking the focus rests the
    // controls, so the field goes down to just above the keyboard. Kept above them, the field stood over an empty band as
    // tall as the controls once they had gone.
    const sideways = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
    const resting = ':has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--idle) > .wplus-live-stream-app__side';
    expect( within( sideways + resting ) ).toEqual( [ [ 'wplus-live-stream-shell (min-width: 601px)', expect.stringContaining( 'transform: translateY(' + room + ');' ) ] ] );
    expect( within( sideways + ' > .wplus-live-stream-app__side' )[0] ).toEqual( [ 'wplus-live-stream-shell (min-width: 601px)', expect.stringContaining( 'transition: transform 0.25s;' ) ] );
    // Its full screen with the keyboard up has little room, and a share of it was shorter than a room's field: while
    // typing the chat has all of it, and the badges at the top, which stood over the field, step aside. At rest the share.
    const typing = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--full.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-shell--typing ';
    expect( within( typing + '.wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) > .wplus-live-stream-app__side' ) ).toEqual( [ [ 'wplus-live-stream-shell (min-width: 601px)', expect.stringContaining( 'height: 100%;' ) ] ] );
    expect( within( typing + '.wplus-live-stream-top' ) ).toEqual( [ [ 'wplus-live-stream-shell (min-width: 601px)', expect.stringContaining( 'visibility: hidden;' ) ] ] );
    expect( selectors().filter( ( s ) => s.includes( 'shell--typing' ) && ! s.startsWith( SCOPE + typing ) && ! s.includes( '.wplus-live-stream-shell:not(.wplus-live-stream-shell--typing)' ) ) ).toEqual( [] );
    expect( rule( '.wplus-live-stream-theme.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) .wplus-live-stream-app__side' ) ).toContain( 'height: min(46%, 440px);' );
    // Never on a phone held upright, whose chat stands on the controls (the phone's rules). A phone's full screen held
    // sideways also grows the chat as it goes down (the test below).
    const grown = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--full.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-shell:not(.wplus-live-stream-shell--typing) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
    expect( selectors().filter( ( s ) => s.includes( 'stage--idle) > .wplus-live-stream-app__side' ) && ! s.includes( ':not(.wplus-live-stream-theme--phone)' ) ) ).toEqual( [ SCOPE + sideways + resting, SCOPE + grown + resting ] );
} );

it( 'gives the chat over the picture of a phone held sideways in full screen the height up to the badges, and a short fade, in both chats', () => {
    // At a share of the short screen, under its field, the chat showed two messages, the upper one fading.
    const side = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--full.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) > .wplus-live-stream-app__side';
    const at = ( found : [string, string][] ) => found.map( ( [ prelude ] ) => prelude );
    expect( at( within( side ) ) ).toEqual( [ 'wplus-live-stream-shell (min-width: 601px)', '(orientation: landscape)' ] );
    expect( within( side )[1]![1] ).toContain( 'height: min(100% - 96px, 440px);' );
    // The light chat and a Better Messages room alike, in one rule, outranking each one's fade over 38% of it (a room's
    // with its id).
    const room = ' .wplus-live-stream-bm-room .wplus-msg-list:not(#\\9 )';
    expect( selectors() ).toContain( SCOPE + side + ' .wplus-live-stream-chat__body' );
    expect( at( within( side + room ) ) ).toEqual( [ 'wplus-live-stream-shell (min-width: 601px)', '(orientation: landscape)' ] );
    expect( within( side + room )[1]![1] ).toContain( 'mask-image: linear-gradient(to bottom, transparent, #000 min(38%, 48px));' );
    // While typing the whole room, over this.
    expect( within( '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--full.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-shell--typing .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat) > .wplus-live-stream-app__side' )[0]![1] ).toContain( 'height: 100%;' );

    // As the controls rest it goes down into their room (52px) and grows as much, in their time, so its top stays just
    // under the badges: moved down alone, it left an empty band as tall as the controls under them. 96 - 52, 440 + 52.
    // Not while typing, where it has the whole room.
    const grown = '.wplus-live-stream-theme.wplus-live-stream-theme--phone.wplus-live-stream-theme--full.wplus-live-stream-theme--chat-on-picture .wplus-live-stream-shell:not(.wplus-live-stream-shell--typing) .wplus-live-stream-app:not(.wplus-live-stream-app--no-chat)';
    const resting = grown + ':has(> .wplus-live-stream-app__main > .wplus-live-stream-stage--idle) > .wplus-live-stream-app__side';
    expect( at( within( resting ) ) ).toEqual( [ 'wplus-live-stream-shell (min-width: 601px)', '(orientation: landscape)' ] );
    expect( within( resting )[1]![1] ).toContain( 'height: min(100% - 44px, 492px);' );
    expect( within( grown + ' > .wplus-live-stream-app__side' ) ).toEqual( [
        [ 'wplus-live-stream-shell (min-width: 601px)', expect.stringContaining( 'transition: transform 0.25s, height 0.25s;' ) ],
        [ '(orientation: landscape)', expect.stringContaining( 'transition: transform 0.25s, height 0.25s;' ) ],
        [ '(orientation: landscape) and (prefers-reduced-motion: reduce)', expect.stringContaining( 'transition: none;' ) ],
    ] );
} );

it( 'sizes a menu by what it holds, wherever it stands, and keeps room for Auto\'s height as it changes', () => {
    // Left to fit its room, a menu placed near the window's right edge was squeezed by it, measured narrower and placed
    // further left, a frame at a time: in Safari on an iPhone the player's Settings slid in for a fifth of a second.
    expect( rule( '.wplus-live-stream-menu__list' ) ).toContain( 'width: max-content;' );
    // 270p, 540p, 1080p in one width.
    const hint = rule( '.wplus-live-stream-menu__hint' );
    expect( hint ).toContain( 'min-width: 5ch;' );
    expect( hint ).toContain( 'font-variant-numeric: tabular-nums;' );
} );

it( 'keeps one arrow in the quality of a Better Messages room, and the statistics a button', () => {
    // Better Messages draws an arrow of its own in every select of its wraps, and strips every button there of its
    // background, border, padding and size with !important: two arrows, and the word in the theme's big text.
    const STAGE = '.wplus-live-stream-theme.wplus-live-stream-bm-stage ';
    expect( rule( STAGE + '.wplus-call-settings.wplus-live-stream-bm-watch .wplus-switch-device-select-wrap select:not(#\\9 ):not(#\\9 )' ) ).toContain( 'background-image: none;' );
    const stats = rule( STAGE + 'button.wplus-live-stream-bm-stats:not(#\\9 )' );
    for( const line of [ 'padding: 8px 10px !important;', 'border: 1px solid rgba(255, 255, 255, 0.16) !important;', 'background: rgba(255, 255, 255, 0.08) !important;', 'font-size: 13px !important;' ] ) expect( stats ).toContain( line );
} );
