// @ts-check
/**
 * Sidebar: Recent cards, search (filters Recent, suggestions and samples), the quick settings popover,
 * the mobile drawer and the keyboard shortcuts `/` (search) and Escape (close).
 */
import { closestOf, queryAll } from '../dom.js';
import { renderRecentItems } from '../render/views.js';

/**
 * @typedef {import('./store.js').CardStore} CardStore
 * @typedef {import('./elements.js').Elements} Elements
 */

/** Recent cards shown before "Show N more". */
export const RECENT_LIMIT = 5;
/** Below this width the sidebar is a drawer (keep in sync with app-card.css). */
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
 * The quick settings popover and the mobile drawer.
 * @param {Elements} els
 */
function createPanels(els) {
  /** @param {boolean} open */
  const setQuick = (open) => {
    els.quickSettings.hidden = !open;
    els.brandBtn.setAttribute('aria-expanded', String(open));
  };
  const isDrawerOpen = () => els.sidebar.classList.contains('is-open');
  /** @param {boolean} open Opening moves focus into the drawer. */
  const setDrawer = (open) => {
    els.sidebar.classList.toggle('is-open', open);
    els.backdrop.hidden = !open;
    els.menuBtn.setAttribute('aria-expanded', String(open));
    const first = els.sidebar.querySelector('button, a');
    if (open && first instanceof HTMLElement) first.focus();
  };
  return { setQuick, isDrawerOpen, setDrawer };
}

/**
 * Search over Recent, suggestions and samples, with the "Show more" toggle of Recent.
 * @param {Elements} els
 * @param {Document} doc
 */
function createSearch(els, doc) {
  let showAllRecent = false;

  /** Applies the search box to Recent, suggestions and samples, and updates "Show more" and "No matches". */
  function apply() {
    const query = toQuery(els.search.value);
    const recent = queryAll(els.recentList, ':scope > li');
    const recentMatches = filterRecent(recent, query, { limit: RECENT_LIMIT, showAll: showAllRecent });
    const searchableShown = filterSearchable(queryAll(doc, SEARCHABLE), query);
    const extra = recent.length - RECENT_LIMIT;
    els.recentMore.hidden = Boolean(query) || extra <= 0;
    els.recentMoreLabel.textContent = showAllRecent ? 'Show less' : `Show ${extra} more`;
    els.searchEmpty.hidden = !query || recentMatches > 0 || searchableShown > 0;
  }

  return {
    apply,
    /** Shows every Recent card, or only the first few again. */
    toggleShowAll() {
      showAllRecent = !showAllRecent;
      apply();
    },
    /** @param {KeyboardEvent} event Escape clears a non-empty search without closing anything else. */
    onKeydown(event) {
      if (event.key !== 'Escape' || !els.search.value) return;
      event.stopPropagation();
      els.search.value = '';
      apply();
    },
  };
}

/**
 * Keyboard shortcuts: `/` focuses search (opening the drawer on small screens), Escape closes a panel.
 * @param {KeyboardEvent} event
 * @param {Elements} els
 * @param {Window} win
 * @param {ReturnType<typeof createPanels>} panels
 */
function handleShortcut(event, els, win, panels) {
  const typing = closestOf(event.target, EDITABLE, HTMLElement);
  if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (win.matchMedia?.(DRAWER_MEDIA).matches) panels.setDrawer(true);
    els.search.focus();
  } else if (event.key === 'Escape' && !els.quickSettings.hidden) {
    panels.setQuick(false);
    els.brandBtn.focus();
  } else if (event.key === 'Escape' && panels.isDrawerOpen()) {
    panels.setDrawer(false);
    els.menuBtn.focus();
  }
}

/**
 * Expands or collapses the Recent section.
 * @param {Elements} els
 */
function toggleRecent(els) {
  const open = els.recentToggle.getAttribute('aria-expanded') !== 'true';
  els.recentToggle.setAttribute('aria-expanded', String(open));
  els.recentBody.hidden = !open;
}

/**
 * @typedef {{ els: Elements, store: CardStore, doc: Document, win: Window }} SidebarDeps
 */

/**
 * Wires the brand menu, search, Recent list, mobile drawer and keyboard shortcuts.
 * @param {SidebarDeps} deps
 * @param {ReturnType<typeof createPanels>} panels
 * @param {ReturnType<typeof createSearch>} search
 * @param {AbortSignal} signal Removes every listener when aborted.
 */
function bindSidebar({ els, doc, win }, panels, search, signal) {
  const options = { signal };
  /** @param {Event} event Clicks outside the brand card close the quick settings. */
  const onDocumentClick = (event) => {
    if (!els.quickSettings.hidden && !closestOf(event.target, '.brand-card', HTMLElement)) panels.setQuick(false);
  };
  els.brandBtn.addEventListener('click', () => panels.setQuick(els.quickSettings.hidden), options);
  doc.addEventListener('click', onDocumentClick, options);
  els.search.addEventListener('input', search.apply, options);
  els.search.addEventListener('keydown', search.onKeydown, options);
  els.recentToggle.addEventListener('click', () => toggleRecent(els), options);
  els.recentMore.addEventListener('click', search.toggleShowAll, options);
  els.menuBtn.addEventListener('click', () => panels.setDrawer(!panels.isDrawerOpen()), options);
  els.backdrop.addEventListener('click', () => panels.setDrawer(false), options);
  doc.addEventListener('keydown', (event) => handleShortcut(event, els, win, panels), options);
}

/**
 * The sidebar controller.
 * @param {SidebarDeps} deps
 */
export function createSidebar(deps) {
  const { els, store, doc } = deps;
  const panels = createPanels(els);
  const search = createSearch(els, doc);

  return {
    /** @param {AbortSignal} signal Wires the sidebar; aborting removes the listeners. */
    bind: (signal) => bindSidebar(deps, panels, search, signal),
    /** Re-renders Recent from the store. */
    renderRecent() {
      const entries = store.list();
      els.recentList.replaceChildren(...renderRecentItems(entries, doc));
      els.recentEmpty.hidden = entries.length > 0;
      search.apply();
    },
    /** Closes the drawer and the quick settings (e.g. on navigation). */
    closePanels() {
      panels.setDrawer(false);
      panels.setQuick(false);
    },
  };
}

/** @typedef {ReturnType<typeof createSidebar>} Sidebar */
