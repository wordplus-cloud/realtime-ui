import { callPolicy, roomPixelDensity } from "./room-publish.js";
export function roomSettings(room) {
    const s = room?.meshSettings;
    return s && s.rev >= 0 ? s : null;
}
export function roomPolicy(room) {
    return callPolicy(room?.meshCodecPolicy ?? null, roomSettings(room));
}
export function applyViewSettings(room, devicePixelRatio) {
    const settings = roomSettings(room);
    if (!room || !settings?.has('view.pixelDensityMax'))
        return;
    const pixelDensity = roomPixelDensity(devicePixelRatio, settings);
    const adaptive = room.options?.adaptiveStream;
    if (adaptive && typeof adaptive === 'object')
        adaptive.pixelDensity = pixelDensity;
    for (const participant of room.remoteParticipants?.values() ?? []) {
        for (const publication of participant.trackPublications?.values() ?? []) {
            const track = publication.track;
            if (publication.kind !== 'video' || !track || !track.adaptiveStreamSettings)
                continue;
            track.adaptiveStreamSettings = { ...track.adaptiveStreamSettings, pixelDensity };
        }
    }
}
