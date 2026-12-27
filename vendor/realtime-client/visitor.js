export const VISITOR_HEADER = 'X-WordPlus-Visitor';
export const VISITOR_KEY = 'wordplus-visitor';
const TOKEN = /^[1-9][0-9]{0,18}\.[A-Za-z0-9_-]{16,128}$/;
export function visitorHeaders(given) {
    let token = '';
    try {
        if (given !== undefined && given !== null) {
            token = String((typeof given === 'function' ? given() : given) ?? '');
        }
        else {
            const shared = globalThis.wordplusVisitor;
            if (shared && typeof shared.token === 'function')
                token = String(shared.token() ?? '');
            if (!token)
                token = globalThis.localStorage?.getItem(VISITOR_KEY) ?? '';
        }
    }
    catch {
        token = '';
    }
    return TOKEN.test(token) ? { [VISITOR_HEADER]: token } : {};
}
