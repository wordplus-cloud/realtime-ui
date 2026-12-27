import {vi} from "vitest";
import {act} from "@testing-library/react";
import type {EasyStreamClient, EasyStreamState} from "@wordplus/realtime-client/streams";

// A stand-in client whose state the test sets, for the UI's tests.

export const base : EasyStreamState = {
    status: 'ready',
    error: null,
    stream: { id: 's', state: 'idle', started_at: null, ended_at: null },
    you: { identity: 'u:7', role: 'viewer', name: 'Maya', chat: 'write', mod: false },
    chatConnected: true,
    viewers: 12,
    audience: null,
    usage: null,
    cost: null,
    slow: 0,
    chat: [],
    hands: [],
    handRaised: false,
    invited: false,
    onStage: false,
    media: 'off',
    waitUntil: null,
    tiles: [],
    audioBlocked: false,
    devices: { camera: false, microphone: false },
    originalSound: false,
    musicStereo: true,
    musicRed: true,
    screenSharing: false,
    canShareScreen: true,
    reactions: [],
    encoder: null,
    quality: 'auto',
    sendQuality: '720p',
    chosenQuality: '720p',
    sendDetail: 'standard',
    allowed: null,
    gives: null,
    lowered: null,
    topQuality: '720p',
    connection: 'unknown',
    tally: { peak: 0, messages: 0, reactions: 0 },
    facing: 'user',
    pinned: null,
    layout: { mode: 'grid', identity: null },
    timeoutUntil: null,
    reactionsOn: true,
    mutedByHost: null,
    elsewhere: false,
    sentHere: false,
    stalled: false,
    chunks: false,
    behind: null,
    delay: null,
    offline: false,
    test: null,
    testElsewhere: false
};

