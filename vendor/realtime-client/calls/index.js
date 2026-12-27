export { P2PCallSession } from "./session.js";
export { leaveUnjoined } from "./signaling.js";
export { RemoteMediaTrack } from "./remote-track.js";
export { SfuReporter } from "./sfu-report.js";
export { probeCodecCaps, roomPublishCodec } from "./codecs.js";
export { cameraCodecFor, screenCodecFor, screenCodecOrder, roomCallCodec, roomCallChoice, hardwareFromCaps, backupFor, cameraPublish, cameraMaxHeight, fitCameraTrack, fasterCameraMode, CAMERA_MIN_FPS, screenPublish, screenVideoMode, directScreenMode, applyScreenVideoMode, roomPixelDensity, UPLOAD_MOST_KBPS, SCREEN_ENCODING, SCREEN_CONTENT_HINT, DIRECT_SCREEN_CONTENT_HINT, SCREEN_SCALABILITY_MODE_SVC, SCREEN_DEGRADATION, SCREEN_DEGRADATION_VIDEO, DEFAULT_CAMERA_POLICY, DEFAULT_SCREEN_POLICY } from "./room-publish.js";
export { ROOM_UPLOAD_MOST_KBPS, tryRoomUpload } from "./room-upload.js";
export { droppedHardwareCodecs, rememberDroppedHardware, HARDWARE_DROPS_KEY } from "./room-publish.js";
export { watchCameraEncoder, dropsFrames, cpuHeld, readingsFor, hardwareReading, readEncoder, layerEncoders } from "./encoder-watch.js";
export { watchRoomMic } from "./mic-ceiling.js";
export { PictureSteps, stepCaps, stepFitting, lowerCaps, CAMERA_STEPS, SCREEN_STEPS, PICTURE_DOWN_MS, PICTURE_UP_MS, PICTURE_RELAPSE_MS, PICTURE_UP_MAX_MS, PICTURE_FIT } from "./picture-steps.js";
export { UploadJam, jamReading, JAM_RTT_MS, JAM_UNANSWERED_MS, JAM_FOR_MS, JAM_CLEAR_RTT_MS, JAM_CLEAR_MS } from "./upload-jam.js";
export { cameraCodecOrder, cameraCodecRecord, cameraCodecRecords, cameraFinding, rememberCameraCodec, droppedCameraCodecs, heavySoftwareCodecs, cameraCheckPassed, browserVersion, windowsDesktopChromium, legacyCamera, uncheckedBrowser, knownAdapter, CAMERA_CODECS_KEY, CAMERA_CODEC_KEEP_MS } from "./room-publish.js";
export { choiceHeight, vp9Height, VP9_TOP_HEIGHT, CAMERA_STEP_DOWN_HEIGHT } from "./room-publish.js";
export { fitsLower, CHECK_INFER_HEADROOM } from "./camera-check.js";
export { stepDownCamera, stepsDown } from "./camera-adapt.js";
export { cameraTune, cameraRules, cameraRuleFor, cameraRuleOrder, cameraEnvironment, gpuMaker, CAMERA_TUNE_DEFAULTS, CAMERA_TUNE_RANGES, DEFAULT_CAMERA_RULES } from "./room-publish.js";
export { checkedCameraChoice, todaysCameraChoice, measureCameraEncoder, judgeEncoder, cameraCheckRunning, onCameraCheck, meshCameraReport, reportMeshCamera, graphicsAdapter, CAMERA_CHECK_BUDGET_MS, CAMERA_CHECK_POLL_MS, MESH_CAMERA_SWITCHES } from "./camera-check.js";
export { CameraSwitchGuard, CameraOptimizing, switchCameraCodec, nextCameraChoice, encodeCameraState, decodeCameraState, CAMERA_STATE_TOPIC, CAMERA_SWITCHES_MAX, CAMERA_SWITCH_GAP_MS, CAMERA_SWITCH_WARMUP_MS, CAMERA_REPUBLISH_TIMEOUT_MS, CAMERA_OPTIMIZING_MAX_MS, CAMERA_ANNOUNCE_TIMEOUT_MS } from "./camera-adapt.js";
export { setCallPlatform, defaultPlatform } from "./platform.js";
export { syncPair, playoutLag, audioOutputDelay, closeAudioOutput, LIP_SYNC } from "./lip-sync.js";
export { callPolicy, settingNumber, settingFlag, settingWord, screenEncoding, prepareRoomScreen, applyScreenSettings, micPublish, screenAudioPublish, micCapture, cameraCapture, screenCapture, connectGiveUpMs, cameraPublishChanged, screenPublishChanged, applyNowDelayMs } from "./room-publish.js";
export { checkNumbers } from "./camera-check.js";
export { watchNumbers } from "./encoder-watch.js";
export { lipSyncNumbers } from "./lip-sync.js";
export { roomSettings, roomPolicy, applyViewSettings } from "./room-settings.js";
export { StallWatch } from "./stall-watch.js";
export { awayFor, AWAY_MS, AWAY_LEFT_MS, BYE_KEEP_MS, BYE_TOPIC } from "./away.js";
function transportOverride() {
    try {
        const value = window.localStorage.getItem('bm_call_transport');
        return value === 'p2p' || value === 'sfu' ? value : null;
    }
    catch (e) {
        return null;
    }
}
export function supportsP2P() {
    if (typeof RTCPeerConnection === 'undefined')
        return false;
    const override = transportOverride();
    if (override)
        return override === 'p2p';
    return true;
}
export function callTransport() {
    return supportsP2P() ? 'p2p' : 'sfu';
}
