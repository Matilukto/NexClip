// A Scene loads this with <script src="/nc-video.js"> to draw a Video file from its Project (ADR 0007).
// ncVideo(src) -> { ready, duration, width, height, frameAt(t) }. The decoding is openVideo in src/renderer/video/nc-video.ts,
// which src/renderer/main.ts puts on the NexClip page around the Scene as window.nexclipVideo.
window.ncVideo = (src) => {
  if (typeof top.nexclipVideo !== 'function') throw new Error('ncVideo works only in a Scene that NexClip opened')
  const video = top.nexclipVideo(new URL(src, location.href).href)
  addEventListener('pagehide', () => video.close())
  return video
}
