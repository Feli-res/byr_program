const COMPRESSIBLE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_EDGE = 1600;
const BACKEND_MAX_EDGE = 4096;
const QUALITY = 0.82;

const MIME_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/**
 * Compute proportional target dimensions bounded by maxEdge on the longer side.
 */
export function computeTargetDimensions(width, height, maxEdge = MAX_EDGE) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid image dimensions');
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width: Math.round(width), height: Math.round(height), resized: false };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/**
 * Rewrite a filename's extension to match the encoded MIME type required by backend validation.
 */
export function rewriteExtension(filename, mimeType) {
  const ext = MIME_EXT[mimeType];
  if (!ext) return filename;
  const base = (filename || 'image').replace(/\.[^./\\]+$/, '');
  return `${base || 'image'}.${ext}`;
}

/**
 * Decide whether to replace the original file with the re-encoded blob.
 */
export function shouldUseCompressed({ origWidth, origHeight, origSize, compressedSize }) {
  if (!Number.isFinite(compressedSize) || compressedSize <= 0) return false;
  if (Math.max(origWidth, origHeight) > BACKEND_MAX_EDGE) return true;
  return compressedSize < origSize;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = url;
  });
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Resize and compress JPEG/PNG/WebP images in the browser before uploading.
 * Falls back to the original file if compression does not reduce size or is unsupported.
 */
export async function compressImageForUpload(file, purpose) {
  if (
    !file ||
    purpose === 'post_pdf' ||
    !COMPRESSIBLE_TYPES.has(file.type) ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined'
  ) {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const origWidth = img.naturalWidth || img.width;
    const origHeight = img.naturalHeight || img.height;
    const target = computeTargetDimensions(origWidth, origHeight, MAX_EDGE);

    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, target.width, target.height);

    let blob = await canvasToBlob(canvas, 'image/webp', QUALITY);
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', QUALITY);
    }
    if (!blob || !MIME_EXT[blob.type]) return file;

    if (!shouldUseCompressed({
      origWidth,
      origHeight,
      origSize: file.size,
      compressedSize: blob.size,
    })) {
      return file;
    }

    return new File([blob], rewriteExtension(file.name, blob.type), {
      type: blob.type,
      lastModified: file.lastModified || Date.now(),
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
