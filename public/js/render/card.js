// @ts-check
/**
 * Pure DOM builder for the full Action Card and the emergency fallback card.
 * Security: data is written only via textContent or fixed attribute names (never innerHTML).
 */
import { generalContact } from './directory.js';
import {
  REVIEW_BADGE,
  VERIFIED_BADGE,
  checkBadge,
  factBadge,
  flagLabel,
  formatActor,
  formatDomain,
  formatTimeframe,
  isVerified,
  liveBadge,
  severityClass,
  severityIcon,
  severityLabel,
} from './labels.js';
import { DEFAULT_TITLE_LEVEL, builders, dirOf, headingTag, langOf, metaLine } from './parts.js';
import { list, percent, safeHttpUrl, str } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').Country} Country
 * @typedef {import('../types.js').LiveCheckResult} LiveCheckResult
 * @typedef {import('../types.js').VerifiedAction} VerifiedAction
 * @typedef {import('../types.js').VerifiedFact} VerifiedFact
 * @typedef {import('../types.js').VerificationCheck} VerificationCheck
 * @typedef {import('./parts.js').Builders} Builders
 */

/** Id of the card title heading; the workspace moves focus to it when a card page opens. */
export const CARD_TITLE_ID = 'card-title';
/** Id for the fallback heading, independent of the workspace card title. */
export const FALLBACK_TITLE_ID = 'fallback-card-title';

const REVIEW_NOTICE =
  'Some details could not be confirmed against your input. Check items marked “please confirm” before relying on them.';

/** @param {Builders} b @param {ActionCard} card */
function header({ e, i, badge, level }, card) {
  return e(
    'header',
    { class: 'card-header' },
    e('p', { class: 'card-eyebrow', lang: 'en', text: 'Action Card' }),
    e(headingTag(level), {
      id: CARD_TITLE_ID,
      class: 'card-title',
      tabindex: '-1',
      lang: 'en',
      text: formatDomain(card.domain),
    }),
    e(
      'p',
      { class: 'badge-row' },
      e(
        'span',
        { class: `badge badge-severity ${severityClass(card.severity)}`, lang: 'en' },
        i(severityIcon(card.severity)),
        `Severity: ${severityLabel(card.severity)}`,
      ),
      badge(isVerified(card) ? VERIFIED_BADGE : REVIEW_BADGE),
      badge([`Evidence grounding ${percent(card.verification?.groundingScore)}%`, 'neutral']),
    ),
    e('p', { class: 'summary', text: str(card.summary) }),
  );
}

/** @param {Builders} b @param {VerifiedAction} action */
function actionItem({ e }, action) {
  /** @param {string} text @param {string} [modifier] */
  const chip = (text, modifier = '') => e('span', { class: `chip ${modifier}`, lang: 'en', text });
  return e(
    'li',
    { class: 'action' },
    e('p', { class: 'action-text', text: str(action.instruction) }),
    e(
      'p',
      { class: 'chip-row' },
      chip(`Who: ${formatActor(action.actor)}`),
      chip(`When: ${formatTimeframe(action.timeframe)}`, action.timeframe === 'immediately' ? 'chip-urgent' : ''),
      ...list(action.flags).map((flag) => chip(flagLabel(flag), 'chip-flag')),
    ),
    action.rationale && e('p', { class: 'action-why', text: str(action.rationale) }),
  );
}

/** @param {Builders} b @param {VerifiedFact} fact */
function factItem({ e, badge }, fact) {
  return e(
    'li',
    { class: fact.needsReview ? 'fact fact-review' : 'fact' },
    e(
      'p',
      { class: 'fact-main' },
      e('span', { class: 'fact-label', text: str(fact.label) }),
      e('span', { text: str(fact.value) }),
    ),
    e(
      'p',
      { class: 'badge-row' },
      badge(factBadge(fact.status)),
      badge([`Confidence ${percent(fact.confidence)}%`, 'neutral']),
      fact.needsReview && badge(['Needs review', 'warn', 'warn']),
    ),
    fact.evidence &&
      e(
        'p',
        { class: 'fact-evidence' },
        e('span', { lang: 'en', text: 'Evidence: ' }),
        e('q', { dir: 'auto', text: str(fact.evidence) }),
      ),
  );
}

/** @param {Builders} b @param {VerificationCheck} check */
function checkItem({ e, badge }, check) {
  return e(
    'li',
    { class: 'check-item' },
    badge(checkBadge(check.status)),
    e('span', { class: 'check-id', text: str(check.id).replace(/_/g, ' ') }),
    e('span', { class: 'check-msg', text: str(check.message) }),
  );
}

/** @param {Builders} b @param {LiveCheckResult | undefined} live Nothing is shown when the check was skipped. */
function liveCheck({ e, badge, section, sourceList }, live) {
  const status = liveBadge(live?.status);
  if (!status) {
    return null;
  }
  return section(
    'live',
    'Live web check (Google Search)',
    e('p', { class: 'badge-row' }, badge(status)),
    live?.note && e('p', { class: 'live-note', text: str(live.note) }),
    sourceList(live),
  );
}

