// @ts-check
/**
 * The Record voice note toggle. The accessible name stays "Record voice note"; the state is exposed
 * through aria-pressed. A finished recording is attached like any other file.
 */
import { MAX_RECORDING_MS, describeMicError, isRecordingSupported, startRecording } from '../recorder.js';

/**
 * @typedef {import('./attachments.js').Attachments} Attachments
 * @typedef {import('./elements.js').Elements} Elements
 * @typedef {import('./status.js').Status} Status
 */

const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/**
 * Elapsed time as `m:ss`.
 * @param {number} ms
 * @returns {string}
 */
export const clock = (ms) =>
  `${Math.floor(ms / MS_PER_MINUTE)}:${String(Math.floor(ms / MS_PER_SECOND) % SECONDS_PER_MINUTE).padStart(2, '0')}`;

/**
 * File extension for a recorded audio type.
 * @param {string} mimeType
 * @returns {'m4a' | 'ogg' | 'webm'}
 */
export function audioExtension(mimeType) {
  if (mimeType.includes('mp4')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'webm';
}

/**
 * @param {{ els: Pick<Elements, 'recordBtn' | 'recordLabel' | 'recordTimer'>, status: Status, attachments: Attachments }} deps
 */
export function createVoiceNote({ els, status, attachments }) {
  /** True while the microphone permission prompt is open. */
  let starting = false;
  /** @type {{ stop: () => Promise<Blob>, attached: Promise<void> } | null} */
  let recording = null;

  /** @param {number} elapsedMs */
  const showElapsed = (elapsedMs) => {
    els.recordTimer.textContent = `Recording ${clock(elapsedMs)} / ${clock(MAX_RECORDING_MS)}`;
  };

  /** @param {boolean} active */
  function setRecordingUi(active) {
    els.recordBtn.setAttribute('aria-pressed', String(active));
    els.recordTimer.hidden = !active;
    showElapsed(0);
  }

  /**
   * Waits for the recording to end and attaches it.
   * @param {Promise<Blob>} done
   */
  async function attachWhenDone(done) {
    try {
      const blob = await done;
      const name = `voice-note-${attachments.peekNextId()}.${audioExtension(blob.type)}`;
      await attachments.add([new File([blob], name, { type: blob.type })]);
      status.announce('Recording stopped and attached as a voice note.');
    } catch (err) {
      status.showError(describeMicError(err));
    } finally {
      recording = null;
      setRecordingUi(false);
    }
  }

  async function start() {
    starting = true;
    status.showError('');
    try {
      const { stop, done } = await startRecording({ onTick: showElapsed });
      setRecordingUi(true);
      status.announce('Recording started. Press Record voice note again to stop.');
      recording = { stop, attached: attachWhenDone(done) };
    } catch (err) {
      status.showError(describeMicError(err));
    } finally {
      starting = false;
    }
  }

  /** Starts or stops recording; clicks while the permission prompt is open are ignored. */
  function toggle() {
    if (recording) {
      void recording.stop();
      return;
    }
    if (!starting) void start();
  }

  /** Stops an active recording and resolves once it is attached (resolves at once when idle). */
  async function finish() {
    if (!recording) return;
    const { stop, attached } = recording;
    void stop();
    await attached;
  }

  function bind() {
    if (!isRecordingSupported()) {
      els.recordBtn.disabled = true;
      els.recordLabel.textContent = 'Voice recording not supported in this browser';
    }
    els.recordBtn.addEventListener('click', toggle);
  }

  return {
    finish,
    bind,
    /** @returns {boolean} Whether a recording is in progress. */
    isRecording: () => recording !== null,
  };
}

/** @typedef {ReturnType<typeof createVoiceNote>} VoiceNote */
