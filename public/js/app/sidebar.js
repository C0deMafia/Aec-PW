// @ts-check
/**
 * Sidebar: Recent cards, search (filters Recent, suggestions and samples), the quick settings popover,
 * the mobile drawer and the keyboard shortcuts `/` (search) and Escape (close).
 */
import { closestOf, queryAll } from '../dom.js';
import { renderRecentItems } from '../pages/views.js';

/**
 * @typedef {import('../pages/store.js').CardStore} CardStore
 * @typedef {import('./elements.js').Elements} Elements
 */

/** Recent cards shown before "Show N more". */
export const RECENT_LIMIT = 5;
/** Below this width the sidebar is a drawer (keep in sync with app.css). */
const DRAWER_MEDIA = '(max-width: 899px)';
const SEARCHABLE = '[data-search]';
const EDITABLE = 'input, textarea, select, [contenteditable="true"]';

/**
 * Normalized search text: trimmed and lower-case.
 * @param {string} value
 * @returns {string}
 */
export const toQuery = (value) => value.trim().toLowerCase();

/**
 * Shows the Recent items whose text contains `query`. Without a query, items past `limit` stay hidden
 * unless `showAll`.
 * @param {readonly HTMLElement[]} items
 * @param {string} query From `toQuery`.
 * @param {{ limit: number, showAll: boolean }} options
 * @returns {number} How many items match the query.
 */
export function filterRecent(items, query, { limit, showAll }) {
  let matches = 0;
  items.forEach((item, index) => {
    const match = !query || (item.textContent ?? '').toLowerCase().includes(query);
    item.hidden = !match || (!query && !showAll && index >= limit);
    if (match) matches += 1;
  });
  return matches;
}

/**
 * Hides elements whose `data-search` text does not contain `query`.
 * @param {readonly HTMLElement[]} items
 * @param {string} query From `toQuery`.
 * @returns {number} How many items stay visible.
 */
export function filterSearchable(items, query) {
  let visible = 0;
  for (const item of items) {
    item.hidden = Boolean(query) && !(item.dataset.search ?? '').toLowerCase().includes(query);
    if (!item.hidden) visible += 1;
  }
  return visible;
}

/**
 * @param {{ els: Elements, store: CardStore, doc: Document, win: Window }} deps
 */
export function createSidebar({ els, store, doc, win }) {
  let showAllRecent = false;

  /** Applies the search box to Recent, suggestions and samples, and updates "Show more" and "No matches". */
  function applySearch() {
    const query = toQuery(els.search.value);
    const recent = queryAll(els.recentList, ':scope > li');
    const recentMatches = filterRecent(recent, query, { limit: RECENT_LIMIT, showAll: showAllRecent });
    const searchableShown = filterSearchable(queryAll(doc, SEARCHABLE), query);
    const extra = recent.length - RECENT_LIMIT;
    els.recentMore.hidden = Boolean(query) || extra <= 0;
    els.recentMoreLabel.textContent = showAllRecent ? 'Show less' : `Show ${extra} more`;
    els.searchEmpty.hidden = !query || recentMatches > 0 || searchableShown > 0;
  }

  /** Re-renders Recent from the store. */
  function renderRecent() {
    const entries = store.list();
    els.recentList.replaceChildren(...renderRecentItems(entries, doc));
    els.recentEmpty.hidden = entries.length > 0;
    applySearch();
  }

  /** @param {boolean} open */
  function setQuick(open) {
    els.quickSettings.hidden = !open;
    els.brandBtn.setAttribute('aria-expanded', String(open));
  }

  const isDrawerOpen = () => els.sidebar.classList.contains('is-open');

  /** @param {boolean} open Opening moves focus into the drawer. */
  function setDrawer(open) {
    els.sidebar.classList.toggle('is-open', open);
    els.backdrop.hidden = !open;
    els.menuBtn.setAttribute('aria-expanded', String(open));
    const first = els.sidebar.querySelector('button, a');
    if (open && first instanceof HTMLElement) first.focus();
  }

  /** Closes the drawer and the quick settings (e.g. on navigation). */
  function closePanels() {
    setDrawer(false);
    setQuick(false);
  }

  /** @param {KeyboardEvent} event */
  function onKeydown(event) {
    const typing = closestOf(event.target, EDITABLE, HTMLElement);
    if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (win.matchMedia?.(DRAWER_MEDIA).matches) setDrawer(true);
      els.search.focus();
    } else if (event.key === 'Escape' && !els.quickSettings.hidden) {
      setQuick(false);
      els.brandBtn.focus();
    } else if (event.key === 'Escape' && isDrawerOpen()) {
      setDrawer(false);
      els.menuBtn.focus();
    }
  }

  /** @param {KeyboardEvent} event Escape clears a non-empty search without closing anything else. */
  function onSearchKeydown(event) {
    if (event.key !== 'Escape' || !els.search.value) return;
    event.stopPropagation();
    els.search.value = '';
    applySearch();
  }

  function toggleRecent() {
    const open = els.recentToggle.getAttribute('aria-expanded') !== 'true';
    els.recentToggle.setAttribute('aria-expanded', String(open));
    els.recentBody.hidden = !open;
  }

  function bind() {
    els.brandBtn.addEventListener('click', () => setQuick(els.quickSettings.hidden));
    doc.addEventListener('click', (event) => {
      if (!els.quickSettings.hidden && !closestOf(event.target, '.brand-card', HTMLElement)) setQuick(false);
    });
    els.search.addEventListener('input', applySearch);
    els.search.addEventListener('keydown', onSearchKeydown);
    els.recentToggle.addEventListener('click', toggleRecent);
    els.recentMore.addEventListener('click', () => {
      showAllRecent = !showAllRecent;
      applySearch();
    });
    els.menuBtn.addEventListener('click', () => setDrawer(!isDrawerOpen()));
    els.backdrop.addEventListener('click', () => setDrawer(false));
    doc.addEventListener('keydown', onKeydown);
  }

  return { renderRecent, closePanels, bind };
}

/** @typedef {ReturnType<typeof createSidebar>} Sidebar */
