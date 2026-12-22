// Web version of videoFrames.ts: expo-video-thumbnails and expo-file-system
// don't work in a browser, so frames are drawn from a <video> onto a <canvas>.

const videos = new Map<string, Promise<HTMLVideoElement>>();

function loadVideo(uri: string): Promise<HTMLVideoElement> {
  let p = videos.get(uri);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.onloadeddata = () => resolve(video);
      video.onerror = () => reject(new Error('Could not read the video'));
      video.src = uri;
      video.load();
    });
    videos.set(uri, p);
  }
  return p;
}

function seek(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.onerror = () => reject(new Error('Could not read the video'));
    video.currentTime = Math.min(seconds, Math.max(0, (video.duration || seconds) - 0.05));
  });
}

/** A still frame of the video at `timeMs`, as a JPEG data URI and its width. */
export async function grabFrame(uri: string, timeMs: number): Promise<{ uri: string; width: number }> {
  const video = await loadVideo(uri);
  await seek(video, timeMs / 1000);
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.width) throw new Error('Could not read the video');
  ctx.drawImage(video, 0, 0);
  return { uri: canvas.toDataURL('image/jpeg', 0.8), width: canvas.width };
}

/** The video's bytes, ready to upload. */
export async function readVideoBytes(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  return res.arrayBuffer();
}
