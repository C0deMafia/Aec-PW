// @ts-check
/**
 * The Record voice note toggle. The accessible name stays "Record voice note"; the state is exposed
 * through aria-pressed. A finished recording is attached like any other file.
 */
import { MAX_RECORDING_MS, describeMicError, isRecordingSupported, startRecording } from './recorder.js';
import { errorName } from '../safe.js';

/**
 * @typedef {import('./attachments.js').Attachments} Attachments
 * @typedef {import('./elements.js').Elements} Elements
 * @typedef {import('./status.js').Status} Status
 */

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MS_PER_MINUTE = MS_PER_SECOND * SECONDS_PER_MINUTE;
/** Seconds always show two digits, e.g. `0:05`. */
const SECOND_DIGITS = 2;
const PERMISSION_ERROR_NAMES = new Set(['NotAllowedError', 'SecurityError']);
const VOICE_SAVE_ERROR = 'The voice note could not be saved. Please record again or type the situation.';

/** @param {unknown} err */
const isPermissionError = (err) => PERMISSION_ERROR_NAMES.has(String(errorName(err)));

/**
 * Elapsed time as `m:ss`.
 * @param {number} ms
 * @returns {string}
 */
export const clock = (ms) =>
  `${Math.floor(ms / MS_PER_MINUTE)}:${String(Math.floor(ms / MS_PER_SECOND) % SECONDS_PER_MINUTE).padStart(SECOND_DIGITS, '0')}`;

/**
 * File extension for a recorded audio type.
 * @param {string} mimeType
 * @returns {'m4a' | 'ogg' | 'webm'}
 */
export function audioExtension(mimeType) {
  if (mimeType.includes('mp4')) {
    return 'm4a';
  }
  if (mimeType.includes('ogg')) {
    return 'ogg';
  }
  return 'webm';
}

/**
 * @typedef {{ els: Pick<Elements, 'recordBtn' | 'recordLabel' | 'recordTimer'>, status: Status, attachments: Attachments, win: Window }} VoiceDeps
 * @typedef {{ stop: () => Promise<Blob>, attached: Promise<void> }} Recording
 * @typedef {{ starting: boolean, recording: Recording | null }} VoiceState `starting` is true while the permission prompt is open.
 */

/**
 * The record button's pressed state and the elapsed-time label.
 * @param {VoiceDeps['els']} els
 */
function createRecordUi(els) {
  /** @param {number} elapsedMs */
  const showElapsed = (elapsedMs) => {
    els.recordTimer.textContent = `Recording ${clock(elapsedMs)} / ${clock(MAX_RECORDING_MS)}`;
  };
  /** @param {boolean} active */
  const setActive = (active) => {
    els.recordBtn.setAttribute('aria-pressed', String(active));
    els.recordTimer.hidden = !active;
    showElapsed(0);
  };
  return { showElapsed, setActive };
}

/**
 * Waits for the recording to end and attaches it.
 * @param {VoiceDeps} deps
 * @param {ReturnType<typeof createRecordUi>} ui
 * @param {VoiceState} state
 * @param {Promise<Blob>} done
 */
async function attachWhenDone({ status, attachments }, ui, state, done) {
  try {
    const blob = await done;
    const name = `voice-note-${attachments.peekNextId()}.${audioExtension(blob.type)}`;
    await attachments.add([new File([blob], name, { type: blob.type })]);
    status.announce('Recording stopped and attached as a voice note.');
  } catch {
    status.showError(VOICE_SAVE_ERROR);
  } finally {
    state.recording = null;
    ui.setActive(false);
  }
}

/**
 * Asks for the microphone and starts recording.
 * @param {VoiceDeps} deps
 * @param {ReturnType<typeof createRecordUi>} ui
 * @param {VoiceState} state
 */
async function start(deps, ui, state) {
  state.starting = true;
  deps.status.showError('');
  try {
    const { stop, done } = await startRecording(deps.win, { onTick: ui.showElapsed });
    ui.setActive(true);
    deps.status.announce('Recording started. Press Record voice note again to stop.');
    state.recording = { stop, attached: attachWhenDone(deps, ui, state, done) };
  } catch (err) {
    deps.status.showError(isPermissionError(err) ? describeMicError(err) : VOICE_SAVE_ERROR);
  } finally {
    state.starting = false;
  }
}

/**
 * The voice note controller.
 * @param {VoiceDeps} deps
 */
export function createVoiceNote(deps) {
  const { els, win } = deps;
  const ui = createRecordUi(els);
  /** @type {VoiceState} */
  const state = { starting: false, recording: null };

  /** Starts or stops recording; clicks while the permission prompt is open are ignored. */
  function toggle() {
    if (state.recording) {
      void state.recording.stop();
    } else if (!state.starting) {
      void start(deps, ui, state);
    }
  }

  return {
    /** Stops an active recording and resolves once it is attached (resolves at once when idle). */
    async finish() {
      if (!state.recording) {
        return;
      }
      const { stop, attached } = state.recording;
      void stop();
      await attached;
    },
    /**
     * Wires the record button (disabled when recording is unsupported).
     * @param {AbortSignal} signal Removes every listener when aborted.
     */
    bind(signal) {
      if (!isRecordingSupported(win)) {
        els.recordBtn.disabled = true;
        els.recordLabel.textContent = 'Voice recording not supported in this browser';
      }
      els.recordBtn.addEventListener('click', toggle, { signal });
    },
    /** @returns {boolean} Whether a recording is in progress. */
    isRecording: () => state.recording !== null,
  };
}

/** @typedef {ReturnType<typeof createVoiceNote>} VoiceNote */
