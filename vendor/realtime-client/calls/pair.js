const heard = (pair) => Number(pair.lastPacketReceivedTimestamp ?? 0) || 0;
const received = (pair) => Number(pair.bytesReceived ?? 0) || 0;
export function selectedPair(report) {
    let transport = null;
    const pairs = [];
    report.forEach((s) => {
        if (!s)
            return;
        if (s.type === 'transport' && typeof s.selectedCandidatePairId === 'string' && !transport) {
            transport = s;
        }
        else if (s.type === 'candidate-pair') {
            pairs.push(s);
        }
    });
    const named = transport ? pairs.find((p) => p.id === transport.selectedCandidatePairId) : undefined;
    if (named)
        return named;
    const marked = pairs.find((p) => p.selected === true);
    if (marked)
        return marked;
    let best;
    for (const p of pairs) {
        if (p.state !== 'succeeded' || p.nominated !== true)
            continue;
        if (!best || heard(p) > heard(best) || (heard(p) === heard(best) && received(p) > received(best)))
            best = p;
    }
    return best;
}
