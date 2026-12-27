import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeUploader, shownUrl, UploadError } from '../src/files.ts';

// The uploader for an app's route (src/sdk/files-core.ts): the file as the app's server answers it. An app that gives
// no link of a file until its message is sent answers its id alone, and the file opens from the browser's own copy.

/** A stand-in XMLHttpRequest answering each send with the next of `answers`. */
function server( answers: Array<{ status: number; body: unknown }> ) {
    const sent: FormData[] = [];
    class Fake {
        status = 0;
        responseText = '';
        upload = { onprogress: null as null | ( ( e: { lengthComputable: boolean; loaded: number; total: number } ) => void ) };
        onload: null | ( () => void ) = null;
        onerror: null | ( () => void ) = null;
        onabort: null | ( () => void ) = null;
        open() {}
        abort() {
            this.onabort?.();
        }
        send( form: FormData ) {
            sent.push( form );
            const answer = answers.shift() ?? { status: 500, body: '' };
            this.status = answer.status;
            this.responseText = typeof answer.body === 'string' ? answer.body : JSON.stringify( answer.body );
            queueMicrotask( () => this.onload?.() );
        }
    }
    vi.stubGlobal( 'XMLHttpRequest', Fake );

    return sent;
}

const before = URL.createObjectURL;
afterEach( () => {
    vi.unstubAllGlobals();
    URL.createObjectURL = before;
} );

describe( 'routeUploader', () => {
    const file = () => new File( [ 'png!' ], 'label.png', { type: 'image/png' } );
    const go = ( upload: ReturnType<typeof routeUploader> ) => upload( file(), () => {}, new AbortController().signal );

    it( 'takes a file the server answers with its link, as before', async () => {
        const sent = server( [ { status: 200, body: { id: 7, url: 'https://shop.example/f/7.png', name: 'label.png', type: 'image/png', size: 4, thumb: 'https://shop.example/f/7-t.png', width: 2, height: 3 } } ] );

        expect( await go( routeUploader( '/files', 'room-1' ) ) ).toEqual( { id: '7', url: 'https://shop.example/f/7.png', name: 'label.png', type: 'image/png', size: 4, width: 2, height: 3, thumb: 'https://shop.example/f/7-t.png' } );
        expect( sent[ 0 ]!.get( 'room' ) ).toBe( 'room-1' );
        expect( ( sent[ 0 ]!.get( 'file' ) as File ).name ).toBe( 'label.png' );
    } );

    it( 'takes a file held until its message is sent by its id, opening from the browser\'s own copy', async () => {
        URL.createObjectURL = vi.fn( () => 'blob:https://shop.example/9a' );
        server( [ { status: 200, body: { id: 41, name: 'label.png' } }, { status: 200, body: { id: '' } }, { status: 200, body: { name: 'label.png' } } ] );
        const upload = routeUploader( '/files', 'room-1' );

        const held = await go( upload );
        expect( held ).toEqual( { id: '41', url: 'blob:https://shop.example/9a', name: 'label.png', type: 'image/png', size: 4 } );
        expect( shownUrl( held.url ) ).toBe( 'blob:https://shop.example/9a' );

        // An answer naming no file is no file kept.
        await expect( go( upload ) ).rejects.toBeInstanceOf( UploadError );
        await expect( go( upload ) ).rejects.toBeInstanceOf( UploadError );
    } );

    it( 'says the server\'s words when it refused', async () => {
        server( [ { status: 400, body: { error: 'label.exe cannot be sent.' } }, { status: 502, body: '<html>' } ] );
        const upload = routeUploader( '/files', 'room-1' );

        await expect( go( upload ) ).rejects.toThrow( 'label.exe cannot be sent.' );
        await expect( go( upload ) ).rejects.toThrow( /^$/ );
    } );
} );
