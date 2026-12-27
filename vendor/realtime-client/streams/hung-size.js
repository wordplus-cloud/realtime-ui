import { isHardwareEncoder, layerEncoders } from "../calls/encoder-watch.js";
const LOOK_MS = 1000;
const HUNG_MS = 3000;
const HUNG_FRAMES = 10;
const AGAIN_MS = 10000;
const AGAIN_MOST_MS = 5 * 60000;
const KEPT_MS = 60000;
export function sizeLook(report, rids = []) {
    let captured = null;
    const encoded = {};
    report.forEach((stat) => {
        if (stat.type === 'media-source' && typeof stat.frames === 'number')
            captured = stat.frames;
        if (stat.type !== 'outbound-rtp' || typeof stat.framesEncoded !== 'number')
            return;
        const rid = String(stat.rid ?? '');
        if (stat.active === false || !(stat.targetBitrate > 0))
            return;
        if (isHardwareEncoder(layerEncoders(String(stat.encoderImplementation ?? ''), rids).get(rid) ?? ''))
            encoded[rid] = stat.framesEncoded;
    });
    return captured === null ? null : { captured, encoded };
}
export class HungSizes {
    constructor() {
        this.sizes = new Map();
        this.tried = new Map();
    }
    look(now, look) {
        for (const rid of this.sizes.keys())
            if (!(rid in look.encoded))
                this.sizes.delete(rid);
        const hung = [];
        for (const [rid, frames] of Object.entries(look.encoded)) {
            const was = this.sizes.get(rid);
            if (!was || frames !== was.frames) {
                this.sizes.set(rid, { frames, captured: look.captured, at: now });
                continue;
            }
            if (now - was.at < HUNG_MS || look.captured - was.captured < HUNG_FRAMES)
                continue;
            const tried = this.tried.get(rid);
            if (tried && now - tried.at < tried.wait)
                continue;
            const again = tried && was.at - tried.at < KEPT_MS;
            this.tried.set(rid, { at: now, wait: again ? Math.min(tried.wait * 2, AGAIN_MOST_MS) : AGAIN_MS });
            hung.push(rid);
        }
        return hung;
    }
}
const REFUSED_MS = 100;
const REFUSED_MOST = 20;
export async function putOnAgain(sender, rid) {
    const to = async (active) => {
        const params = sender.getParameters();
        const size = params.encodings.find((e) => (e.rid ?? '') === rid);
        if (!size || (size.active !== false) === active)
            return false;
        size.active = active;
        await sender.setParameters(params);
        return true;
    };
    try {
        if (!await to(false))
            return false;
    }
    catch (e) {
        return false;
    }
    for (let i = 0; i < REFUSED_MOST; i++) {
        try {
            await to(true);
            return true;
        }
        catch (e) {
            await new Promise((done) => setTimeout(done, REFUSED_MS));
        }
    }
    return false;
}
export function watchSizes(senders, onHung = () => { }) {
    let watched = new Map();
    let busy = false;
    const look = async () => {
        const now = senders();
        watched = new Map(now.map((sender) => [sender, watched.get(sender) ?? new HungSizes()]));
        for (const [sender, sizes] of watched) {
            try {
                const on = sender.getParameters().encodings.filter((e) => e.active !== false).map((e) => e.rid ?? '');
                const seen = sizeLook(await sender.getStats(), on);
                if (!seen)
                    continue;
                for (const rid of sizes.look(Date.now(), seen))
                    if (await putOnAgain(sender, rid))
                        onHung(sender, rid);
            }
            catch (e) { }
        }
    };
    const timer = setInterval(() => {
        if (busy)
            return;
        busy = true;
        void look().finally(() => { busy = false; });
    }, LOOK_MS);
    return () => clearInterval(timer);
}
