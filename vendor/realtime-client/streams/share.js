import { CHOICE_KBPS, INCLUDED_KBPS, WEIGHTS } from "./protocol.js";
export const SHARE = {
    alike: 0.1,
    over: 0.1
};
export const usualKbps = (lines) => lines <= 400 ? 600 : lines <= 600 ? 1200 : lines <= 800 ? 1800 : lines <= 1100 ? 3500 : lines <= 1500 ? 6000 : 10000;
const LINES = [['720p', 720], ['1080p', 1080], ['1440p', 1440], ['2160p', 2160]];
const LINES_OVER = 1.02;
export function shareLimit(chosen, lines) {
    if (!chosen)
        return INCLUDED_KBPS;
    const at = LINES.findIndex(([name]) => name === chosen.quality);
    const real = LINES.findIndex(([, most]) => lines <= most * LINES_OVER);
    const quality = LINES[real >= 0 && real < at ? real : at]?.[0] ?? '1080p';
    const kbps = CHOICE_KBPS[quality][chosen.detail];
    return WEIGHTS.find(([most]) => kbps <= most)?.[0] ?? kbps;
}
const alike = (a, b) => Math.abs(a.height - b.height) <= Math.max(a.height, b.height) * SHARE.alike
    && Math.abs(a.width - b.width) <= Math.max(a.width, b.width) * SHARE.alike;
const take = (pictures, at) => pictures.reduce((sum, p) => sum + p.sizes[at.get(p.id)].kbps, 0);
export function shareOut(pictures, limit, held) {
    const known = pictures.filter((p) => p.sizes.length > 0);
    const at = known.length < 2 ? new Map(known.map((p) => [p.id, p.wants])) : within(known, limit);
    return held && stays(held, known, limit, at) ? { ...held, at: held.at } : { at, limit, pictures: known };
}
function stays(held, known, limit, at) {
    if (held.limit !== limit || held.pictures.length !== known.length || known.length < 2)
        return false;
    for (const p of known) {
        const before = held.pictures.find((b) => b.id === p.id);
        if (!before || before.wants !== p.wants || !alike(before, p) || before.sizes.length !== p.sizes.length
            || before.sizes.some((size, i) => size.lines !== p.sizes[i].lines))
            return false;
    }
    const gains = known.some((p) => at.get(p.id) < held.at.get(p.id)) && known.every((p) => at.get(p.id) <= held.at.get(p.id));
    return !gains && (take(known, held.at) <= limit * (1 + SHARE.over) || known.every((p) => at.get(p.id) === held.at.get(p.id)));
}
function within(known, limit) {
    const at = new Map(known.map((p) => [p.id, Math.max(p.wants, p.sizes.length - 1)]));
    const groups = [];
    for (const p of known) {
        const group = groups.find((g) => alike(g[0], p));
        if (group)
            group.push(p);
        else
            groups.push([p]);
    }
    const area = (p) => p.width * p.height;
    const [first] = [...groups].sort((a, b) => area(b[0]) - area(a[0]));
    const done = new Set();
    if (first.length === 1) {
        at.set(first[0].id, first[0].wants);
        done.add(first);
    }
    while (done.size < groups.length) {
        let next = null;
        let short = 0;
        for (const group of groups) {
            if (done.has(group))
                continue;
            const by = Math.max(...group.map((p) => p.height / Math.max(1, p.sizes[at.get(p.id)].lines)));
            if (next === null || by > short || by === short && group[0].height > next[0].height) {
                next = group;
                short = by;
            }
        }
        const rising = next.filter((p) => at.get(p.id) > p.wants);
        if (rising.length === 0) {
            done.add(next);
            continue;
        }
        const lines = Math.min(...rising.map((p) => p.sizes[at.get(p.id)].lines));
        const up = rising.filter((p) => p.sizes[at.get(p.id)].lines <= lines * (1 + SHARE.alike));
        for (const p of up)
            at.set(p.id, at.get(p.id) - 1);
        if (take(known, at) <= limit)
            continue;
        for (const p of up)
            at.set(p.id, at.get(p.id) + 1);
        done.add(next);
    }
    return at;
}
