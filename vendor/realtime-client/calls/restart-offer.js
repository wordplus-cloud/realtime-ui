const SETUP = /^a=setup:(\S+)/m;
export function fromFirefox(sdp) {
    return /^o=mozilla/m.test(sdp ?? '');
}
export function inItsRole(offer, local, remote) {
    const own = SETUP.exec(local ?? '')?.[1];
    const other = SETUP.exec(remote ?? '')?.[1];
    const role = own === 'active' || own === 'passive' ? own
        : other === 'active' ? 'passive'
            : other === 'passive' ? 'active'
                : null;
    return role ? offer.replace(/^a=setup:actpass/gm, 'a=setup:' + role) : offer;
}
