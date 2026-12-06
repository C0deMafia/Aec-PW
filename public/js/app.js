// @ts-check
/**
 * LifeBridge workspace entry point. Builds the controllers in public/js/app/ and wires them together;
 * each controller owns one part of the page (composer, card page, sidebar, settings, status).
 */
import { fetchConfig } from './app/api.js';
import { createAttachments } from './app/attachments.js';
import { createCardPage } from './app/cards.js';
import { createComposer } from './app/composer.js';
import { DEFAULT_CONFIG, FALLBACK_COUNTRY } from './app/config.js';
import { getElements } from './app/elements.js';
import { createPages } from './app/pages.js';
import { createRouter } from './app/router.js';
import { SAMPLES } from './app/samples.js';
import { createSettings } from './app/settings.js';
import { createSidebar } from './app/sidebar.js';
import { createStatus } from './app/status.js';
import { createCardStore } from './app/store.js';
import { createVoiceNote } from './app/voice.js';
import { renderSampleGrid, renderSuggestions } from './render/sampleCards.js';

/**
 * @typedef {import('./types.js').PublicConfig} AppConfig
 * @typedef {import('./app/elements.js').Elements} Elements
 * @typedef {import('./app/store.js').CardStore} CardStore
 * @typedef {import('./app/status.js').Status} Status
 * @typedef {import('./app/settings.js').Settings} Settings
 * @typedef {import('./app/sidebar.js').Sidebar} Sidebar
 * @typedef {import('./app/router.js').Router} Router
 * @typedef {{ els: Elements, doc: Document, win: Window, store: CardStore, status: Status }} Core
 */

/** Samples shown as suggestion cards under the composer. */
const SUGGESTED_SAMPLES = Object.freeze(['road-accident', 'chest-pain', 'prescription-photo']);
const COMPOSER_PATH = '/app';
const AI_OFF_MESSAGE = 'The AI service is not configured on this server. Emergency numbers are still available.';
const CONFIG_FAILED_MESSAGE = 'Could not load settings. Using defaults: English output, India.';

/**
 * sessionStorage, or null when the browser blocks it (cards then live in memory only).
 * @param {Window} win
 * @returns {Storage | null}
 */
function openSessionStorage(win) {
  try {
    return win.sessionStorage;
  } catch {
    // Storage blocked (private mode, policy): cards stay in memory for this tab.
    return null;
  }
}

/**
 * The card page and the router that renders every workspace page.
 * @param {Core & { sidebar: Sidebar }} deps
 */
function createNavigation({ els, doc, win, store, status, sidebar }) {
  const cardPage = createCardPage({ els, store, status, doc, win });
  const beforeRender = () => {
    sidebar.closePanels();
    status.showError('');
  };
  const router = createRouter({
    render: createPages({ els, doc, store, cardPage, beforeRender }),
    announce: status.announce,
    win,
  });
  return { cardPage, router };
}

/**
 * Attachments, voice note and the composer that submits them.
 * @param {Core & { settings: Settings, sidebar: Sidebar, router: Router, config: () => AppConfig }} deps
 */
function createIntake({ els, doc, win, store, status, settings, sidebar, router, config }) {
  const attachments = createAttachments({ els, status, doc, limits: () => config().limits });
  const voice = createVoiceNote({ els, status, attachments, win });
  const composer = createComposer({
    els,
    doc,
    win,
    status,
    settings,
    attachments,
    voice,
    config,
    showComposer: () => {
      if (router.current.name !== 'new') {
        router.navigate(COMPOSER_PATH);
      }
    },
    onCreated: (card) => {
      const id = store.add(card);
      if (!store.wasPersisted()) {
        status.announce('Card kept for this page only; it will be lost on reload. Download it to keep it.');
      }
      sidebar.renderRecent();
      if (router.current.name === 'new') {
        router.navigate(`/app/cards/${id}`);
      }
    },
  });
  return { attachments, voice, composer };
}

/**
 * Fills the suggestion cards under the composer and the /app/samples grid.
 * @param {Elements} els
 * @param {Document} doc
 */
function renderSamples(els, doc) {
  const suggested = SAMPLES.filter((sample) => SUGGESTED_SAMPLES.includes(sample.id));
  els.sampleList.replaceChildren(...renderSuggestions(suggested, doc));
  els.sampleGrid.replaceChildren(...renderSampleGrid(SAMPLES, doc));
}

/**
 * Fetches GET /api/config and hands it to `apply`; on failure the defaults (English, India, 112) stay.
 * @param {Status} status
 * @param {(config: AppConfig) => void} apply
 */
async function loadConfig(status, apply) {
  let config;
  try {
    config = await fetchConfig();
  } catch {
    status.announce(CONFIG_FAILED_MESSAGE);
    return;
  }
  apply(config);
  if (!config.aiAvailable) {
    status.announce(AI_OFF_MESSAGE);
  }
}

/**
 * Wires the whole workspace in `doc`, renders the current URL and loads the server config.
 * @param {Document} [doc]
 * @param {Window} [win]
 * @returns {{ destroy: () => void }} `destroy()` detaches every listener and stops speech.
 */
export function initWorkspace(doc = document, win = window) {
  const els = getElements(doc);
  const core = { els, doc, win, store: createCardStore(openSessionStorage(win)), status: createStatus(els, win) };
  /** @type {AppConfig} */
  let config = DEFAULT_CONFIG;
  const settings = createSettings(els, doc);
  const sidebar = createSidebar(core);
  const { cardPage, router } = createNavigation({ ...core, sidebar });
  const intake = createIntake({ ...core, settings, sidebar, router, config: () => config });

  renderSamples(els, doc);
  settings.setCountry(FALLBACK_COUNTRY.code);
  intake.composer.applyLimits();
  sidebar.renderRecent();
  const listeners = new AbortController();
  for (const controller of [settings, sidebar, cardPage, intake.attachments, intake.voice, intake.composer]) {
    controller.bind(listeners.signal);
  }
  router.start();
  void loadConfig(core.status, (loaded) => {
    config = loaded;
    settings.applyConfig(loaded);
    intake.composer.applyLimits();
  });

  return {
    destroy() {
      listeners.abort();
      router.stop();
      cardPage.leave();
    },
  };
}

// Module scripts run before DOMContentLoaded; test environments import after load.
if (typeof document !== 'undefined' && document.readyState !== 'complete') {
  document.addEventListener('DOMContentLoaded', () => initWorkspace(), { once: true });
}
