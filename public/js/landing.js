// @ts-check
/**
 * LifeBridge landing page: wires the tab showcase (landing/tabs.js), the condensing hero and
 * reveal-on-scroll (landing/hero.js) and the sky scenes (landing/clouds.js), and keeps the nav in sync.
 */
import { mountClouds } from './landing/clouds.js';
import { closestOf, queryAll } from './dom.js';
import { initHero, initReveal } from './landing/hero.js';
import { initTabs } from './landing/tabs.js';

/**
 * @typedef {import('./landing/clouds.js').MountOptions} MountOptions
 * @typedef {(canvas: HTMLCanvasElement, options: MountOptions) => () => void} Mount
 */

const NAV_OVERVIEW = 'overview';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Marks the nav link for `key` as current (falls back to Overview).
 * @param {ParentNode} nav
 * @param {string | undefined} key
 */
export function syncNav(nav, key) {
  const links = queryAll(nav, 'a[data-nav]');
  const target = links.some((link) => link.dataset.nav === key) ? key : NAV_OVERVIEW;
  for (const link of links) {
    if (link.dataset.nav === target) {
      link.setAttribute('aria-current', 'true');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

/**
 * The tab showcase in `[data-tabs]`, if the page has one.
 * @param {Document} doc
 * @param {Window} win
 * @param {boolean} reducedMotion
 * @param {(key: string | undefined) => void} onChange
 */
function startTabs(doc, win, reducedMotion, onChange) {
  const root = doc.querySelector('[data-tabs]');
  return root instanceof HTMLElement ? initTabs(root, { reducedMotion, onChange, win }) : null;
}

/**
 * The condensing hero in `[data-hero-slot]`, if the page has one.
 * @param {Document} doc
 * @param {Window} win
 * @param {boolean} reducedMotion
 * @param {(condensed: boolean) => void} onCondense
 */
function startHero(doc, win, reducedMotion, onCondense) {
  const slot = doc.querySelector('[data-hero-slot]');
  return slot instanceof HTMLElement ? initHero(slot, { win, reducedMotion, onCondense }) : null;
}

/**
 * Draws every `canvas[data-scene]`; returns their teardown functions.
 * @param {Document} doc
 * @param {Window & typeof globalThis} win
 * @param {Mount} mount
 * @param {boolean} reducedMotion
 */
const mountScenes = (doc, win, mount, reducedMotion) =>
  Array.from(doc.querySelectorAll('canvas[data-scene]'))
    .filter((canvas) => canvas instanceof HTMLCanvasElement)
    .map((canvas) => mount(canvas, { scene: canvas.dataset.scene, reducedMotion, win, doc }));

/**
 * Wires the whole page. Returns a handle for tests and teardown.
 * @param {Document} [doc]
 * @param {Window & typeof globalThis} [win]
 * @param {{ mount?: Mount }} [options] `mount` draws one canvas scene (WebGL by default).
 */
export function initLanding(doc = document, win = window, { mount = mountClouds } = {}) {
  const reducedMotion = win.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
  doc.documentElement.classList.add('js');
  const nav = doc.querySelector('[data-nav-root]');
  let condensed = false;
  const tabs = startTabs(doc, win, reducedMotion, (key) => {
    if (condensed && nav) {
      syncNav(nav, key);
    }
  });
  const hero = startHero(doc, win, reducedMotion, (value) => {
    condensed = value;
    if (nav) {
      syncNav(nav, value ? tabs?.key : NAV_OVERVIEW);
    }
  });

  /** @param {Event} event Nav links with `data-tab` also select that tab. */
  const onNavClick = (event) => {
    const link = closestOf(event.target, 'a[data-tab]', HTMLAnchorElement);
    if (link?.dataset.tab && tabs) {
      tabs.show(link.dataset.tab);
    }
  };
  nav?.addEventListener('click', onNavClick);
  initReveal(queryAll(doc, '[data-reveal]'), { win, reducedMotion });
  const unmount = mountScenes(doc, win, mount, reducedMotion);

  return {
    tabs,
    hero,
    reducedMotion,
    /** Tears down every controller and scene. */
    destroy() {
      tabs?.destroy();
      hero?.destroy();
      nav?.removeEventListener('click', onNavClick);
      unmount.forEach((stop) => stop());
    },
  };
}

// Module scripts run before DOMContentLoaded; test environments import after load.
if (typeof document !== 'undefined' && document.readyState !== 'complete') {
  document.addEventListener('DOMContentLoaded', () => initLanding(), { once: true });
}
