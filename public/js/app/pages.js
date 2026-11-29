// @ts-check
/**
 * Route rendering for the workspace: shows one `[data-view]` section, marks the current nav link,
 * fills the page content and builds the breadcrumb.
 */
import { queryAll } from '../dom.js';
import { renderBreadcrumb, renderCardList } from '../pages/views.js';
import { lookup } from '../safe.js';

/**
 * @typedef {import('../types.js').Crumb} Crumb
 * @typedef {import('../types.js').Route} Route
 * @typedef {import('../pages/store.js').CardStore} CardStore
 * @typedef {import('./cards.js').CardPage} CardPage
 * @typedef {import('./elements.js').Elements} Elements
 */

/** Sidebar nav group of each route (a card page belongs to Action Cards). */
const NAV_GROUP = Object.freeze({
  new: 'new',
  cards: 'cards',
  card: 'cards',
  samples: 'samples',
  emergency: 'emergency',
  verification: 'verification',
});
const NOT_FOUND_VIEW = 'not-found';
/** @type {Crumb} */
const WORKSPACE = { label: 'Workspace', href: '/app' };
/** @type {Crumb} */
const CARDS = { label: 'Action Cards', href: '/app/cards' };

/**
 * @param {{ els: Elements, doc: Document, store: CardStore, cardPage: CardPage, beforeRender: () => void }} deps
 *   `beforeRender` closes panels and clears errors left by the previous page.
 * @returns {(route: Route) => { title: string, heading: HTMLElement | null }}
 */
export function createPages({ els, doc, store, cardPage, beforeRender }) {
  /** @param {string} view */
  function showView(view) {
    for (const section of queryAll(doc, '[data-view]')) section.hidden = section.dataset.view !== view;
  }

  /** @param {string | undefined} group */
  function markNav(group) {
    for (const link of queryAll(doc, '[data-nav]')) {
      if (link.dataset.nav === group) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  /** @param {Route} route @param {readonly Crumb[]} crumbs */
  function showBreadcrumb(route, crumbs) {
    els.breadcrumb.hidden = route.name === 'new';
    els.breadcrumb.replaceChildren(renderBreadcrumb(crumbs, doc));
  }

  /** Shows the view for `route`; returns the page title and the heading that receives focus. */
  return (route) => {
    beforeRender();
    cardPage.leave();
    const group = lookup(NAV_GROUP, route.name);
    const view = group ? route.name : NOT_FOUND_VIEW;
    showView(view);
    markNav(group);
    if (route.name === 'card') {
      const page = cardPage.render(route.params[0]);
      showBreadcrumb(route, [WORKSPACE, CARDS, { label: page.title, href: route.path }]);
      return page;
    }
    if (route.name === 'cards') els.cardListSlot.replaceChildren(renderCardList(store.list(), Date.now(), doc));
    showBreadcrumb(
      route,
      route.name === 'cards' ? [WORKSPACE, CARDS] : [WORKSPACE, { label: route.title, href: route.path }],
    );
    return { title: route.title, heading: queryAll(doc, `[data-view="${view}"] h1`)[0] ?? null };
  };
}
