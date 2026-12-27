import { SERVER_CONNECT_TIMEOUT_MS, connectTimeout, hostOf, migrateSpread, migrateTarget, pointAt, sameServer, urlOf } from './node-cache.js';
export const REPLY_WAIT_MS = 500;
export const REPLY_WAITS = 6;
export function pendingReplies(socket) {
    const acks = socket.acks;
    return acks ? Object.keys(acks).length : 0;
}
export function firstConnect(nodes, server) {
    const url = nodes.first(server);
    return { url, timeout: connectTimeout(url, server) };
}
export function watchDirect(socket, server, nodes, isCurrent) {
    socket.on('migrate', (request) => {
        if (!isCurrent())
            return;
        const direct = request?.reason === 'direct';
        if (direct && nodes.paused(server))
            return;
        const target = migrateTarget(request, server, urlOf(socket));
        if (!target)
            return;
        pointAt(socket, target, server, direct ? SERVER_CONNECT_TIMEOUT_MS : undefined);
        if (direct)
            nodes.offered(target, server, request?.nodes);
        else
            nodes.remember(target, server, request?.nodes);
        let waits = 0;
        const move = () => {
            if (!isCurrent() || !socket.connected || !sameServer(urlOf(socket), target))
                return;
            if (pendingReplies(socket) > 0 && waits++ < REPLY_WAITS) {
                setTimeout(move, REPLY_WAIT_MS);
                return;
            }
            if (direct)
                nodes.moving(target);
            socket.disconnect();
            socket.connect();
        };
        setTimeout(move, Math.random() * migrateSpread(request));
    });
    socket.on('nodes', (payload) => {
        if (!isCurrent())
            return;
        nodes.update(server, payload?.nodes);
    });
    socket.on('connect', () => {
        if (!isCurrent())
            return;
        const url = urlOf(socket);
        nodes.reached(url, server);
        pointAt(socket, url, server);
    });
    socket.on('connect_error', () => {
        if (!isCurrent())
            return;
        pointAt(socket, nodes.failed(urlOf(socket), server), server);
    });
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function')
        return;
    const onViolation = (violation) => {
        if (!isCurrent()) {
            document.removeEventListener('securitypolicyviolation', onViolation);
            return;
        }
        if (socket.connected || !socket.active)
            return;
        if (!/^(connect|default)-src\b/.test(violation.effectiveDirective || violation.violatedDirective || ''))
            return;
        const blocked = hostOf(violation.blockedURI || '');
        if (!blocked || blocked === hostOf(server))
            return;
        if (blocked !== hostOf(urlOf(socket)) && !nodes.failures().some((url) => hostOf(url) === blocked))
            return;
        nodes.pause(server);
        pointAt(socket, server, server);
        socket.disconnect();
        socket.connect();
    };
    document.addEventListener('securitypolicyviolation', onViolation);
}
