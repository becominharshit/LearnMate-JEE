export const ALLOWED_RASTER_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const RASTER_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp';
export const PDF_AND_RASTER_ACCEPT = 'application/pdf,.pdf,image/png,image/jpeg,image/webp';

/**
 * Validates that an uploaded image is a safe raster image (PNG, JPEG, or WebP)
 * and rejects active SVG payloads (`image/svg+xml`) or renamed SVG files.
 */
export function isAllowedRasterImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = String(file.type || '').trim().toLowerCase();
  const name = String(file.name || '').trim().toLowerCase();
  if (mime === 'image/svg+xml' || name.endsWith('.svg') || name.endsWith('.svgz')) {
    return false;
  }
  if (mime) {
    return ALLOWED_RASTER_IMAGE_MIMES.has(mime);
  }
  return /\.(png|jpe?g|webp)$/i.test(name);
}

export function normalizeRasterImageMime(mimeType?: string): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const clean = String(mimeType || '').trim().toLowerCase();
  if (clean === 'image/png') return 'image/png';
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'image/webp') return 'image/webp';
  return null;
}
