// @ts-check
/**
 * Sidebar: Recent cards, search (filters Recent, suggestions and samples), the quick settings popover,
 * the mobile drawer and the keyboard shortcuts Ctrl/Cmd+K (search) and Escape (close).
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
const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex], [contenteditable="true"]';

/** @param {Elements} els Background elements outside the drawer and its backdrop. */
function drawerBackground(els) {
  const targets = new Set(queryAll(els.sidebar.ownerDocument, 'main'));
  let current = els.sidebar;
  while (current.parentElement) {
    for (const sibling of current.parentElement.children) {
      if (sibling instanceof HTMLElement && sibling !== current && sibling !== els.backdrop) {
        targets.add(sibling);
      }
    }
    current = current.parentElement;
  }
  return targets;
}

/** @param {Elements} els Visible, enabled tab stops inside the drawer. */
function drawerFocusables(els) {
  return queryAll(els.sidebar, FOCUSABLE).filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]'),
  );
}

/** @param {Elements} els @param {KeyboardEvent} event Keeps Tab within the drawer. */
function containTab(els, event) {
  if (event.key !== 'Tab') {
    return;
  }
  const items = drawerFocusables(els);
  const first = items[0] ?? els.sidebar;
  const last = items.at(-1) ?? first;
  const active = els.sidebar.ownerDocument.activeElement;
  if (!items.includes(/** @type {HTMLElement} */ (active)) || (event.shiftKey ? active === first : active === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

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
    if (match) {
      matches += 1;
    }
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
    if (!item.hidden) {
      visible += 1;
    }
  }
  return visible;
}

/**
 * The quick settings popover and the mobile drawer.
 * @param {Elements} els
 */
function createPanels(els) {
  /** @type {Map<HTMLElement, boolean>} Original inert attributes, restored on close. */
  const background = new Map();
  /** @param {boolean} open */
  const setQuick = (open) => {
    els.quickSettings.hidden = !open;
    els.brandBtn.setAttribute('aria-expanded', String(open));
  };
  const isDrawerOpen = () => els.sidebar.classList.contains('is-open');
  /** @param {boolean} open Opening moves focus into the drawer. */
  const setDrawer = (open) => {
    if (open === isDrawerOpen()) {
      return;
    }
    els.sidebar.classList.toggle('is-open', open);
    els.backdrop.hidden = !open;
    els.menuBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      for (const element of drawerBackground(els)) {
        background.set(element, element.hasAttribute('inert'));
        element.setAttribute('inert', '');
      }
      (drawerFocusables(els)[0] ?? els.sidebar).focus();
    } else {
      for (const [element, inert] of background) {
        element.toggleAttribute('inert', inert);
      }
      background.clear();
      els.menuBtn.focus();
    }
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
      if (event.key !== 'Escape' || !els.search.value) {
        return;
      }
      event.stopPropagation();
      els.search.value = '';
      apply();
    },
  };
}

/**
 * Ctrl/Cmd+K focuses search (opening the drawer on small screens), Escape closes a panel.
 * @param {KeyboardEvent} event
 * @param {Elements} els
 * @param {Window} win
 * @param {ReturnType<typeof createPanels>} panels
 */
function handleShortcut(event, els, win, panels) {
  if (panels.isDrawerOpen()) {
    containTab(els, event);
  }
  if (isSearchShortcut(event)) {
    event.preventDefault();
    focusSearch(els, win, panels);
    return;
  }
  if (event.key === 'Escape') {
    closePanel(els, panels);
  }
}

/** @param {KeyboardEvent} event */
function isSearchShortcut(event) {
  return event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey;
}

/**
 * @param {Elements} els
 * @param {Window} win
 * @param {ReturnType<typeof createPanels>} panels
 */
function focusSearch(els, win, panels) {
  if (win.matchMedia?.(DRAWER_MEDIA).matches) {
    panels.setDrawer(true);
  }
  els.search.focus();
}

/**
 * @param {Elements} els
 * @param {ReturnType<typeof createPanels>} panels
 */
function closePanel(els, panels) {
  if (!els.quickSettings.hidden) {
    panels.setQuick(false);
    els.brandBtn.focus();
    return;
  }
  if (panels.isDrawerOpen()) {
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
function bindSidebar(deps, panels, search, signal) {
  const { els, doc, win } = deps;
  const options = { signal };
  /** @param {Event} event Clicks outside the brand card close the quick settings. */
  const onDocumentClick = (event) => {
    if (!els.quickSettings.hidden && !closestOf(event.target, '.brand-card', HTMLElement)) {
      panels.setQuick(false);
    }
  };
  els.brandBtn.addEventListener('click', () => panels.setQuick(els.quickSettings.hidden), options);
  doc.addEventListener('click', onDocumentClick, options);
  els.search.addEventListener('input', search.apply, options);
  els.search.addEventListener('keydown', search.onKeydown, options);
  els.recentToggle.addEventListener('click', () => toggleRecent(els), options);
  els.recentMore.addEventListener('click', search.toggleShowAll, options);
  bindDrawer(deps, panels, signal);
  doc.addEventListener('keydown', (event) => handleShortcut(event, els, win, panels), options);
}

/**
 * Focus containment, backdrop and navigation dismissal for the mobile drawer.
 * @param {SidebarDeps} deps
 * @param {ReturnType<typeof createPanels>} panels
 * @param {AbortSignal} signal
 */
function bindDrawer({ els, doc }, panels, signal) {
  const options = { signal };
  els.menuBtn.addEventListener('click', () => panels.setDrawer(!panels.isDrawerOpen()), options);
  els.backdrop.addEventListener('click', () => panels.setDrawer(false), options);
  els.sidebar.addEventListener(
    'click',
    (event) => {
      if (closestOf(event.target, 'a[href]', HTMLAnchorElement)) {
        panels.setDrawer(false);
      }
    },
    options,
  );
  doc.addEventListener(
    'focusin',
    (event) => {
      if (panels.isDrawerOpen() && !els.sidebar.contains(/** @type {Node} */ (event.target))) {
        (drawerFocusables(els)[0] ?? els.sidebar).focus();
      }
    },
    options,
  );
  signal.addEventListener('abort', () => panels.setDrawer(false), { once: true });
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
