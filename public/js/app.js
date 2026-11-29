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
import { createSettings } from './app/settings.js';
import { createSidebar } from './app/sidebar.js';
import { createStatus } from './app/status.js';
import { createVoiceNote } from './app/voice.js';
import { createCardStore } from './pages/store.js';
import { renderSampleGrid, renderSuggestions } from './pages/sample-cards.js';
import { createRouter } from './router.js';
import { SAMPLES } from './samples.js';

/** Samples shown as suggestion cards under the composer. */
const SUGGESTED_SAMPLES = Object.freeze(['road-accident', 'chest-pain', 'prescription-photo']);
const COMPOSER_PATH = '/app';
const AI_OFF_MESSAGE = 'The AI service is not configured on this server. Emergency numbers are still available.';
const CONFIG_FAILED_MESSAGE = 'Could not load settings. Using defaults: English output, India.';

/** @returns {Storage | null} sessionStorage, or null when the browser blocks it (cards then live in memory only). */
function openSessionStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const doc = document;
const win = window;
const els = getElements(doc);
let config = DEFAULT_CONFIG;

const store = createCardStore(openSessionStorage());
const status = createStatus(els);
const settings = createSettings(els);
const sidebar = createSidebar({ els, store, doc, win });
const cardPage = createCardPage({ els, store, status, doc, win });
const router = createRouter({
  render: createPages({
    els,
    doc,
    store,
    cardPage,
    beforeRender: () => {
      sidebar.closePanels();
      status.showError('');
    },
  }),
  announce: status.announce,
});
const attachments = createAttachments({ els, status, doc, limits: () => config.limits });
const voice = createVoiceNote({ els, status, attachments });
const composer = createComposer({
  els,
  doc,
  status,
  settings,
  attachments,
  voice,
  config: () => config,
  showComposer: () => {
    if (router.current.name !== 'new') router.navigate(COMPOSER_PATH);
  },
  onCreated: (card) => {
    const id = store.add(card);
    sidebar.renderRecent();
    if (router.current.name === 'new') router.navigate(`/app/cards/${id}`);
  },
});

/** Applies GET /api/config; on failure the defaults (English, India, 112) stay. */
async function loadConfig() {
  try {
    config = await fetchConfig();
    settings.applyConfig(config);
    composer.applyLimits();
    if (!config.aiAvailable) status.announce(AI_OFF_MESSAGE);
  } catch {
    status.announce(CONFIG_FAILED_MESSAGE);
  }
}

els.sampleList.replaceChildren(
  ...renderSuggestions(
    SAMPLES.filter((sample) => SUGGESTED_SAMPLES.includes(sample.id)),
    doc,
  ),
);
els.sampleGrid.replaceChildren(...renderSampleGrid(SAMPLES, doc));
settings.setCountry(FALLBACK_COUNTRY.code);
composer.applyLimits();
sidebar.renderRecent();
for (const controller of [settings, sidebar, cardPage, attachments, voice, composer]) controller.bind();
router.start();
void loadConfig();
