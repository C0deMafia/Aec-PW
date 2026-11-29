// @ts-check
/**
 * The Intake composer: text counter, toggles, samples, and the submit flow
 * (build the request, show progress, then open the new card or explain the failure).
 */
import { closestOf } from '../dom.js';
import { renderProgress } from '../pages/views.js';
import { renderEmergencyFallback } from '../render/card.js';
import { severityLabel } from '../render/labels.js';
import { SAMPLES, drawSampleImage } from '../samples.js';
import { describeFailure, postAnalyze } from './api.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').AnalyzeFailure} AnalyzeFailure
 * @typedef {import('../types.js').AnalyzeRequest} AnalyzeRequest
 * @typedef {import('../types.js').AppConfig} AppConfig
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
const FALLBACK_MESSAGE = 'We could not create an Action Card. If anyone is in danger, call now.';
const EMPTY_INTAKE = 'Describe the situation, record a voice note, or attach a file first.';

/** @param {number} n */
const formatCount = (n) => n.toLocaleString('en-US');
/** @param {number} value */
const roundCoordinate = (value) => Math.round(value * LOCATION_PRECISION) / LOCATION_PRECISION;

/**
 * Opt-in location. Resolves undefined when unavailable or denied.
 * @returns {Promise<{ lat: number, lng: number } | undefined>}
 */
const getLocation = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(undefined);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: roundCoordinate(coords.latitude), lng: roundCoordinate(coords.longitude) }),
      () => resolve(undefined),
      GEOLOCATION_OPTIONS,
    );
  });

/** @param {HTMLElement} button */
const isPressed = (button) => button.getAttribute('aria-pressed') === 'true';

/**
 * @param {{
 *   els: Elements, doc: Document, status: Status, settings: Settings, attachments: Attachments, voice: VoiceNote,
 *   config: () => AppConfig, showComposer: () => void, onCreated: (card: ActionCard) => void,
 * }} deps `showComposer` navigates to /app; `onCreated` stores and opens a new card.
 */
export function createComposer({ els, doc, status, settings, attachments, voice, config, showComposer, onCreated }) {
  let busy = false;
  let stepTimer = 0;

  function updateCounter() {
    els.charCount.textContent = `${formatCount(els.text.value.length)} / ${formatCount(config().limits.maxTextChars)} characters`;
  }

  /** Applies the server's text limit (after GET /api/config). */
  function applyLimits() {
    els.text.maxLength = config().limits.maxTextChars;
    updateCounter();
  }

  /** @param {number} step */
  const showStep = (step) => els.region.replaceChildren(renderProgress(step, doc));

  /**
   * aria-disabled (not `disabled`) keeps focus on the button while busy; `busy` blocks re-submits.
   * @param {boolean} value
   */
  function setBusy(value) {
    busy = value;
    els.submitBtn.setAttribute('aria-disabled', String(value));
    els.submitLabel.textContent = value ? 'Creating Action Card…' : 'Create Action Card';
    els.region.setAttribute('aria-busy', String(value));
    els.suggestions.hidden = value;
    clearTimeout(stepTimer);
  }

  /**
   * Fills the composer with a sample (and its generated image, if any).
   * @param {SampleIntake} sample
   */
  async function loadSample(sample) {
    els.text.value = sample.text;
    els.liveBtn.setAttribute('aria-pressed', String(Boolean(sample.liveCheck)));
    updateCounter();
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

  /** @param {string} id Opens the composer (if needed) and loads that sample. */
  function useSample(id) {
    const sample = SAMPLES.find((candidate) => candidate.id === id);
    if (!sample) return;
    showComposer();
    void loadSample(sample);
  }

  /** @returns {Promise<AnalyzeRequest>} */
  async function buildRequest() {
    /** @type {AnalyzeRequest} */
    const body = {
      files: await attachments.encode(),
      language: settings.language(),
      country: els.countrySelect.value,
      liveCheck: isPressed(els.liveBtn),
    };
    const text = els.text.value.trim();
    if (text) body.text = text;
    if (!isPressed(els.locationBtn)) return body;
    const location = await getLocation();
    if (location) body.location = location;
    else status.announce('Location unavailable. Continuing without nearby services.');
    return body;
  }

  /** @param {AnalyzeFailure} failure Shows the error and, when useful, the emergency number. */
  function showFailure(failure) {
    const view = describeFailure(failure);
    status.showError(view.message, view.retryAfterMs);
    status.announce('');
    els.region.replaceChildren(
      ...(view.showFallback
        ? [renderEmergencyFallback(settings.selectedCountry(), FALLBACK_MESSAGE, doc, { level: 2 })]
        : []),
    );
  }

  /** @param {ActionCard} card Resets the composer and hands the card over. */
  function finish(card) {
    els.text.value = '';
    attachments.clear();
    updateCounter();
    els.region.replaceChildren();
    onCreated(card);
    status.announce(`Action Card ready. Severity ${severityLabel(card.severity)}. ${card.summary ?? ''}`);
  }

  async function submit() {
    if (busy) return;
    status.showError('');
    if (!els.text.value.trim() && !attachments.count() && !voice.isRecording()) {
      status.setFieldError(EMPTY_INTAKE);
      els.text.focus();
      return;
    }
    status.setFieldError('');
    setBusy(true);
    showStep(STEP.reading);
    await voice.finish();
    status.announce('Analyzing your input. This usually takes 5–20 seconds…');
    try {
      const body = await buildRequest();
      showStep(STEP.structuring);
      stepTimer = window.setTimeout(() => showStep(STEP.verifying), VERIFY_STEP_DELAY_MS);
      const result = await postAnalyze(body, config().requestTimeoutMs);
      setBusy(false);
      if (result.card === undefined) showFailure(result);
      else finish(result.card);
    } catch {
      setBusy(false);
      showFailure({ code: 'INTERNAL' });
    }
  }

  function bind() {
    els.text.addEventListener('input', () => {
      updateCounter();
      if (els.text.value.trim()) status.setFieldError('');
    });
    for (const toggle of [els.locationBtn, els.liveBtn]) {
      toggle.addEventListener('click', () => toggle.setAttribute('aria-pressed', String(!isPressed(toggle))));
    }
    els.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submit();
    });
    els.retryBtn.addEventListener('click', () => void submit());
    doc.addEventListener('click', (event) => {
      const sampleButton = closestOf(event.target, '[data-sample]', HTMLElement);
      if (sampleButton?.dataset.sample) useSample(sampleButton.dataset.sample);
    });
  }

  return { applyLimits, bind };
}
