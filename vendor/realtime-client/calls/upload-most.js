export function withUploadMost(sdp, mostKbps) {
    const param = 'x-google-max-bitrate=' + mostKbps;
    return sdp.split(/(?=^m=)/m).map((section) => {
        if (!usableAudio(section))
            return section;
        for (const [line, payload] of Array.from(section.matchAll(/^a=rtpmap:(\d+) opus\/[^\r\n]*/gmi))) {
            const fmtp = new RegExp('^a=fmtp:' + payload + ' ([^\\r\\n]*)', 'm');
            const existing = fmtp.exec(section);
            if (!existing) {
                section = section.replace(line, line + '\r\na=fmtp:' + payload + ' ' + param);
            }
            else if (!existing[1].includes('x-google-max-bitrate=')) {
                section = section.replace(fmtp, existing[0] + (existing[1].trim() ? ';' : '') + param);
            }
        }
        return section;
    }).join('');
}
function usableAudio(section) {
    return section.startsWith('m=audio ') && (!/^m=audio 0\s/.test(section) || /^a=bundle-only\r?$/m.test(section));
}
export function canMarkUpload(sdp) {
    return !!sdp && !sdp.includes('x-google-max-bitrate=') && sdp.split(/(?=^m=)/m)
        .some(section => usableAudio(section) && /^a=rtpmap:\d+ opus\//im.test(section));
}
export function heldAgain(sdp) {
    return sdp.replace(/^a=(?:candidate:|end-of-candidates)[^\r\n]*\r?\n/gm, '');
}
