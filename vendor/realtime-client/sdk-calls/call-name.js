import { RealtimeError } from '../errors.js';
export function callName(template, me, id) {
    if (!template.includes('{'))
        return template;
    if (me === null && /\{(pair|me)\}/.test(template))
        throw new RealtimeError('no_identity');
    const other = String(id);
    const pair = pairOf(String(me ?? ''), other).join(':');
    return template.replace(/\{pair\}/g, pair).replace(/\{me\}/g, String(me ?? '')).replace(/\{id\}/g, other);
}
function pairOf(one, other) {
    const numbers = /^\d+$/.test(one) && /^\d+$/.test(other);
    const first = numbers ? compareNumbers(one, other) <= 0 : one <= other;
    return first ? [one, other] : [other, one];
}
function compareNumbers(one, other) {
    const a = one.replace(/^0+(?=\d)/, '');
    const b = other.replace(/^0+(?=\d)/, '');
    return a.length !== b.length ? a.length - b.length : a < b ? -1 : a > b ? 1 : 0;
}
