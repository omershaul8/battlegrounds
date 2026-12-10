/** A small picture of a map image (data URL) for campaign cards and scenario lists. Browser only. */
export async function makeThumb(blob: Blob, max = 320): Promise<string | undefined> {
  try {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.7);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return undefined;
  }
}
