import type { AllowedMimeType } from './schema.js';

/**
 * Magic-byte sniffing: confirms an uploaded file really is the type it claims,
 * so a script or executable cannot be smuggled in with a fake MIME type.
 */
const ascii = (bytes: Uint8Array, start: number, end: number): string =>
  String.fromCharCode(...bytes.subarray(start, end));
const byte = (hex: string): number => Number.parseInt(hex, 16);
const JPEG_SIGNATURE = [byte('ff'), byte('d8'), byte('ff')] as const;
const PNG_SIGNATURE = [
  byte('89'),
  byte('50'),
  byte('4e'),
  byte('47'),
  byte('0d'),
  byte('0a'),
  byte('1a'),
  byte('0a'),
] as const;
const WEBM_SIGNATURE = [byte('1a'), byte('45'), byte('df'), byte('a3')] as const;
const ID3_SIGNATURE = [byte('49'), byte('44'), byte('33')] as const;
const BYTE_0 = 0;
const BYTE_1 = 1;
const BYTE_4 = 4;
const BYTE_8 = 8;
const BYTE_12 = 12;
const BYTE_24 = 24;
const MPEG_FRAME_MASK = byte('e0');

const startsWith = (bytes: Uint8Array, sig: readonly number[]): boolean => sig.every((b, i) => bytes[i] === b);

const SNIFFERS: Readonly<Record<AllowedMimeType, (b: Uint8Array) => boolean>> = {
  'image/jpeg': (b) => startsWith(b, JPEG_SIGNATURE),
  'image/png': (b) => startsWith(b, PNG_SIGNATURE),
  'image/webp': (b) => ascii(b, BYTE_0, BYTE_4) === 'RIFF' && ascii(b, BYTE_8, BYTE_12) === 'WEBP',
  'application/pdf': (b) => ascii(b, BYTE_0, BYTE_4 + 1) === '%PDF-',
  'audio/webm': (b) => startsWith(b, WEBM_SIGNATURE),
  'audio/ogg': (b) => ascii(b, BYTE_0, BYTE_4) === 'OggS',
  'audio/wav': (b) => ascii(b, BYTE_0, BYTE_4) === 'RIFF' && ascii(b, BYTE_8, BYTE_12) === 'WAVE',
  'audio/mp4': (b) => ascii(b, BYTE_4, BYTE_8) === 'ftyp',
  'audio/mpeg': (b) =>
    startsWith(b, ID3_SIGNATURE) ||
    (b[BYTE_0] === byte('ff') && ((b[BYTE_1] ?? 0) & MPEG_FRAME_MASK) === MPEG_FRAME_MASK),
};

/** True when the first bytes of the base64 payload match the declared MIME type. */
export function matchesMagicBytes(mimeType: AllowedMimeType, base64: string): boolean {
  const head = Buffer.from(base64.slice(BYTE_0, BYTE_24), 'base64');
  return SNIFFERS[mimeType](new Uint8Array(head));
}