/** @param {Builders} b @param {string} key @param {string} title @param {readonly unknown[] | undefined} items */
function textList({ e, section }, key, title, items) {
  const values = list(items).map(str).filter(Boolean);
  if (!values.length) {
    return null;
  }
  return section(key, title, e('ul', { class: 'text-list' }, ...values.map((text) => e('li', { text }))));
}

/** @param {Builders} b @param {string} summary @param {...import('../dom.js').Child} content */
function details({ e }, summary, ...content) {
  return e('details', { class: 'card-details' }, e('summary', { lang: 'en', text: summary }), ...content);
}

/** @param {Builders} b @param {ActionCard} card */
function mapsSection({ e, section, extLink }, card) {
  const maps = list(card.mapsLinks).flatMap((link) => {
    const href = safeHttpUrl(link?.url);
    return href ? [{ href, label: str(link?.label) || 'Open in Google Maps' }] : [];
  });
  if (!maps.length) {
    return null;
  }
  return section(
    'maps',
    'Nearby services',
    e('ul', { class: 'link-list' }, ...maps.map(({ href, label }) => e('li', {}, extLink(href, label)))),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function sourceDetails(b, card) {
  if (!card.sourceText) {
    return null;
  }
  const language = card.detectedLanguage ? ` — detected language: ${str(card.detectedLanguage)}` : '';
  return details(
    b,
    `What Gemini read from your input${language}`,
    b.e('p', { class: 'source-text', dir: 'auto', text: str(card.sourceText) }),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function contactsSection({ e, section, callLink }, card) {
  const links = list(card.contacts)
    .map(callLink)
    .filter((link) => link !== null);
  if (!links.length) {
    return null;
  }
  return section(
    'contacts',
    'Emergency contacts',
    e('ul', { class: 'contact-list' }, ...links.map((link) => e('li', {}, link))),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function actionsSection(b, card) {
  const actions = list(card.actions);
  if (!actions.length) {
    return null;
  }
  return b.section(
    'actions',
    'What to do now',
    b.e('ol', { class: 'action-list' }, ...actions.map((action) => actionItem(b, action))),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function factsSection(b, card) {
  const facts = list(card.facts);
  if (!facts.length) {
    return null;
  }
  return b.section(
    'facts',
    'Facts extracted from your input',
    b.e('ul', { class: 'fact-list' }, ...facts.map((fact) => factItem(b, fact))),
  );
}

/** @param {Builders} b @param {ActionCard} card */
function checksDetails(b, card) {
  const checks = list(card.verification?.checks);
  if (!checks.length) {
    return null;
  }
  return details(
    b,
    `Verification checks (${checks.length})`,
    b.e('ul', { class: 'check-list' }, ...checks.map((check) => checkItem(b, check))),
  );
}

/**
 * Builds the full Action Card element. Pure: no globals besides `doc`, no side effects.
 * @param {ActionCard} card API response from POST /api/analyze.
 * @param {Document} [doc]
 * @param {{ level?: number }} [options] Heading level of the card title (sections use level + 1).
 * @returns {HTMLElement}
 */
export function renderActionCard(card, doc = document, { level = DEFAULT_TITLE_LEVEL } = {}) {
  const b = builders(doc, level);
  const { e, i } = b;
  const lang = langOf(card);
  return e(
    'article',
    { class: `action-card ${severityClass(card.severity)}`, lang, dir: dirOf(lang), 'aria-labelledby': CARD_TITLE_ID },
    header(b, card),
    !isVerified(card) && e('p', { class: 'review-banner', lang: 'en' }, i('warn'), REVIEW_NOTICE),
    contactsSection(b, card),
    actionsSection(b, card),
    textList(b, 'redflags', 'Red flags — get help faster if you notice', card.redFlags),
    factsSection(b, card),
    textList(b, 'missing', 'Missing information that could change the plan', card.missingInformation),
    liveCheck(b, card.liveCheck),
    mapsSection(b, card),
    checksDetails(b, card),
    sourceDetails(b, card),
    card.disclaimer && e('p', { class: 'disclaimer', lang: 'en', text: str(card.disclaimer) }),
    e('p', { class: 'card-meta', lang: 'en', text: metaLine(card.meta ?? {}) }),
  );
}

/**
 * Fallback shown when no Action Card could be produced: the country's general emergency number.
 * @param {Pick<Country, 'name' | 'emergency'> & Partial<Country>} country
 * @param {string} message
 * @param {Document} [doc]
 * @param {{ level?: number }} [options] Heading level of the title.
 * @returns {HTMLElement}
 */
export function renderEmergencyFallback(country, message, doc = document, { level = DEFAULT_TITLE_LEVEL } = {}) {
  const { e, callLink } = builders(doc);
  return e(
    'article',
    { class: 'action-card fallback-card', 'aria-labelledby': FALLBACK_TITLE_ID },
    e(headingTag(level), {
      id: FALLBACK_TITLE_ID,
      class: 'card-title',
      tabindex: '-1',
      text: `Emergency number for ${str(country.name)}`,
    }),
    e('p', { class: 'summary', text: message }),
    e('p', {}, callLink(generalContact(country))),
  );
}
