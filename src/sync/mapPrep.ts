/**
 * The map picture sent to remote players: re-encoded as WebP at the same size when that makes it noticeably smaller
 * (big PNG maps often shrink to a fraction). Same size matters: the grid and tokens are placed in picture pixels.
 */
const SMALL_ENOUGH = 1_000_000;

export async function prepareMapForPlayers(blob: Blob): Promise<Blob> {
  if (blob.size <= SMALL_ENOUGH || blob.type === 'image/webp' || typeof createImageBitmap === 'undefined') return blob;
  try {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    const webp = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.88));
    canvas.width = canvas.height = 0;
    return webp && webp.type === 'image/webp' && webp.size < blob.size * 0.8 ? webp : blob;
  } catch {
    return blob;
  }
}
