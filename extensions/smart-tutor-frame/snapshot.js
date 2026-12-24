// Adapted from Screenshot YouTube Video 0.7.69.0, src/utils/dom/snapshot.js
const snapshot = ((video, callback) => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const scale = Math.min(1, 1280/video.videoWidth, 960/video.videoHeight);
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  canvas.width = w;
  canvas.height = h;
  context.fillRect(0, 0, w, h);
  context.drawImage(video, 0, 0, w, h);
  canvas.toBlob(callback, "image/jpeg", 0.86);
});
