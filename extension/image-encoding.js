export async function encodeBitmap(bitmap, type = 'image/webp') {
  try {
    let scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    for (const quality of [0.92, 0.84, 0.76]) {
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale)));
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let blob = await canvas.convertToBlob({ type, quality });
      // Retain sharp text in screenshots. Only flatten transparency if a
      // lossless screen capture is too large for the CLI.
      if (type === 'image/png' && blob.size > 1024 * 1024) {
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      }
      if (blob.size <= 1024 * 1024) {
        const reader = new FileReader();
        return await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
      }
      scale *= 0.75;
    }
    throw new Error('图片压缩后仍超过 1 MB，请缩小后重试。');
  } finally {
    bitmap.close();
  }
}
