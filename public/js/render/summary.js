// @ts-check
/**
 * Compact profile-style summary of an Action Card with its tools (copy, download, read aloud, print).
 * Tool buttons carry fixed ids; the workspace controller handles their clicks.
 */
import {
  domainIcon,
  formatDomain,
  isVerified,
  liveBadge,
  severityClass,
  severityIcon,
  severityLabel,
} from './labels.js';
import { builders, langOf, metaLine } from './parts.js';
import { list, percent, safeTel, str } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').EmergencyContact} EmergencyContact
 * @typedef {import('./icons.js').IconName} IconName
 * @typedef {import('./parts.js').Builders} Builders
 * @typedef {import('../dom.js').Child} Child
 */

/** Ids of the summary card's tool buttons; the workspace controller handles their clicks. */
export const TOOL_IDS = Object.freeze({
  speak: 'speak-btn',
  copy: 'copy-btn',
  download: 'download-btn',
  print: 'print-btn',
});

/**
 * Profile card frame: banner, avatar, title (h2, focusable) and subtitle, then the body.
 * @param {Builders} b
 * @param {{ key: string, tone: string, title: string, sub: string, avatar: IconName, banner: Child }} head
 * @param {...Child} body
 */
function profile({ e, i }, { key, tone, title, sub, avatar, banner }, ...body) {
  return e(
    'section',
    { class: `profile-card ${tone}`, 'aria-labelledby': `${key}-title` },
    e('div', { class: 'pc-banner' }, banner),
    e(
      'div',
      { class: 'pc-head' },
      e('span', { class: 'pc-avatar', 'aria-hidden': 'true' }, i(avatar), e('span', { class: 'pc-badge' }, i('tick'))),
      e('h2', { id: `${key}-title`, class: 'pc-title', tabindex: '-1', text: title }),
      e('p', { class: 'pc-sub', text: sub }),
    ),
    ...body,
  );
}

/** @param {Builders} b @param {EmergencyContact} contact @returns {HTMLLIElement | null} Null unless the tel value is a plain number. */
function telRow({ e, i }, contact) {
  const href = safeTel(contact?.tel);
  if (!href) {
    return null;
  }
  return e(
    'li',
    {},
    e(
      'a',
      { href, class: 'pc-row' },
      e('span', { class: 'pc-tile', 'aria-hidden': 'true' }, i('phone')),
      e(
        'span',
        { class: 'pc-row-text' },
        e(
          'span',
          { class: 'pc-row-title' },
          e('span', { class: 'visually-hidden', text: 'Call ' }),
          str(contact.label),
        ),
        e('span', { class: 'pc-row-sub', text: str(contact.number) }),
      ),
      i('chevron'),
    ),
  );
}

/** @param {Builders} b @param {string} id @param {IconName} iconName @param {string} label @param {Record<string, string>} [extra] */
const toolButton = ({ e, i }, id, iconName, label, extra = {}) =>
  e(
    'button',
    { type: 'button', id, class: 'btn btn-secondary btn-sm', ...extra },
    i(iconName),
    e('span', { text: label }),
  );

/** @param {Builders} b @param {string} text */
const sectionHeading = ({ e }, text) => e('h3', { class: 'pc-heading', text });

/** @param {Builders} b @param {ActionCard} card */
function stats({ e, i }, card) {
  /** @param {string} label @param {IconName} iconName @param {string} value */
  const stat = (label, iconName, value) =>
    e('div', { class: 'pc-stat' }, e('dt', { text: label }), e('dd', {}, i(iconName), value));
  return e(
    'dl',
    { class: 'pc-stats' },
    stat('Facts', 'clipboard', String(list(card.facts).length)),
    stat('Actions', 'check', String(list(card.actions).length)),
    stat('Grounding', 'shield', `${percent(card.verification?.groundingScore)}%`),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function about(b, card) {
  const { e, i } = b;
  const services = list(card.contacts)
    .map((contact) => str(contact?.label))
    .filter(Boolean);
  return e(
    'div',
    { class: 'pc-section' },
    sectionHeading(b, 'About'),
    e('p', { class: 'pc-about', lang: langOf(card), dir: 'auto', text: str(card.summary) }),
    e(
      'ul',
      { class: 'pc-meta' },
      card.detectedLanguage && e('li', {}, i('globe'), `Detected language: ${str(card.detectedLanguage)}`),
      e('li', {}, i('zap'), metaLine(card.meta ?? {})),
    ),
    services.length > 0 &&
      e('ul', { class: 'pc-tags', 'aria-label': 'Services' }, ...services.map((text) => e('li', { text }))),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function contactsSection(b, card) {
  const rows = list(card.contacts)
    .map((contact) => telRow(b, contact))
    .filter((row) => row !== null);
  if (!rows.length) {
    return null;
  }
  return b.e(
    'div',
    { class: 'pc-section' },
    sectionHeading(b, 'Emergency contacts'),
    b.e('ul', { class: 'pc-list' }, ...rows),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function liveSection(b, card) {
  const status = liveBadge(card.liveCheck?.status);
  if (!status) {
    return null;
  }
  return b.e(
    'div',
    { class: 'pc-section' },
    sectionHeading(b, 'Live web check'),
    b.e('p', { class: 'badge-row' }, b.badge(status)),
    b.sourceList(card.liveCheck),
  );
}

/**
 * Summary of an Action Card with its tools.
 * @param {ActionCard} card
 * @param {Document} [doc]
 * @returns {HTMLElement}
 */
export function renderSummaryCard(card, doc = document) {
  const b = builders(doc);
  const { e, i } = b;
  const severity = severityLabel(card.severity);
  return profile(
    b,
    {
      key: 'summary',
      tone: severityClass(card.severity),
      title: formatDomain(card.domain),
      sub: `Severity: ${severity} · ${isVerified(card) ? 'Verified' : 'Needs human review'}`,
      avatar: domainIcon(card.domain),
      banner: e('span', { class: 'sev-pill' }, i(severityIcon(card.severity)), `${severity} severity`),
    },
    stats(b, card),
    e(
      'div',
      { id: 'card-toolbar', class: 'pc-actions', role: 'group', 'aria-label': 'Share this Action Card' },
      toolButton(b, TOOL_IDS.copy, 'copy', 'Copy SMS'),
      toolButton(b, TOOL_IDS.download, 'download', 'Download JSON'),
    ),
    about(b, card),
    contactsSection(b, card),
    liveSection(b, card),
    e(
      'div',
      { class: 'pc-actions', role: 'group', 'aria-label': 'Listen or print' },
      toolButton(b, TOOL_IDS.speak, 'volume', 'Read aloud', { 'aria-pressed': 'false' }),
      toolButton(b, TOOL_IDS.print, 'printer', 'Print'),
    ),
  );
}
