
import { fileName, sendDownload } from './documents.mjs';

export async function downloadDrawnSheet(canvas, directory, entry) {
  const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!image) {
    throw new Error('图件生成失败');
  }
  sendDownload(image, fileName(directory, entry.id, 'png'));
}
