export const STILL = { from: 3, until: 2 };
const covers = new WeakMap();
export function cover(video) {
    if (covers.has(video) || typeof document === 'undefined' || !video.parentNode || !video.videoWidth || !video.offsetWidth)
        return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, video.offsetWidth * (window.devicePixelRatio || 1) / video.videoWidth);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    try {
        const pen = canvas.getContext('2d');
        if (!pen)
            return;
        pen.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
    catch (e) {
        return;
    }
    const is = getComputedStyle(video);
    Object.assign(canvas.style, {
        position: 'absolute', margin: '0', boxSizing: 'border-box', pointerEvents: 'none',
        left: video.offsetLeft + 'px', top: video.offsetTop + 'px', width: video.offsetWidth + 'px', height: video.offsetHeight + 'px',
        objectFit: is.objectFit, objectPosition: is.objectPosition, borderRadius: is.borderRadius, transform: is.transform, zIndex: is.zIndex,
    });
    canvas.setAttribute('aria-hidden', 'true');
    video.parentNode.insertBefore(canvas, video.nextSibling);
    covers.set(video, canvas);
}
export function uncover(video) {
    covers.get(video)?.remove();
    covers.delete(video);
}
