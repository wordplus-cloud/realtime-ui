import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TypingPinned } from '../src/chat.ts';

afterEach( cleanup );

describe( 'chat: the pinned typing line', () => {
    it( 'draws a line of what is under way beside the dots', () => {
        const { container } = render( <TypingPinned avatar={ <i className="face" /> } status="Checking your repair"><b className="dots" /></TypingPinned> );
        const bubble = container.querySelector( '.wplus-typing-pinned__bubble' )!;

        expect( container.querySelector( '.wplus-typing-pinned > .face' ) ).not.toBeNull();
        expect( bubble.firstElementChild!.className ).toBe( 'dots' );
        expect( bubble.querySelector( '.wplus-typing-pinned__status' )!.textContent ).toBe( 'Checking your repair' );
    } );

    it( 'draws the dots alone without one, as before', () => {
        const { container } = render( <TypingPinned><b className="dots" /></TypingPinned> );

        expect( container.querySelector( '.wplus-typing-pinned__status' ) ).toBeNull();
        expect( container.querySelector( '.wplus-typing-pinned__bubble' )!.children.length ).toBe( 1 );
    } );
} );
