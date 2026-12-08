import type { AllowedMimeType } from './schema.js';

/**
 * Magic-byte sniffing: confirms an uploaded file really is the type it claims,
 * so a script or executable cannot be smuggled in with a fake MIME type.
 */
/** RIFF containers (WEBP, WAVE) name their format after the 8-byte chunk header. */
const RIFF_FORMAT_OFFSET = 8;
const MP4_FORMAT_OFFSET = 4;
const MPEG_FRAME_OFFSET = 1;
const MPEG_FRAME_MASK = 0xe0;
const MPEG_SYNC_BYTE = 0xff;
/** Base64 characters to decode: 24 characters are 18 bytes, enough for every signature below. */
const SNIFF_BASE64_CHARS = 24;

/** True when the file starts with a binary signature, written as lowercase hex. */
function hasHexPrefix(head: Uint8Array, signature: string): boolean {
  return Buffer.from(head).toString('hex').startsWith(signature);
}

/** True when an ASCII marker appears at the given byte offset. */
function hasText(head: Uint8Array, marker: string, offset: number): boolean {
  return String.fromCharCode(...head.subarray(offset, offset + marker.length)) === marker;
}

const SNIFFERS: Readonly<Record<AllowedMimeType, (head: Uint8Array) => boolean>> = {
  'image/jpeg': (head) => hasHexPrefix(head, 'ffd8ff'),
  'image/png': (head) => hasHexPrefix(head, '89504e470d0a1a0a'),
  'image/webp': (head) => hasText(head, 'RIFF', 0) && hasText(head, 'WEBP', RIFF_FORMAT_OFFSET),
  'application/pdf': (head) => hasText(head, '%PDF-', 0),
  'audio/webm': (head) => hasHexPrefix(head, '1a45dfa3'),
  'audio/ogg': (head) => hasText(head, 'OggS', 0),
  'audio/wav': (head) => hasText(head, 'RIFF', 0) && hasText(head, 'WAVE', RIFF_FORMAT_OFFSET),
  'audio/mp4': (head) => hasText(head, 'ftyp', MP4_FORMAT_OFFSET),
  'audio/mpeg': (head) =>
    hasText(head, 'ID3', 0) ||
    (head[0] === MPEG_SYNC_BYTE && ((head[MPEG_FRAME_OFFSET] ?? 0) & MPEG_FRAME_MASK) === MPEG_FRAME_MASK),
};

/** True when the first bytes of the base64 payload match the declared MIME type. */
export function matchesMagicBytes(mimeType: AllowedMimeType, base64: string): boolean {
  const head = Buffer.from(base64.slice(0, SNIFF_BASE64_CHARS), 'base64');
  return SNIFFERS[mimeType](new Uint8Array(head));
}
