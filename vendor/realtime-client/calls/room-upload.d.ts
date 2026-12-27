import type { ScreenPublish } from "./room-publish.js";
/**
 * The most a room's upload may be tried for, kbit/s, while a screen goes out in several sizes: a direct call's is
 * UPLOAD_MOST_KBPS. Lower here, as a room's estimate is of the way to the node alone. Chrome sends a picture's packets
 * at about 2.5 times its estimate and the node passes them on as they come, so the wider the estimate, the harder the
 * bursts on a slow viewer's line. Measured 25 Dec 2026, a Mac's 1080p screen at a viewer on 3G (1.5 Mbit/s down, 1%
 * lost): 5.5 frames a second without a maximum (8 calls, 2.8 to 7.1), 4.3 with this one (7 calls, 1.4 to 7.0), and 0.1
 * and 0.4 with 20 and 60 Mbit/s (3 and 4 calls), a third of the packets lost. A viewer on a fast line had 23 frames
 * without, 25 with this one and 27 with 60.
 */
export declare const ROOM_UPLOAD_MOST_KBPS = 12000;
/**
 * Lets a room's upload be tried to ROOM_UPLOAD_MOST_KBPS while its screen goes out in several sizes, once its estimate
 * says it is wide (UPLOAD_WIDE_BPS), and leaves it to the browser otherwise. To be called as a screen is published,
 * before publishTrack(). Any later answer of the node's takes the maximum away again, as a track published or taken back
 * brings one, and so does the connection a full reconnect makes: the looking goes on while the screen does, and says it
 * again. A call without a microphone's section has nowhere to say it, and stays as the browser has it.
 *
 * Skip a screen sent in one picture. The node has nothing smaller to send to a slow
 * viewer, who on 7 Mbit/s was shown 0 to 3 frames a second with it and 7 to 9 without, while the screen itself gained
 * next to nothing (9.6 to 10 Mbit/s; the mesh lab, 24 Dec 2026). Two pictures (H.264, H.265) went from 4-6 to 9.
 */
export declare function tryRoomUpload(room: unknown, screen: Pick<ScreenPublish, 'simulcast'>): void;
