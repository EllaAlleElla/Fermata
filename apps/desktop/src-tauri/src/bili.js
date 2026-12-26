function fermataTransport(initialVolume, at, initiallyPaused) {
  if (location.origin !== "https://player.bilibili.com") return;
  let current,
    ended = false,
    volume = initialVolume / 100,
    speed = 1,
    pendingSeek = at > 0 ? at : null;
  let waiting = true,
    paused = initiallyPaused,
    failed = false;
  function start(video) {
    waiting = false;
    video.volume = volume;
    video.muted = volume === 0;
    video.playbackRate = speed;
    video.play().catch((err) => {
      if (current !== video || paused || ended) return;
      if (err.name === "AbortError") waiting = true;
      else failed = true;
    });
  }
  window.__fermataTransport = (op, value) => {
    if (op === "volume") volume = Math.min(1, Math.max(0, value / 100));
    if (op === "speed") speed = Math.max(0.25, Math.min(4, value));
    if (op === "seek") {
      pendingSeek = Math.max(0, value);
      ended = false;
    }
    if (op === "pause") {
      paused = !!value;
      waiting = !paused;
      failed = false;
    }
    const video = document.querySelector("video");
    if (!video) return null;
    if (current !== video) {
      current = video;
      waiting = !paused;
      if (paused) video.pause();
      video.addEventListener("ended", () => {
        if (current === video) {
          ended = true;
          video.pause();
        }
      });
    }
    video.loop = false;
    if (op === "volume") {
      video.volume = volume;
      video.muted = !volume;
    }
    if (op === "speed") video.playbackRate = speed;
    if (op === "pause" && paused) video.pause();
    if (video.readyState >= 1) {
      if (pendingSeek != null) {
        video.currentTime = Math.min(pendingSeek, video.duration);
        pendingSeek = null;
      }
      if (waiting && !ended) start(video);
    } else if (waiting && (video.currentSrc || video.src)) start(video);
    if (ended && !video.paused) video.pause();
    return {
      error: !!video.error || failed,
      time: video.currentTime || 0,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      ended: ended || video.ended,
      idle: video.readyState < 2,
      paused: video.paused,
      width: video.videoWidth,
      volume: video.volume * 100,
    };
  };
}
