import { File } from 'expo-file-system';
import * as VideoThumbnails from 'expo-video-thumbnails';

/** A still frame of the video at `timeMs`, as a file URI and its width. */
export async function grabFrame(uri: string, timeMs: number): Promise<{ uri: string; width: number }> {
  const thumb = await VideoThumbnails.getThumbnailAsync(uri, { time: timeMs, quality: 0.7 });
  return { uri: thumb.uri, width: thumb.width };
}

/** The video's bytes, ready to upload. */
export async function readVideoBytes(uri: string): Promise<ArrayBuffer> {
  return new File(uri).arrayBuffer();
}
