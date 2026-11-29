// @ts-check
/**
 * Tiny History API router for the /app workspace. No framework, no reloads.
 * `matchRoute` and `isInternalLink` are pure; `createRouter` wires them to a window.
 */
import { closestOf } from './dom.js';

/**
 * @typedef {import('./types.js').Route} Route
 * @typedef {{ name: string, pattern: RegExp, title: string }} RouteDefinition
 * @typedef {{ title?: string, heading?: HTMLElement | null }} RenderResult
 */

/** Route table. `pattern` captures parameters; titles feed `document.title`. */
export const ROUTES = Object.freeze([
  { name: 'new', pattern: /^\/app\/?$/, title: 'New Action Card' },
  { name: 'cards', pattern: /^\/app\/cards\/?$/, title: 'Action Cards' },
  { name: 'card', pattern: /^\/app\/cards\/([\w-]{1,64})\/?$/, title: 'Action Card' },
  { name: 'samples', pattern: /^\/app\/samples\/?$/, title: 'Samples' },
  { name: 'emergency', pattern: /^\/app\/emergency\/?$/, title: 'Emergency numbers' },
  { name: 'verification', pattern: /^\/app\/verification\/?$/, title: 'How verification works' },
]);
/** Route for any path outside the table. */
export const NOT_FOUND = Object.freeze({ name: 'not-found', title: 'Page not found' });
const SITE_NAME = 'LifeBridge';
const PRIMARY_BUTTON = 0;

/**
 * Route for a pathname; unknown paths resolve to NOT_FOUND.
 * @param {string} path
 * @param {readonly RouteDefinition[]} [routes]
 * @returns {Route}
 */
export function matchRoute(path, routes = ROUTES) {
  for (const { name, pattern, title } of routes) {
    const match = pattern.exec(path);
    if (match) return { name, title, params: match.slice(1), path };
  }
  return { ...NOT_FOUND, params: [], path };
}

/**
 * Whether a modifier key is held (the user wants a new tab or window, or a download).
 * @param {MouseEvent} event
 * @returns {boolean}
 */
const hasModifier = (event) => event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * Whether a click on `anchor` should be handled by the router instead of the browser:
 * primary button, no modifier keys, same origin, opted in with `data-link`, no target/download.
 * @param {MouseEvent} event
 * @param {HTMLAnchorElement | null} anchor
 * @param {string} origin `location.origin`
 * @returns {boolean}
 */
export function isInternalLink(event, anchor, origin) {
  if (!anchor || event.defaultPrevented || event.button !== PRIMARY_BUTTON) return false;
  if (hasModifier(event)) return false;
  if (!anchor.hasAttribute('data-link') || anchor.hasAttribute('download')) return false;
  if (anchor.target && anchor.target !== '_self') return false;
  try {
    return new URL(anchor.href, origin).origin === origin;
  } catch {
    return false;
  }
}

/**
 * Creates a router. `render(route)` shows the view and returns the heading to focus.
 * After client-side navigation the title is updated, focus moves to that heading and
 * `announce(title)` is called (the initial render does not move focus).
 * @param {{
 *   render: (route: Route) => RenderResult | undefined,
 *   announce?: (message: string) => void,
 *   routes?: readonly RouteDefinition[],
 *   win?: Window,
 * }} options
 */
export function createRouter({ render, announce = () => undefined, routes = ROUTES, win = window }) {
  const doc = win.document;
  let current = matchRoute(win.location.pathname, routes);

  /** @param {boolean} moveFocus */
  function show(moveFocus) {
    current = matchRoute(win.location.pathname, routes);
    const result = render(current) ?? {};
    const title = result.title ?? current.title;
    doc.title = `${title} · ${SITE_NAME}`;
    if (!moveFocus) return;
    result.heading?.focus();
    win.scrollTo?.(0, 0);
    announce(`${title} page`);
  }

  /**
   * Shows `path`; the same path replaces the history entry instead of adding one.
   * @param {string} path
   * @param {{ replace?: boolean }} [options]
   */
  function navigate(path, { replace = false } = {}) {
    const url = new URL(path, win.location.origin);
    const same = url.pathname === win.location.pathname;
    win.history[replace || same ? 'replaceState' : 'pushState'](null, '', url.pathname + url.search + url.hash);
    show(true);
  }

  /** @param {MouseEvent} event */
  function onClick(event) {
    const anchor = closestOf(event.target, 'a[href]', HTMLAnchorElement);
    if (!anchor || !isInternalLink(event, anchor, win.location.origin)) return;
    event.preventDefault();
    navigate(anchor.getAttribute('href') ?? '/app');
  }

  const onPop = () => show(true);

  return {
    navigate,
    /** @returns {Route} The route on screen. */
    get current() {
      return current;
    },
    /** Renders the initial URL and starts listening. */
    start() {
      doc.addEventListener('click', onClick);
      win.addEventListener('popstate', onPop);
      show(false);
    },
    /** Stops listening. */
    stop() {
      doc.removeEventListener('click', onClick);
      win.removeEventListener('popstate', onPop);
    },
  };
}

/** @typedef {ReturnType<typeof createRouter>} Router */
