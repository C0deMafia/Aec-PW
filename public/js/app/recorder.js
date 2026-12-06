// @ts-check
/** Minimal MediaRecorder wrapper for voice Intakes. */
import { errorName } from '../safe.js';

/** Hard limit for one voice note. */
export const MAX_RECORDING_MS = 120_000;
/** Preferred recording formats, best first. */
const TYPES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
]);
const FALLBACK_TYPE = 'audio/webm';
/** MIME type parameters such as `;codecs=opus`; the attached file keeps the bare type. */
const PARAMETERS = /;[\s\S]*$/;
/** MediaRecorder emits a chunk this often, so a crash loses at most this much audio. */
const CHUNK_MS = 1000;
/** How often `onTick` reports the elapsed time. */
const TICK_MS = 500;

/**
 * @typedef {object} Recording
 * @property {() => Promise<Blob>} stop Stops early; resolves like `done`.
 * @property {Promise<Blob>} done Resolves with the audio when recording ends (stop or time limit).
 */

/**
 * Whether the browser can record audio.
 * @param {Window} win
 * @returns {boolean}
 */
export const isRecordingSupported = (win) =>
  typeof MediaRecorder === 'function' && Boolean(win.navigator.mediaDevices?.getUserMedia);

/**
 * First supported recording MIME type, or '' to let the browser choose.
 * @param {{ isTypeSupported?(type: string): boolean } | undefined} [Recorder]
 * @returns {string}
 */
export const pickMimeType = (Recorder = globalThis.MediaRecorder) =>
  TYPES.find((type) => Recorder?.isTypeSupported?.(type)) ?? '';

/**
 * Plain-language message for a microphone failure.
 * @param {unknown} err
 * @returns {string}
 */
export function describeMicError(err) {
  const name = errorName(err);
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was blocked. Allow it in your browser settings, or type the situation instead.';
  }
  if (name === 'NotFoundError') {
    return 'No microphone was found. Connect one, or type the situation instead.';
  }
  return 'Recording could not start. Please type the situation or upload an audio file.';
}

/** @param {MediaStream} stream */
const releaseMic = (stream) => stream.getTracks().forEach((track) => track.stop());

/**
 * Promise for the recorded audio; `onEnd` runs once when recording stops or fails.
 * @param {MediaRecorder} recorder
 * @param {string} requestedType
 * @param {() => void} onEnd
 * @returns {Promise<Blob>}
 */
function collectAudio(recorder, requestedType, onEnd) {
  /** @type {Blob[]} */
  const chunks = [];
  return new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size) {
        chunks.push(event.data);
      }
    };
    recorder.onstop = () => {
      onEnd();
      const type = (recorder.mimeType || requestedType || FALLBACK_TYPE).replace(PARAMETERS, '');
      resolve(new Blob(chunks, { type }));
    };
    recorder.onerror = (event) => {
      onEnd();
      reject('error' in event && event.error instanceof Error ? event.error : new Error('Recording failed'));
    };
  });
}

/**
 * Creates and starts a recorder. On failure the microphone is released before the error is rethrown,
 * so it is never left on when recording could not start.
 * @param {MediaStream} stream
 * @param {() => void} onEnd
 * @returns {{ recorder: MediaRecorder, done: Promise<Blob> }}
 */
function openRecorder(stream, onEnd) {
  try {
    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const done = collectAudio(recorder, mimeType, onEnd);
    recorder.start(CHUNK_MS);
    return { recorder, done };
  } catch (err) {
    releaseMic(stream);
    throw err;
  }
}

/**
 * Starts recording; stops automatically after `maxMs`. Microphone permission errors reject.
 * @param {Window} win Provides the microphone and owns the tick and time-limit timers.
 * @param {{ maxMs?: number, onTick?: (elapsedMs: number) => void }} [options]
 * @returns {Promise<Recording>}
 */
export async function startRecording(win, { maxMs = MAX_RECORDING_MS, onTick } = {}) {
  const stream = await win.navigator.mediaDevices.getUserMedia({ audio: true });
  let ticker = 0;
  let limit = 0;
  const { recorder, done } = openRecorder(stream, () => {
    win.clearInterval(ticker);
    win.clearTimeout(limit);
    releaseMic(stream);
  });
  const stop = () => {
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    return done;
  };
  const startedAt = Date.now();
  ticker = win.setInterval(() => onTick?.(Date.now() - startedAt), TICK_MS);
  limit = win.setTimeout(stop, maxMs);
  return { stop, done };
}