export function fakeClient( state : Partial<EasyStreamState> = {} ){
    // What a host may choose: as a test says, or nothing said, as from an older cloud.
    let current = { ...base, ...state };
    const listeners = new Set<() => void>();
    let wantedDetail = current.sendDetail;
    let wantedQuality : '720p' | '1080p' | '1440p' | '2160p' | null = null, way : 'whip' | 'rtmp' = 'whip';

    // Changes the state as the client would, outside React's act() (a test wraps what calls it).
    const patch = ( p : Partial<EasyStreamState> ) => {
        current = { ...current, ...p };
        listeners.forEach( ( l ) => l() );
    };

    const client = {
        getState: () => current,
        subscribe: ( l : () => void ) => { listeners.add( l ); return () => listeners.delete( l ); },
        start: vi.fn( async () => {} ),
        stop: vi.fn(),
        sendChat: vi.fn( async () => ( { ok: true, id: '1-0' } ) ),
        react: vi.fn(),
        raiseHand: vi.fn( async () => ( { ok: true } ) ),
        goLive: vi.fn( async () => ( { ok: true } ) ),
        startPreview: vi.fn( async () => { patch( { devices: { camera: true, microphone: true } } ); } ),
        setCamera: vi.fn( async ( on : boolean ) => { patch( { devices: { ...current.devices, camera: on } } ); } ),
        setMicrophone: vi.fn( async ( on : boolean ) => { patch( { devices: { ...current.devices, microphone: on } } ); } ),
        setScreenShare: vi.fn( async ( on : boolean ) => { patch( { screenSharing: on } ); return on; } ),
        setOriginalSound: vi.fn( async ( on : boolean ) => { patch( { originalSound: on } ); return on; } ),
        setMusicSound: vi.fn( async ( choice : { stereo? : boolean, red? : boolean } ) => {
            patch( { musicStereo: choice.stereo ?? current.musicStereo, musicRed: choice.red ?? current.musicRed } );
            return { stereo: current.musicStereo, red: current.musicRed };
        } ),
        end: vi.fn( async () => ( { ok: true } ) ),
        // A test stream, as the client runs it in the studio: on with the devices, its chat writable, and over.
        startTest: vi.fn( async () => {
            patch( { test: { started_at: Date.now(), ended_at: null, watching: 0, watch: false }, devices: { camera: true, microphone: true }, chatConnected: true } );
            return { ok: true };
        } ),
        endTest: vi.fn( () => {
            const test = current.test;
            if( test ) patch( { test: { ...test, ended_at: Date.now() }, devices: { camera: false, microphone: false }, chatConnected: false } );
        } ),
        unstage: vi.fn( async () => ( { ok: true } ) ),
        leaveStage: vi.fn( async () => {} ),
        listDevices: vi.fn( async () => ( {
            cameras: [ { id: 'cam-1', label: 'FaceTime HD Camera' }, { id: 'cam-2', label: 'Studio Display Camera' } ],
            microphones: [ { id: 'mic-1', label: 'MacBook Pro Microphone' }, { id: 'mic-2', label: 'Shure MV7' } ],
            speakers: []
        } ) ),
        useDevice: vi.fn( async () => true ),
        flipCamera: vi.fn( async () => {} ),
        localMedia: vi.fn( () => null ),
        sendingStats: vi.fn( async () => null ),
        sendingDetail: vi.fn( async () => null as any ),
        encoderStats: vi.fn( async () => null ),
        acceptStage: vi.fn( async () => ( { ok: true } ) ),
        declineStage: vi.fn(),
        invite: vi.fn( async () => ( { ok: true } ) ),
        setSlow: vi.fn( async () => ( { ok: true } ) ),
        deleteMessage: vi.fn( async () => ( { ok: true } ) ),
        ban: vi.fn( async () => ( { ok: true } ) ),
        pin: vi.fn( async () => ( { ok: true } ) ),
        unpin: vi.fn( async () => ( { ok: true } ) ),
        timeOut: vi.fn( async () => ( { ok: true } ) ),
        liftTimeout: vi.fn( async () => ( { ok: true } ) ),
        kick: vi.fn( async () => ( { ok: true } ) ),
        unban: vi.fn( async () => ( { ok: true } ) ),
        clearChat: vi.fn( async () => ( { ok: true } ) ),
        people: vi.fn( async () => ( { ok: true, people: [], watching: 0 } as any ) ),
        bans: vi.fn( async () => ( { ok: true, bans: [] } as any ) ),
        setLayout: vi.fn( async () => ( { ok: true } ) ),
        // As the client does: here at once.
        setCorner: vi.fn( async ( corner : { x : number, y : number } | null ) => {
            const { mode, identity } = current.layout;
            patch( { layout: { mode, identity, ...( corner ? { corner } : {} ) } } );
            return { ok: true };
        } ),
        muteGuest: vi.fn( async () => ( { ok: true } ) ),
        useEncoder: vi.fn( async () => ( { ok: true } ) ),
        leaveEncoder: vi.fn(),
        setDelay: vi.fn( ( delay : number | null ) => { patch( { delay } ); } ),
        setQuality: vi.fn( ( quality : string ) => { current = { ...current, quality: quality as any }; listeners.forEach( ( l ) => l() ); } ),
        // As the client does: no more than the host may choose, in the detail chosen, and
        // nothing changed while live, where the stream keeps what it went live with. Where nothing is said of what the
        // host may choose (`allowed` null): the best quality, in Standard. From OBS (`encoder`) Full HD at most, and from an app
        // over RTMP what the cloud says (`rtmpMost`).
        setSendQuality: vi.fn( async ( quality : '720p' | '1080p' | '1440p' | '2160p' ) => {
            if( current.stream?.state === 'live' ) return current.sendQuality;
            const order = [ '720p', '1080p', '1440p', '2160p' ];
            const allowed = current.allowed ?? { quality: current.topQuality, detail: 'standard' };
            const most = Math.min( order.indexOf( allowed.quality ), current.encoder ? order.indexOf( way === 'rtmp' && current.encoder.rtmpMost || '1080p' ) : order.length );
            wantedQuality = quality;
            const chosenQuality = order.indexOf( quality ) <= most ? quality : order[ most ] as typeof quality;
            // What goes out is what the camera and the screen give at most, where they are known to give less.
            const sent = current.gives && order.indexOf( current.gives ) < order.indexOf( chosenQuality ) ? current.gives : chosenQuality;
            patch( { chosenQuality, sendQuality: sent, sendDetail: allowed.detail === 'high' ? wantedDetail : 'standard' } );
            return sent;
        } ),
        setEncoderWay: vi.fn( ( next : 'whip' | 'rtmp' ) => {
            if( next === way ) return;
            way = next;
            if( current.encoder && wantedQuality ) void client.setSendQuality( wantedQuality );
        } ),
        setSendDetail: vi.fn( async ( detail : 'standard' | 'high' ) => {
            if( current.stream?.state === 'live' ) return current.sendDetail;
            wantedDetail = detail;
            const sent = current.allowed?.detail === 'high' ? detail : 'standard';
            patch( { sendDetail: sent } );
            return sent;
        } ),
        startAudio: vi.fn( async () => {} ),
        // in chunks, as the client does: the picture on its way until it moves
        retryPicture: vi.fn( () => patch( { tooSlow: false, pictureComing: current.chunks } ) ),
        backToLive: vi.fn( () => patch( { behind: 1.2 } ) ),
        // No layers known and nothing measured, unless a test says.
        pictureLayers: vi.fn( () => [] as any[] ),
        playbackStats: vi.fn( () => null as any ),
        wantVideo: vi.fn(),
        dropVideo: vi.fn(),
        setAway: vi.fn()
    };

    const update = ( patch : Partial<EasyStreamState> ) => act( () => {
        current = { ...current, ...patch };
        listeners.forEach( ( l ) => l() );
    } );

    return { client, update, asClient: client as unknown as EasyStreamClient };
}

// The element whose tooltip says this (data-wplus-live-stream-tip), as getByTitle found the browser's.
export function byTip( text : string ) : HTMLElement {
    const el = document.querySelector<HTMLElement>( '[data-wplus-live-stream-tip=' + JSON.stringify( text ) + ']' );
    if( ! el ) throw new Error( 'nothing with the tooltip ' + JSON.stringify( text ) );
    return el;
}
