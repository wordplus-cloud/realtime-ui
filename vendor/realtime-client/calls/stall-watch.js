export class StallWatch {
    constructor() {
        this.verdicts = new Map();
    }
    read(streams, dry) {
        const stopped = new Map();
        for (const stream of streams) {
            if (!stream.expected)
                continue;
            const sender = stopped.get(stream.who) ?? {};
            sender[stream.kind] = (sender[stream.kind] ?? true) && dry.has(stream.id);
            stopped.set(stream.who, sender);
        }
        const next = new Map();
        stopped.forEach((sender, who) => {
            if (sender.microphone === true && sender.camera !== false) {
                next.set(who, 'all');
            }
            else if (sender.camera === true) {
                next.set(who, 'video');
            }
        });
        return this.replace(next);
    }
    of(who) {
        return this.verdicts.get(who) ?? null;
    }
    clear() {
        return this.replace(new Map());
    }
    replace(next) {
        const changed = new Map();
        this.verdicts.forEach((verdict, who) => {
            if (next.get(who) !== verdict)
                changed.set(who, next.get(who) ?? null);
        });
        next.forEach((verdict, who) => {
            if (this.verdicts.get(who) !== verdict)
                changed.set(who, verdict);
        });
        this.verdicts = next;
        return changed;
    }
}
