// @ts-check
/**
 * The Intake composer: text counter, toggles, samples, and the submit flow
 * (build the request, show progress, then open the new card or explain the failure).
 */
import { closestOf } from '../dom.js';
import { renderProgress } from '../render/views.js';
import { renderEmergencyFallback } from '../render/card.js';
import { severityLabel } from '../render/labels.js';
import { SAMPLES, drawSampleImage } from './samples.js';
import { describeFailure, postAnalyze } from './api.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').AnalyzeFailure} AnalyzeFailure
 * @typedef {import('../types.js').AnalyzeRequest} AnalyzeRequest
 * @typedef {import('../types.js').PublicConfig} AppConfig
 * @typedef {import('../types.js').SampleIntake} SampleIntake
 * @typedef {import('./attachments.js').Attachments} Attachments
 * @typedef {import('./elements.js').Elements} Elements
 * @typedef {import('./settings.js').Settings} Settings
 * @typedef {import('./status.js').Status} Status
 * @typedef {import('./voice.js').VoiceNote} VoiceNote
 */

/** Progress steps (indexes into PROGRESS_STEPS). */
const STEP = Object.freeze({ reading: 0, structuring: 1, verifying: 2 });
/** The server usually starts verifying after this long; the progress list advances then. */
const VERIFY_STEP_DELAY_MS = 3500;
/** Location is rounded to 3 decimals (about 100 m) before it leaves the device. */
const LOCATION_PRECISION = 1000;
const GEOLOCATION_OPTIONS = Object.freeze({ timeout: 8000, maximumAge: 300_000 });
/** Heading level of the emergency fallback card under the composer's h1. */
const FALLBACK_TITLE_LEVEL = 2;
const FALLBACK_MESSAGE = 'We could not create an Action Card. If anyone is in danger, call now.';
const EMPTY_INTAKE = 'Describe the situation, record a voice note, or attach a file first.';

/** @param {number} n */
const formatCount = (n) => n.toLocaleString('en-US');
/** @param {number} value */
const roundCoordinate = (value) => Math.round(value * LOCATION_PRECISION) / LOCATION_PRECISION;

/**
 * Opt-in location. Resolves undefined when unavailable or denied.
 * @param {Navigator} nav
 * @returns {Promise<{ lat: number, lng: number } | undefined>}
 */
const getLocation = ({ geolocation }) =>
  new Promise((resolve) => {
    if (!geolocation) {
      return resolve(undefined);
    }
    geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: roundCoordinate(coords.latitude), lng: roundCoordinate(coords.longitude) }),
      () => resolve(undefined),
      GEOLOCATION_OPTIONS,
    );
  });

/** @param {HTMLElement} button */
const isPressed = (button) => button.getAttribute('aria-pressed') === 'true';

/**
 * @typedef {{
 *   els: Elements, doc: Document, win: Window, status: Status, settings: Settings, attachments: Attachments, voice: VoiceNote,
 *   config: () => AppConfig, showComposer: () => void, onCreated: (card: ActionCard) => void,
 * }} ComposerDeps
 * @typedef {ReturnType<typeof createComposerView>} ComposerView
 */

/**
 * Character counter, busy state and progress steps of the composer.
 * @param {Pick<ComposerDeps, 'els' | 'doc' | 'win' | 'config'>} deps
 */
function createComposerView({ els, doc, win, config }) {
  let busy = false;
  let stepTimer = 0;
  const updateCounter = () => {
    els.charCount.textContent = `${formatCount(els.text.value.length)} / ${formatCount(config().limits.maxTextChars)} characters`;
  };
  /** @param {number} step */
  const showStep = (step) => els.region.replaceChildren(renderProgress(step, doc));
  return {
    updateCounter,
    showStep,
    isBusy: () => busy,
    /** Applies the server's text limit (after GET /api/config). */
    applyLimits() {
      els.text.maxLength = config().limits.maxTextChars;
      updateCounter();
    },
    /** Shows "structuring" now and "verifying" once the server usually gets there. */
    startStructuring() {
      showStep(STEP.structuring);
      stepTimer = win.setTimeout(() => showStep(STEP.verifying), VERIFY_STEP_DELAY_MS);
    },
    /**
     * aria-disabled (not `disabled`) keeps focus on the button while busy; `busy` blocks re-submits.
     * @param {boolean} value
     */
    setBusy(value) {
      busy = value;
      els.submitBtn.setAttribute('aria-disabled', String(value));
      els.submitLabel.textContent = value ? 'Creating Action Card…' : 'Create Action Card';
      els.region.setAttribute('aria-busy', String(value));
      els.suggestions.hidden = value;
      win.clearTimeout(stepTimer);
    },
  };
}

/**
 * Fills the composer with a sample (and its generated image, if any).
 * @param {ComposerDeps} deps
 * @param {ComposerView} view
 * @param {SampleIntake} sample
 */
async function loadSample({ els, doc, status, attachments }, view, sample) {
  els.text.value = sample.text;
  els.liveBtn.setAttribute('aria-pressed', String(Boolean(sample.liveCheck)));
  view.updateCounter();
  status.showError('');
  status.setFieldError('');
  els.text.focus();
  let note = sample.liveCheck ? ' Live web check turned on.' : '';
  const blob = sample.image ? await drawSampleImage(sample.image.lines, doc) : null;
  if (sample.image && blob) {
    attachments.removeByName(sample.image.name);
    await attachments.add([new File([blob], sample.image.name, { type: 'image/png' })]);
    note += ` Sample image ${sample.image.name} attached.`;
  }
  status.announce(`Sample loaded: ${sample.title}.${note}`);
}

