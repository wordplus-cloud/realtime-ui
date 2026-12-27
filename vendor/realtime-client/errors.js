export class RealtimeError extends Error {
    constructor(code) {
        super(code);
        this.code = code;
        this.name = 'RealtimeError';
    }
}
