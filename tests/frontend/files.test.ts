// @vitest-environment jsdom
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ALLOWED_MIME_TYPES, MAX_FILE_BYTES, MAX_FILES } from '../../src/domain/schema.js';
import {
  downscaleImage,
  fileToBase64,
  formatBytes,
  normalizeMimeType,
  safeFileName,
  scaledSize,
  shouldDownscale,
  validateFiles,
} from '../../public/js/app/files.js';
import { SAMPLES, drawSampleImage } from '../../public/js/app/samples.js';
import { describeMicError, pickMimeType } from '../../public/js/app/recorder.js';

const MB = 1024 * 1024;
/** The limits GET /api/config serves. */
const LIMITS = { maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES, allowedMimeTypes: ALLOWED_MIME_TYPES };
const mime = (type: string | undefined) => normalizeMimeType(type, ALLOWED_MIME_TYPES);

function fakeFile(name: string, type: string, size: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('formatBytes', () => {
  it('formats bytes, kilobytes and megabytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * MB)).toBe('5 MB');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });
});

describe('normalizeMimeType', () => {
  it('accepts allowed types, strips codecs and maps aliases', () => {
    expect(mime('image/png')).toBe('image/png');
    expect(mime('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(mime('audio/x-wav')).toBe('audio/wav');
    expect(mime('IMAGE/JPG')).toBe('image/jpeg');
  });

  it('rejects unsupported or empty types', () => {
    expect(mime('text/html')).toBeNull();
    expect(mime('image/svg+xml')).toBeNull();
    expect(mime('')).toBeNull();
    expect(mime(undefined)).toBeNull();
    expect(mime('toString')).toBeNull();
  });
});

describe('validateFiles', () => {
  it('accepts valid files with their canonical MIME type', () => {
    const { accepted, errors } = validateFiles([fakeFile('scan.pdf', 'application/pdf', 2 * MB)], 0, LIMITS);
    expect(errors).toEqual([]);
    expect(accepted[0]?.mimeType).toBe('application/pdf');
  });

  it('rejects wrong type, oversize and empty files', () => {
    const { accepted, errors } = validateFiles(
      [
        fakeFile('page.html', 'text/html', 10),
        fakeFile('huge.png', 'image/png', 6 * MB),
        fakeFile('empty.jpg', 'image/jpeg', 0),
      ],
      0,
      LIMITS,
    );
    expect(accepted).toHaveLength(0);
    expect(errors[0]).toContain('unsupported type');
    expect(errors[1]).toContain('over the 5 MB limit');
    expect(errors[2]).toContain('empty');
  });

  it('enforces the file count across existing attachments', () => {
    const files = [1, 2, 3].map((n) => fakeFile(`p${String(n)}.jpg`, 'image/jpeg', 100));
    const { accepted, errors } = validateFiles(files, LIMITS.maxFiles - 1, LIMITS);
    expect(accepted).toHaveLength(1);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('up to 4 files');
  });

  it('honours limits supplied by the server config', () => {
    const { accepted, errors } = validateFiles([fakeFile('a.png', 'image/png', 2000)], 0, {
      ...LIMITS,
      maxFiles: 1,
      maxFileBytes: 1000,
    });
    expect(accepted).toHaveLength(0);
    expect(errors[0]).toContain('limit');
  });
});

describe('file encoding and downscaling helpers', () => {
  it('encodes a blob as base64 without the data URL prefix', async () => {
    await expect(fileToBase64(new Blob(['hello'], { type: 'text/plain' }))).resolves.toBe('aGVsbG8=');
  });

  it('rejects with the reader error when the blob cannot be read', async () => {
    const error = new DOMException('unreadable', 'NotReadableError');
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    vi.stubGlobal(
      'FileReader',
      class {
        error = error;
        onerror: (() => void) | null = null;
        readAsDataURL() {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    await expect(fileToBase64(new Blob(['x']))).rejects.toBe(error);
  });

  it('decides when to downscale and keeps the aspect ratio', () => {
    expect(shouldDownscale(1200, 800, 500_000)).toBe(false);
    expect(shouldDownscale(4000, 3000, 500_000)).toBe(true);
    expect(shouldDownscale(800, 600, 2 * MB)).toBe(true);
    expect(scaledSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('returns non-images unchanged', async () => {
    const pdf = fakeFile('a.pdf', 'application/pdf', 100);
    await expect(downscaleImage(pdf, document)).resolves.toBe(pdf);
  });

  it('re-encodes large images as JPEG within 1600 px', async () => {
    const close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })),
    );
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type) => {
      cb(new Blob(['jpg'], { type }));
    });
    const out = await downscaleImage(fakeFile('photo.png', 'image/png', 3 * MB), document);
    expect(out.name).toBe('photo.jpg');
    expect(out.type).toBe('image/jpeg');
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 1200);
    expect(close).toHaveBeenCalled();

    const small = fakeFile('small.png', 'image/png', 1000);
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 100, height: 100, close })),
    );
    await expect(downscaleImage(small, document)).resolves.toBe(small);
    vi.unstubAllGlobals();
  });

  it('keeps a large image as it is when the browser cannot draw on a canvas', async () => {
    const close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const photo = fakeFile('photo.png', 'image/png', 3 * MB);
    await expect(downscaleImage(photo, document)).resolves.toBe(photo);
    expect(close).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('trims long file names to the server limit', () => {
    expect(safeFileName('x'.repeat(200))).toHaveLength(120);
    expect(safeFileName('  ')).toBe('upload');
    expect(safeFileName(undefined as unknown as string)).toBe('upload');
  });
});

describe('recorder helpers', () => {
  it('picks the first supported recording type', () => {
    expect(pickMimeType({ isTypeSupported: (t: string) => t === 'audio/mp4' })).toBe('audio/mp4');
    expect(pickMimeType({ isTypeSupported: () => false })).toBe('');
  });

  it('explains microphone errors in plain language', () => {
    expect(describeMicError({ name: 'NotAllowedError' })).toContain('blocked');
    expect(describeMicError({ name: 'NotFoundError' })).toContain('No microphone');
    expect(describeMicError(new Error('x'))).toContain('could not start');
  });
});

describe('SAMPLES', () => {
  it('provides six distinct, well-formed fictional sample Intakes', () => {
    expect(SAMPLES).toHaveLength(6);
    expect(new Set(SAMPLES.map((s) => s.id)).size).toBe(6);
    for (const sample of SAMPLES) {
      expect(sample.title.length).toBeGreaterThan(3);
      expect(sample.text.length).toBeGreaterThan(20);
      expect(sample.text.length).toBeLessThanOrEqual(10_000);
    }
    expect(SAMPLES.filter((s) => s.liveCheck).map((s) => s.id)).toEqual(['flood-warning', 'traffic-weather']);
    const photo = SAMPLES.find((s) => s.image);
    expect(photo?.image?.name).toBe('prescription-sample.png');
    expect(photo?.image?.lines.join(' ')).toContain('(fictional)');
  });

  it('draws a sample image to a PNG blob', async () => {
    const fillText = vi.fn();
    const ctx = new Proxy({ fillText }, { get: (t, key) => (key === 'fillText' ? t.fillText : vi.fn()) });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type) => {
      cb(new Blob(['png'], { type }));
    });
    const blob = await drawSampleImage(['Rx', 'Allergy: Sulfa']);
    expect(blob?.type).toBe('image/png');
    expect(fillText).toHaveBeenCalledWith('Allergy: Sulfa', 0, 0);
  });

  it('returns null when canvas drawing is unavailable', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(drawSampleImage(['x'])).resolves.toBeNull();
  });
});
