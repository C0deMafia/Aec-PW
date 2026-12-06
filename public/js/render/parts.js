// @ts-check
/**
 * Building blocks shared by the Action Card and its summary card.
 * Links are limited to http(s) and plain `tel:` numbers, so model output cannot inject markup or scripts.
 */
import { elementFactory } from '../dom.js';
import { icon } from './icons.js';
import { severityClass, severityIcon } from './labels.js';
import { list, safeHttpUrl, safeTel, str } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').CardMeta} CardMeta
 * @typedef {import('../types.js').LiveCheckResult} LiveCheckResult
 * @typedef {import('./icons.js').IconName} IconName
 * @typedef {import('./labels.js').Badge} Badge
 * @typedef {'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'} HeadingTag
 * @typedef {ReturnType<typeof builders>} Builders
 */

/** Default heading level of a card title when it is embedded in a page section. */
export const DEFAULT_TITLE_LEVEL = 3;
/** @type {readonly HeadingTag[]} */
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const LANG_RE = /^[a-z]{2,3}(-[a-z\d]{2,8})*$/i;
const RTL_LANGS = new Set(['ar', 'ur', 'fa', 'he', 'ps', 'sd']);

/**
 * Heading tag for a level, clamped to h1..h6.
 * @param {number} level
 * @returns {HeadingTag}
 */
export const headingTag = (level) => HEADINGS[Math.min(Math.max(level, 1), HEADINGS.length) - 1] ?? 'h6';

/**
 * Output language of the card, or `en` when it is not a well-formed language tag.
 * @param {ActionCard} card
 * @returns {string}
 */
export function langOf(card) {
  const raw = str(card.meta?.outputLanguage);
  return LANG_RE.test(raw) ? raw : 'en';
}

/**
 * Text direction for a language tag.
 * @param {string} lang
 * @returns {'rtl' | 'ltr'}
 */
export const dirOf = (lang) => (RTL_LANGS.has(lang.replace(/-[\s\S]*$/, '').toLowerCase()) ? 'rtl' : 'ltr');

/**
 * One-line provenance, e.g. `Model gemini · Fresh result · 2140 ms · Ref req-1`.
 * @param {Partial<CardMeta>} [meta]
 * @returns {string}
 */
export const metaLine = (meta = {}) =>
  [
    meta.model && `Model ${str(meta.model)}`,
    meta.cached ? 'Cached result' : 'Fresh result',
    Number.isFinite(meta.latencyMs) && `${Math.round(Number(meta.latencyMs))} ms`,
    meta.requestId && `Ref ${str(meta.requestId)}`,
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * Link builders (external links, `tel:` call buttons, source lists) on top of `e` and `i`.
 * @param {ReturnType<typeof elementFactory>} e
 * @param {(name: IconName) => SVGSVGElement} i
 */
function linkBuilders(e, i) {
  /** @param {string} href Already validated by `safeHttpUrl`. @param {string} text */
  const extLink = (href, text) =>
    e(
      'a',
      { href, target: '_blank', rel: 'noopener noreferrer', class: 'ext-link' },
      text,
      i('external'),
      e('span', { class: 'visually-hidden', lang: 'en', text: ' (opens in a new tab)' }),
    );

  /** @param {{ tel?: unknown, number?: unknown, label?: unknown } | null | undefined} contact @returns {HTMLAnchorElement | null} */
  const callLink = (contact) => {
    const href = safeTel(contact?.tel);
    if (!href) {
      return null;
    }
    return e(
      'a',
      { href, class: 'call-btn' },
      i('phone'),
      e('span', { lang: 'en', text: `Call ${str(contact?.number)} — ${str(contact?.label)}` }),
    );
  };

  /** @param {LiveCheckResult | undefined} live @returns {HTMLUListElement | null} Only http(s) sources are linked. */
  const sourceList = (live) => {
    const sources = list(live?.sources).flatMap((source) => {
      const href = safeHttpUrl(source?.url);
      return href ? [{ href, title: str(source?.title) || new URL(href).hostname }] : [];
    });
    if (!sources.length) {
      return null;
    }
    return e('ul', { class: 'link-list' }, ...sources.map(({ href, title }) => e('li', {}, extLink(href, title))));
  };

  return { extLink, callLink, sourceList };
}

/**
 * Element builders bound to one document. `level` is the heading level of the card title;
 * section headings use the next level.
 * @param {Document} doc
 * @param {number} [level]
 */
export function builders(doc, level = DEFAULT_TITLE_LEVEL) {
  const e = elementFactory(doc);
  /** @param {IconName} name */
  const i = (name) => icon(doc, name);

  /** @param {Badge} badge */
  const badge = ([label, tone, iconName]) =>
    e('span', { class: `badge tone-${tone}`, lang: 'en' }, iconName && i(iconName), label);

  /** @param {ActionCard} card Severity icon; the colour is always backed by text. */
  const sevIcon = (card) =>
    e(
      'span',
      { class: `sev-icon ${severityClass(card.severity)}`, 'aria-hidden': 'true' },
      i(severityIcon(card.severity)),
    );

  /** @param {string} key @param {string} title @param {...import('../dom.js').Child} content */
  const section = (key, title, ...content) =>
    e(
      'section',
      { class: `card-section section-${key}`, 'aria-labelledby': `card-sec-${key}` },
      e(headingTag(level + 1), { id: `card-sec-${key}`, class: 'section-title', lang: 'en', text: title }),
      ...content,
    );

  return { e, i, badge, sevIcon, section, ...linkBuilders(e, i), level };
}
