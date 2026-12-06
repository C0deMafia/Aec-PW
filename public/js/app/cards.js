// @ts-check
/**
 * The /app/cards/<id> page: renders a stored card with its summary, and runs the card tools
 * (read aloud, copy SMS, download JSON, print).
 */
import { closestOf, elementFactory } from '../dom.js';
import { CARD_TITLE_ID, renderActionCard } from '../render/card.js';
import { formatDomain } from '../render/labels.js';
import { buildPlainText } from '../render/plainText.js';
import { TOOL_IDS, renderSummaryCard } from '../render/summary.js';
import { lookup } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('./store.js').CardStore} CardStore
 * @typedef {import('./elements.js').Elements} Elements
 * @typedef {import('./status.js').Status} Status
 * @typedef {{ title: string, heading: HTMLElement | null }} PageView
 */

/** Slightly slower than normal speech: easier to follow under stress. */
const SPEECH_RATE = 0.95;
/** The download link's object URL is released after the browser has started the download. */
const REVOKE_URL_DELAY_MS = 1000;
const NOT_FOUND_TITLE = 'Action Card not found';
/** The card title is the page's h1. */
const PAGE_TITLE_LEVEL = 1;
/** Indentation of the downloaded JSON. */
const JSON_INDENT = 2;

/**
 * @typedef {{ els: Elements, store: CardStore, status: Status, doc: Document, win: Window }} CardPageDeps
 */

/**
 * Read aloud. Toggle pattern: the accessible name stays "Read aloud"; aria-pressed shows whether it is speaking.
 * @param {Document} doc
 * @param {Window} win
 */
function createSpeech(doc, win) {
  const button = () => doc.getElementById(TOOL_IDS.speak);
  function stop() {
    win.speechSynthesis?.cancel();
    button()?.setAttribute('aria-pressed', 'false');
  }
  return {
    stop,
    /** @param {ActionCard | null} card Speaks the card, or stops when already speaking. */
    toggle(card) {
      if (!card || button()?.getAttribute('aria-pressed') === 'true') {
        return stop();
      }
      const utterance = new SpeechSynthesisUtterance(buildPlainText(card));
      utterance.lang = card.meta?.outputLanguage ?? 'en';
      utterance.rate = SPEECH_RATE;
      utterance.addEventListener('end', stop);
      utterance.addEventListener('error', stop);
      win.speechSynthesis.cancel();
      win.speechSynthesis.speak(utterance);
      button()?.setAttribute('aria-pressed', 'true');
    },
  };
}

/**
 * Copies the card's SMS text to the clipboard.
 * @param {Pick<CardPageDeps, 'status' | 'win'>} deps
 * @param {ActionCard | null} card
 */
async function copySms({ status, win }, card) {
  try {
    await win.navigator.clipboard.writeText(String(card?.smsText ?? ''));
    status.announce('SMS text copied to the clipboard.');
  } catch {
    status.showError('Copy failed: your browser blocked clipboard access.');
  }
}

/**
 * Downloads the card as a JSON file.
 * @param {Pick<CardPageDeps, 'status' | 'doc' | 'win'>} deps
 * @param {ActionCard | null} card
 */
function downloadJson({ status, doc, win }, card) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(card, null, JSON_INDENT)], { type: 'application/json' }));
  const id = String(card?.meta?.requestId ?? 'lifebridge').replace(/[^\w-]/g, '');
  const link = elementFactory(doc)('a', { href: url, download: `action-card-${id}.json` });
  doc.body.append(link);
  link.click();
  link.remove();
  win.setTimeout(() => URL.revokeObjectURL(url), REVOKE_URL_DELAY_MS);
  status.announce('Action Card downloaded as JSON.');
}

/**
 * Not-found message for a card id this tab does not have.
 * @param {Pick<CardPageDeps, 'els' | 'doc'>} deps
 * @returns {PageView}
 */
function renderMissing({ els, doc }) {
  const e = elementFactory(doc);
  els.cardDoc.replaceChildren(
    e(
      'div',
      { class: 'empty' },
      e('h1', { id: CARD_TITLE_ID, class: 'display', tabindex: '-1', text: NOT_FOUND_TITLE }),
      e('p', { text: 'Cards are kept only in the browser tab that created them. It may have been closed.' }),
      e('a', { href: '/app/cards', 'data-link': '', class: 'btn btn-dark', text: 'See your Action Cards' }),
    ),
  );
  els.summarySlot.replaceChildren();
  els.summarySlot.hidden = true;
  return { title: NOT_FOUND_TITLE, heading: doc.getElementById(CARD_TITLE_ID) };
}

/**
 * Renders `card` and its summary; Read aloud is hidden when the browser cannot speak.
 * @param {Pick<CardPageDeps, 'els' | 'doc' | 'win'>} deps
 * @param {ActionCard} card
 * @returns {PageView}
 */
function renderCard({ els, doc, win }, card) {
  els.cardDoc.replaceChildren(renderActionCard(card, doc, { level: PAGE_TITLE_LEVEL }));
  els.summarySlot.replaceChildren(renderSummaryCard(card, doc));
  els.summarySlot.hidden = false;
  doc.getElementById(TOOL_IDS.speak)?.toggleAttribute('hidden', !('speechSynthesis' in win));
  return { title: formatDomain(card.domain), heading: doc.getElementById(CARD_TITLE_ID) };
}

/**
 * Wires the card tools, the top-bar Print button and print preparation.
 * @param {Pick<CardPageDeps, 'els' | 'win'>} deps
 * @param {Readonly<Record<string, () => void>>} tools Summary card tool buttons by id.
 * @param {AbortSignal} signal Removes every listener when aborted.
 */
function bindCardPage({ els, win }, tools, signal) {
  /** @param {Event} event */
  const onToolClick = (event) => {
    const button = closestOf(event.target, 'button', HTMLButtonElement);
    lookup(tools, button?.id)?.();
  };
  const openDetails = () => {
    for (const details of els.cardDoc.querySelectorAll('details')) {
      details.open = true;
    }
  };
  els.summarySlot.addEventListener('click', onToolClick, { signal });
  els.topPrint.addEventListener('click', () => win.print(), { signal });
  win.addEventListener('beforeprint', openDetails, { signal });
}

/**
 * The /app/cards/<id> page controller.
 * @param {CardPageDeps} deps
 */
export function createCardPage(deps) {
  const { store, doc, win } = deps;
  const speech = createSpeech(doc, win);
  /** Card on screen, used by the tools. @type {ActionCard | null} */
  let card = null;

  /** @type {Readonly<Record<string, () => void>>} Summary card tool buttons by id. */
  const tools = Object.freeze({
    [TOOL_IDS.speak]: () => speech.toggle(card),
    [TOOL_IDS.copy]: () => void copySms(deps, card),
    [TOOL_IDS.download]: () => downloadJson(deps, card),
    [TOOL_IDS.print]: () => win.print(),
  });

  /**
   * Shows the stored card `id` (or a not-found message).
   * @param {string | undefined} id
   * @returns {PageView}
   */
  function render(id) {
    const entry = id === undefined ? null : store.get(id);
    if (!entry) {
      return renderMissing(deps);
    }
    card = entry.card;
    return renderCard(deps, card);
  }

  return {
    render,
    /** Called before any page renders: stops speech and forgets the card. */
    leave() {
      speech.stop();
      card = null;
    },
    /** @param {AbortSignal} signal Wires the card tools; aborting removes the listeners. */
    bind: (signal) => bindCardPage(deps, tools, signal),
  };
}

/** @typedef {ReturnType<typeof createCardPage>} CardPage */
