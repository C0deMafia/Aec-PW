// @ts-check
/**
 * Every static element of app.html the workspace controllers use, looked up once and type-checked.
 * A missing or mistyped element throws at start-up (see `byId`).
 */
import { byId } from '../dom.js';

/**
 * The Intake composer.
 * @param {Document} doc
 */
function composerElements(doc) {
  return {
    form: byId('intake-form', HTMLFormElement, doc),
    text: byId('intake-text', HTMLTextAreaElement, doc),
    intakeError: byId('intake-error', HTMLElement, doc),
    charCount: byId('char-count', HTMLElement, doc),
    fileList: byId('file-list', HTMLUListElement, doc),
    fileInput: byId('file-input', HTMLInputElement, doc),
    attachBtn: byId('attach-btn', HTMLButtonElement, doc),
    recordBtn: byId('record-btn', HTMLButtonElement, doc),
    recordLabel: byId('record-label', HTMLElement, doc),
    recordTimer: byId('record-timer', HTMLElement, doc),
    locationBtn: byId('location-btn', HTMLButtonElement, doc),
    liveBtn: byId('live-btn', HTMLButtonElement, doc),
    submitBtn: byId('submit-btn', HTMLButtonElement, doc),
    submitLabel: byId('submit-label', HTMLElement, doc),
    region: byId('card-region', HTMLElement, doc),
    suggestions: byId('suggestions', HTMLElement, doc),
    sampleList: byId('sample-list', HTMLUListElement, doc),
    sampleGrid: byId('sample-grid', HTMLUListElement, doc),
  };
}

/**
 * Country and language selects, the SOS chip and the emergency page.
 * @param {Document} doc
 */
function settingsElements(doc) {
  const countrySelect = byId('country-select', HTMLSelectElement, doc);
  const languageSelect = byId('language-select', HTMLSelectElement, doc);
  return {
    countrySelect,
    languageSelect,
    countrySelects: [
      countrySelect,
      byId('qs-country', HTMLSelectElement, doc),
      byId('emergency-country', HTMLSelectElement, doc),
    ],
    languageSelects: [languageSelect, byId('qs-language', HTMLSelectElement, doc)],
    sosLink: byId('sos-link', HTMLAnchorElement, doc),
    sosNumber: byId('sos-number', HTMLElement, doc),
    sosCountry: byId('sos-country', HTMLElement, doc),
    countryName: byId('country-name', HTMLElement, doc),
    callSlot: byId('call-slot', HTMLElement, doc),
  };
}

/**
 * Sidebar: brand menu, search, Recent and the mobile drawer.
 * @param {Document} doc
 */
function sidebarElements(doc) {
  return {
    sidebar: byId('sidebar', HTMLElement, doc),
    backdrop: byId('sidebar-backdrop', HTMLElement, doc),
    menuBtn: byId('menu-btn', HTMLButtonElement, doc),
    brandBtn: byId('brand-btn', HTMLButtonElement, doc),
    quickSettings: byId('quick-settings', HTMLElement, doc),
    search: byId('search', HTMLInputElement, doc),
    searchEmpty: byId('search-empty', HTMLElement, doc),
    recentToggle: byId('recent-toggle', HTMLButtonElement, doc),
    recentBody: byId('recent-body', HTMLElement, doc),
    recentList: byId('recent-list', HTMLUListElement, doc),
    recentEmpty: byId('recent-empty', HTMLElement, doc),
    recentMore: byId('recent-more', HTMLButtonElement, doc),
    recentMoreLabel: byId('recent-more-label', HTMLElement, doc),
  };
}

/**
 * Page slots and the user feedback regions.
 * @param {Document} doc
 */
function pageElements(doc) {
  return {
    breadcrumb: byId('breadcrumb', HTMLElement, doc),
    cardListSlot: byId('card-list-slot', HTMLElement, doc),
    cardDoc: byId('card-doc', HTMLElement, doc),
    summarySlot: byId('summary-slot', HTMLElement, doc),
    topPrint: byId('top-print', HTMLButtonElement, doc),
    status: byId('status', HTMLElement, doc),
    errorBox: byId('error', HTMLElement, doc),
    errorText: byId('error-text', HTMLElement, doc),
    retryBtn: byId('retry-btn', HTMLButtonElement, doc),
  };
}

/**
 * Every static element the workspace uses.
 * @param {Document} [doc]
 */
export function getElements(doc = document) {
  return { ...composerElements(doc), ...settingsElements(doc), ...sidebarElements(doc), ...pageElements(doc) };
}

/** @typedef {ReturnType<typeof getElements>} Elements */
