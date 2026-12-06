// @ts-check
/**
 * Intake file helpers: validation, base64 encoding and image downscaling.
 * The accepted MIME types and size limits come from GET /api/config (`limits`).
 */

import { lookup } from '../safe.js';

/** @typedef {import('../types.js').Limits} Limits */

/** Images over either bound are re-encoded as JPEG before upload. */
const DOWNSCALE = Object.freeze({ maxEdge: 1600, maxBytes: 1_572_864, quality: 0.85 });
/** The server keeps at most this many characters of a file name. */
const MAX_FILE_NAME_CHARS = 120;
const BYTE_UNITS = Object.freeze(['B', 'KB', 'MB', 'GB']);
const KILO = 1024;
/** JPEG has no alpha channel: transparent PNGs are flattened onto this colour. */
const JPEG_BACKGROUND = '#fff';

/** MIME type parameters such as `;codecs=opus`. */
const PARAMETERS = /;[\s\S]*$/;

/** Browser spellings of the allowed types. */
const ALIASES = Object.freeze({
  'image/jpg': 'image/jpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
});

/**
 * Canonical allowed MIME type (parameters like `;codecs=opus` stripped), or null if unsupported.
 * @param {string | null | undefined} type
 * @param {readonly string[]} allowed Usually `limits.allowedMimeTypes` from GET /api/config.
 * @returns {string | null}
 */
export function normalizeMimeType(type, allowed) {
  const base = String(type ?? '')
    .replace(PARAMETERS, '')
    .trim()
    .toLowerCase();
  const canonical = lookup(ALIASES, base) ?? base;
  return allowed.includes(canonical) ? canonical : null;
}

/**
 * Human readable size, e.g. `1.5 MB`.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!(bytes >= KILO)) {
    return `${Math.max(0, Math.round(bytes) || 0)} B`;
  }
  const unit = Math.min(BYTE_UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(KILO)));
  return `${Number((bytes / KILO ** unit).toFixed(1))} ${BYTE_UNITS[unit]}`;
}

/**
 * Why a file cannot be attached, or '' when it can.
 * @param {File} file
 * @param {string | null} mimeType Canonical type, null when unsupported.
 * @param {number} count Files already attached or accepted.
 * @param {Pick<Limits, 'maxFiles' | 'maxFileBytes'>} limits
 * @returns {string}
 */
function fileProblem(file, mimeType, count, limits) {
  if (count >= limits.maxFiles) {
    return `you can attach up to ${limits.maxFiles} files`;
  }
  if (!mimeType) {
    return 'unsupported type. Use JPEG, PNG, WEBP, PDF or audio';
  }
  if (file.size > limits.maxFileBytes) {
    return `${formatBytes(file.size)} is over the ${formatBytes(limits.maxFileBytes)} limit`;
  }
  if (file.size === 0) {
    return 'the file is empty';
  }
  return '';
}

/**
 * Validates files against type, size and count limits.
 * @param {ArrayLike<File>} files Newly added files.
 * @param {number} existingCount Files already attached.
 * @param {Pick<Limits, 'maxFiles' | 'maxFileBytes' | 'allowedMimeTypes'>} limits
 * @returns {{ accepted: { file: File, mimeType: string }[], errors: string[] }}
 */
export function validateFiles(files, existingCount, limits) {
  /** @type {{ file: File, mimeType: string }[]} */
  const accepted = [];
  /** @type {string[]} */
  const errors = [];
  for (const file of Array.from(files)) {
    const mimeType = normalizeMimeType(file.type, limits.allowedMimeTypes);
    const problem = fileProblem(file, mimeType, existingCount + accepted.length, limits);
    if (problem || !mimeType) {
      errors.push(`${file.name}: ${problem}.`);
    } else {
      accepted.push({ file, mimeType });
    }
  }
  return { accepted, errors };
}

/**
 * File name trimmed to the length the server accepts.
 * @param {string} name
 * @returns {string}
 */
export const safeFileName = (name) => (String(name ?? '').trim() || 'upload').slice(0, MAX_FILE_NAME_CHARS);

/**
 * Reads a Blob as base64 without the `data:…;base64,` prefix.
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
export function fileToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Whether an image is too large in pixels or bytes.
 * @param {number} width
 * @param {number} height
 * @param {number} bytes
 * @returns {boolean}
 */
export const shouldDownscale = (width, height, bytes) =>
  Math.max(width, height) > DOWNSCALE.maxEdge || bytes > DOWNSCALE.maxBytes;

/**
 * Dimensions that keep the aspect ratio and fit within `maxEdge`.
 * @param {number} width
 * @param {number} height
 * @param {number} [maxEdge]
 * @returns {{ width: number, height: number }}
 */
export function scaledSize(width, height, maxEdge = DOWNSCALE.maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Draws `bitmap` at `size` onto a white canvas and encodes it as JPEG.
 * @param {ImageBitmap} bitmap
 * @param {{ width: number, height: number }} size
 * @param {Document} doc Creates the canvas.
 * @returns {Promise<Blob | null>} null when the browser cannot draw on a canvas.
 */
function encodeJpeg(bitmap, { width, height }, doc) {
  const canvas = Object.assign(doc.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.resolve(null);
  }
  ctx.fillStyle = JPEG_BACKGROUND;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', DOWNSCALE.quality));
}

/**
 * Re-encodes large images as JPEG (long edge at most 1600 px).
 * Returns the original file when no change is needed or the browser cannot decode it.
 * @param {File} file
 * @param {Document} doc Creates the canvas the image is redrawn on.
 * @returns {Promise<File>}
 */
export async function downscaleImage(file, doc) {
  if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') {
    return file;
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (!shouldDownscale(bitmap.width, bitmap.height, file.size)) {
      return file;
    }
    const blob = await encodeJpeg(bitmap, scaledSize(bitmap.width, bitmap.height), doc);
    return blob ? new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }) : file;
  } finally {
    bitmap.close();
  }
}