/**
 * Opens the composer (if needed) and loads sample `id`.
 * @param {ComposerDeps} deps
 * @param {ComposerView} view
 * @param {string} id
 */
function useSample(deps, view, id) {
  const sample = SAMPLES.find((candidate) => candidate.id === id);
  if (!sample) {
    return;
  }
  deps.showComposer();
  void loadSample(deps, view, sample);
}

/**
 * @param {ComposerDeps} deps
 * @returns {Promise<AnalyzeRequest>}
 */
async function buildRequest({ els, win, status, settings, attachments }) {
  /** @type {AnalyzeRequest} */
  const body = {
    files: await attachments.encode(),
    language: settings.language(),
    country: els.countrySelect.value,
    liveCheck: isPressed(els.liveBtn),
  };
  const text = els.text.value.trim();
  if (text) {
    body.text = text;
  }
  if (!isPressed(els.locationBtn)) {
    return body;
  }
  const location = await getLocation(win.navigator);
  if (location) {
    body.location = location;
  } else {
    status.announce('Location unavailable. Continuing without nearby services.');
  }
  return body;
}

/**
 * Shows the error and, when useful, the emergency number.
 * @param {ComposerDeps} deps
 * @param {AnalyzeFailure} failure
 */
function showFailure({ els, doc, status, settings }, failure) {
  const view = describeFailure(failure);
  status.showError(view.message, view.retryAfterMs);
  status.announce('');
  els.region.replaceChildren(
    ...(view.showFallback
      ? [renderEmergencyFallback(settings.selectedCountry(), FALLBACK_MESSAGE, doc, { level: FALLBACK_TITLE_LEVEL })]
      : []),
  );
}

/**
 * Resets the composer and hands the card over.
 * @param {ComposerDeps} deps
 * @param {ComposerView} view
 * @param {ActionCard} card
 */
function finish({ els, status, attachments, onCreated }, view, card) {
  els.text.value = '';
  attachments.clear();
  view.updateCounter();
  els.region.replaceChildren();
  onCreated(card);
  status.announce(`Action Card ready. Severity ${severityLabel(card.severity)}. ${card.summary ?? ''}`);
}

/**
 * Whether there is anything to submit; otherwise shows the field error and focuses the text box.
 * @param {ComposerDeps} deps
 */
function checkIntake({ els, status, attachments, voice }) {
  if (els.text.value.trim() || attachments.count() || voice.isRecording()) {
    status.setFieldError('');
    return true;
  }
  status.setFieldError(EMPTY_INTAKE);
  els.text.focus();
  return false;
}

/**
 * Submits the Intake: progress, POST /api/analyze, then the new card or the failure.
 * @param {ComposerDeps} deps
 * @param {ComposerView} view
 */
async function submit(deps, view) {
  if (view.isBusy()) {
    return;
  }
  deps.status.showError('');
  if (!checkIntake(deps)) {
    return;
  }
  view.setBusy(true);
  view.showStep(STEP.reading);
  await deps.voice.finish();
  if (!checkIntake(deps)) {
    view.setBusy(false);
    return;
  }
  await processSubmission(deps, view);
}

/**
 * Builds the request, sends it and shows the resulting card or server failure.
 * @param {ComposerDeps} deps
 * @param {ComposerView} view
 */
async function processSubmission(deps, view) {
  deps.status.announce('Analyzing your input. This usually takes 5–20 seconds…');
  let body;
  try {
    body = await buildRequest(deps);
  } catch {
    view.setBusy(false);
    deps.status.showError('Could not read an attached file. Remove it and try again.');
    return;
  }
  view.startStructuring();
  const result = await postAnalyze(body, deps.config().requestTimeoutMs);
  view.setBusy(false);
  if (result.card === undefined) {
    showFailure(deps, result);
    return;
  }
  finish(deps, view, result.card);
}

/**
 * Wires the text box, toggles, submit, retry and sample buttons.
 * @param {ComposerDeps} deps
 * @param {ComposerView} view
 * @param {AbortSignal} signal Removes every listener when aborted.
 */
function bindComposer(deps, view, signal) {
  const { els, doc, status } = deps;
  const options = { signal };
  const send = () => void submit(deps, view);
  const onInput = () => {
    view.updateCounter();
    if (els.text.value.trim()) {
      status.setFieldError('');
    }
  };
  /** @param {Event} event */
  const onSubmit = (event) => {
    event.preventDefault();
    send();
  };
  /** @param {Event} event */
  const onSampleClick = (event) => {
    const sampleButton = closestOf(event.target, '[data-sample]', HTMLElement);
    if (sampleButton?.dataset.sample) {
      useSample(deps, view, sampleButton.dataset.sample);
    }
  };
  els.text.addEventListener('input', onInput, options);
  for (const toggle of [els.locationBtn, els.liveBtn]) {
    toggle.addEventListener('click', () => toggle.setAttribute('aria-pressed', String(!isPressed(toggle))), options);
  }
  els.form.addEventListener('submit', onSubmit, options);
  els.retryBtn.addEventListener('click', send, options);
  doc.addEventListener('click', onSampleClick, options);
}

/**
 * The composer controller.
 * @param {ComposerDeps} deps `showComposer` navigates to /app; `onCreated` stores and opens a new card.
 */
export function createComposer(deps) {
  const view = createComposerView(deps);
  return {
    applyLimits: view.applyLimits,
    /**
     * Wires the text box, toggles, submit, retry and sample buttons.
     * @param {AbortSignal} signal Removes every listener when aborted.
     */
    bind: (signal) => bindComposer(deps, view, signal),
  };
}
