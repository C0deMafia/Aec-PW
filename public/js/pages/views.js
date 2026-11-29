// @ts-check
/**
 * Pure DOM builders for the workspace pages (card lists, call grid, breadcrumb, progress).
 * Same safety rules as the card renderers: text via textContent only, tel links validated.
 */
import { elementFactory } from '../dom.js';
import { icon } from '../render/icons.js';
import { formatDomain, isVerified, severityClass, severityIcon, severityLabel } from '../render/labels.js';
import { safeTel, str } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').CardEntry} CardEntry
 * @typedef {import('../types.js').Crumb} Crumb
 * @typedef {import('../types.js').EmergencyContact} EmergencyContact
 * @typedef {import('../render/icons.js').IconName} IconName
 */

/** Labels of the submit progress steps, in order. */
export const PROGRESS_STEPS = Object.freeze(['Reading input', 'Structuring with Gemini', 'Verifying']);
const STEP_SUFFIX = Object.freeze({ done: ' (done)', active: ' (in progress)', pending: '' });

const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/** @param {string} id @returns {string} */
const cardHref = (id) => `/app/cards/${encodeURIComponent(id)}`;

/**
 * Short relative time, e.g. `just now`, `5 min ago`, `2 h ago`, `3 d ago`.
 * @param {number} then Epoch ms.
 * @param {number} now Epoch ms.
 * @returns {string}
 */
export function relativeTime(then, now) {
  const minutes = Math.floor(Math.max(0, now - then) / MINUTE_MS);
  if (minutes < 1) return 'just now';
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min ago`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return hours < HOURS_PER_DAY ? `${hours} h ago` : `${Math.floor(hours / HOURS_PER_DAY)} d ago`;
}

/** @param {Document} doc */
function builders(doc) {
  const e = elementFactory(doc);
  /** @param {IconName} name */
  const i = (name) => icon(doc, name);
  /** @param {ActionCard} card Severity icon; the colour is always backed by text. */
  const sevIcon = (card) =>
    e(
      'span',
      { class: `sev-icon ${severityClass(card.severity)}`, 'aria-hidden': 'true' },
      i(severityIcon(card.severity)),
    );
  return { e, i, sevIcon };
}

/**
 * Sidebar "Recent" entries: links to cards created in this tab.
 * @param {readonly CardEntry[]} entries Newest first.
 * @param {Document} [doc]
 * @returns {HTMLLIElement[]}
 */
export function renderRecentItems(entries, doc = document) {
  const { e, sevIcon } = builders(doc);
  return entries.map(({ id, card }) =>
    e(
      'li',
      {},
      e(
        'a',
        { href: cardHref(id), 'data-link': '', class: 'recent-item' },
        sevIcon(card),
        e(
          'span',
          { class: 'recent-text' },
          e('span', { class: 'visually-hidden', text: `${severityLabel(card.severity)} severity: ` }),
          `${formatDomain(card.domain)} — ${str(card.summary)}`,
        ),
      ),
    ),
  );
}

/**
 * The /app/cards list, or an empty state with a call to action.
 * @param {readonly CardEntry[]} entries Newest first.
 * @param {number} now Epoch ms, for relative times.
 * @param {Document} [doc]
 * @returns {HTMLElement}
 */
export function renderCardList(entries, now, doc = document) {
  const { e, i, sevIcon } = builders(doc);
  if (!entries.length) {
    return e(
      'div',
      { class: 'empty' },
      e('span', { class: 'empty-icon', 'aria-hidden': 'true' }, i('doc')),
      e('h2', { class: 'empty-title', text: 'No Action Cards yet' }),
      e('p', { text: 'Cards you create appear here until you close this tab.' }),
      e('a', { href: '/app', 'data-link': '', class: 'btn btn-dark' }, i('plus'), 'Create an Action Card'),
    );
  }
  return e(
    'ul',
    { class: 'card-list' },
    ...entries.map(({ id, createdAt, card }) =>
      e(
        'li',
        {},
        e(
          'a',
          { href: cardHref(id), 'data-link': '', class: 'card-row' },
          sevIcon(card),
          e(
            'span',
            { class: 'card-row-body' },
            e(
              'span',
              { class: 'card-row-head' },
              e('h2', { class: 'card-row-title', text: formatDomain(card.domain) }),
              e('span', {
                class: `badge badge-severity ${severityClass(card.severity)}`,
                text: `Severity: ${severityLabel(card.severity)}`,
              }),
            ),
            e('span', { class: 'card-row-summary', dir: 'auto', text: str(card.summary) }),
            e('span', {
              class: 'card-row-meta',
              text: `${relativeTime(createdAt, now)} · ${isVerified(card) ? 'Verified' : 'Needs review'}`,
            }),
          ),
          i('chevron'),
        ),
      ),
    ),
  );
}

/**
 * Large call cards for the verified directory of one country (first card is the general number).
 * @param {readonly Pick<EmergencyContact, 'label' | 'number' | 'tel'>[]} contacts From `directoryFor`.
 * @param {Document} [doc]
 * @returns {HTMLElement}
 */
export function renderCallGrid(contacts, doc = document) {
  const { e, i } = builders(doc);
  const callable = contacts.flatMap((contact) => {
    const href = safeTel(contact.tel);
    return href ? [{ ...contact, href }] : [];
  });
  return e(
    'ul',
    { class: 'call-grid' },
    ...callable.map((contact, n) =>
      e(
        'li',
        {},
        e(
          'a',
          { href: contact.href, class: n === 0 ? 'call-card call-card-main' : 'call-card' },
          e('span', { class: 'call-icon', 'aria-hidden': 'true' }, i('phone')),
          e('span', { class: 'call-label' }, e('span', { class: 'visually-hidden', text: 'Call ' }), contact.label),
          e('span', { class: 'call-number', text: contact.number }),
        ),
      ),
    ),
  );
}

/**
 * Breadcrumb where every crumb is a real link; the last one is the current page.
 * @param {readonly Crumb[]} crumbs
 * @param {Document} [doc]
 * @returns {HTMLOListElement}
 */
export function renderBreadcrumb(crumbs, doc = document) {
  const e = elementFactory(doc);
  return e(
    'ol',
    {},
    ...crumbs.map((crumb, n) =>
      e(
        'li',
        {},
        e('a', {
          href: crumb.href,
          'data-link': '',
          'aria-current': n === crumbs.length - 1 ? 'page' : undefined,
          text: crumb.label,
        }),
      ),
    ),
  );
}

/**
 * Submit progress: steps before `active` are done, `active` is in progress.
 * @param {number} active Index into PROGRESS_STEPS.
 * @param {Document} [doc]
 * @returns {HTMLOListElement}
 */
export function renderProgress(active, doc = document) {
  const { e, i } = builders(doc);
  return e(
    'ol',
    { class: 'progress', 'aria-label': 'Progress' },
    ...PROGRESS_STEPS.map((label, n) => {
      const state = n < active ? 'done' : n === active ? 'active' : 'pending';
      return e(
        'li',
        { class: `step step-${state}`, 'aria-current': n === active ? 'step' : undefined },
        e('span', { class: 'step-dot', 'aria-hidden': 'true' }, n < active && i('tick')),
        label,
        e('span', { class: 'visually-hidden', text: STEP_SUFFIX[state] }),
      );
    }),
  );
}
