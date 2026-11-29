// @ts-check
/**
 * The /app/cards/<id> page: renders a stored card with its summary, and runs the card tools
 * (read aloud, copy SMS, download JSON, print).
 */
import { closestOf, elementFactory } from '../dom.js';
import { renderActionCard } from '../render/card.js';
import { formatDomain } from '../render/labels.js';
import { buildPlainText } from '../render/plain-text.js';
import { renderSummaryCard } from '../render/summary.js';
import { lookup } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../pages/store.js').CardStore} CardStore
 * @typedef {import('./elements.js').Elements} Elements
 * @typedef {import('./status.js').Status} Status
 * @typedef {{ title: string, heading: HTMLElement | null }} PageView
 */

/** Slightly slower than normal speech: easier to follow under stress. */
const SPEECH_RATE = 0.95;
/** The download link's object URL is released after the browser has started the download. */
const REVOKE_URL_DELAY_MS = 1000;
const NOT_FOUND_TITLE = 'Action Card not found';

/**
 * @param {{ els: Elements, store: CardStore, status: Status, doc: Document, win: Window }} deps
 */
export function createCardPage({ els, store, status, doc, win }) {
  const e = elementFactory(doc);
  /** Card on screen, used by the tools. @type {ActionCard | null} */
  let card = null;

  const speakButton = () => doc.getElementById('speak-btn');

  /** Toggle pattern: the accessible name stays "Read aloud"; aria-pressed shows whether it is speaking. */
  function stopSpeaking() {
    win.speechSynthesis?.cancel();
    speakButton()?.setAttribute('aria-pressed', 'false');
  }

  function toggleSpeaking() {
    if (!card || speakButton()?.getAttribute('aria-pressed') === 'true') return stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(buildPlainText(card));
    utterance.lang = card.meta?.outputLanguage ?? 'en';
    utterance.rate = SPEECH_RATE;
    utterance.addEventListener('end', stopSpeaking);
    utterance.addEventListener('error', stopSpeaking);
    win.speechSynthesis.cancel();
    win.speechSynthesis.speak(utterance);
    speakButton()?.setAttribute('aria-pressed', 'true');
  }

  async function copySms() {
    try {
      await win.navigator.clipboard.writeText(String(card?.smsText ?? ''));
      status.announce('SMS text copied to the clipboard.');
    } catch {
      status.showError('Copy failed: your browser blocked clipboard access.');
    }
  }

  function downloadJson() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' }));
    const id = String(card?.meta?.requestId ?? 'lifebridge').replace(/[^\w-]/g, '');
    const link = e('a', { href: url, download: `action-card-${id}.json` });
    doc.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_URL_DELAY_MS);
    status.announce('Action Card downloaded as JSON.');
  }

  /** @type {Readonly<Record<string, () => void>>} Summary card tool buttons by id. */
  const TOOLS = Object.freeze({
    'speak-btn': toggleSpeaking,
    'copy-btn': () => void copySms(),
    'download-btn': downloadJson,
    'print-btn': () => win.print(),
  });

  /** @returns {PageView} */
  function renderMissing() {
    els.cardDoc.replaceChildren(
      e(
        'div',
        { class: 'empty' },
        e('h1', { id: 'card-title', class: 'display', tabindex: '-1', text: NOT_FOUND_TITLE }),
        e('p', { text: 'Cards are kept only in the browser tab that created them. It may have been closed.' }),
        e('a', { href: '/app/cards', 'data-link': '', class: 'btn btn-dark', text: 'See your Action Cards' }),
      ),
    );
    els.summarySlot.replaceChildren();
    els.summarySlot.hidden = true;
    return { title: NOT_FOUND_TITLE, heading: doc.getElementById('card-title') };
  }

  /**
   * Shows the stored card `id` (or a not-found message).
   * @param {string | undefined} id
   * @returns {PageView}
   */
  function render(id) {
    const entry = id === undefined ? null : store.get(id);
    if (!entry) return renderMissing();
    card = entry.card;
    els.cardDoc.replaceChildren(renderActionCard(card, doc, { level: 1 }));
    els.summarySlot.replaceChildren(renderSummaryCard(card, doc));
    els.summarySlot.hidden = false;
    const speak = speakButton();
    if (speak) speak.hidden = !('speechSynthesis' in win);
    return { title: formatDomain(card.domain), heading: doc.getElementById('card-title') };
  }

  /** Called before any page renders: stops speech and forgets the card. */
  function leave() {
    stopSpeaking();
    card = null;
  }

  function bind() {
    els.summarySlot.addEventListener('click', (event) => {
      const button = closestOf(event.target, 'button', HTMLButtonElement);
      lookup(TOOLS, button?.id)?.();
    });
    els.topPrint.addEventListener('click', () => win.print());
    win.addEventListener('beforeprint', () => {
      for (const details of els.cardDoc.querySelectorAll('details')) details.open = true;
    });
  }

  return { render, leave, bind };
}

/** @typedef {ReturnType<typeof createCardPage>} CardPage */
