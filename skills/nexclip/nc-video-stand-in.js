// For the still and final checks only, in a plain browser where NexClip's /nc-video.js does not load:
// await page.addInitScript({ path: '<the folder that holds this file>/nc-video-stand-in.js' })
// Same shape as ncVideo in NexClip, built on <video> seeking. Good for a still; NexClip's own decoder draws the Export.
window.ncVideo = (src) => {
  const v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src })
  const video = {
    ready: new Promise((ok, fail) => {
      v.onloadeddata = ok
      v.onerror = () => fail(new Error('ncVideo stand-in: cannot load ' + src))
    }).then(() => void Object.assign(video, { duration: v.duration, width: v.videoWidth, height: v.videoHeight })),
  }
  let queue = video.ready // one seek at a time, after the load, or a second call would take the first one's seeked
  video.frameAt = (t) =>
    (queue = queue.then(
      () =>
        new Promise((ok, fail) => {
          v.onseeked = () => ok(v)
          v.onerror = () => fail(new Error('ncVideo stand-in: cannot seek ' + src))
          v.currentTime = Math.min(Math.max(0, t), v.duration)
        }),
    ))
  return video
}
