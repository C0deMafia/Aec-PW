// @ts-check
/** Plain-text version of an Action Card, used by the Read aloud tool. */
import { formatDomain, severityLabel } from './labels.js';
import { list, str } from '../safe.js';

/** @typedef {import('../types.js').ActionCard} ActionCard */

/**
 * Digits separated by spaces, so speech synthesis reads `112` as "one one two".
 * @param {unknown} number
 * @returns {string}
 */
const spellDigits = (number) => str(number).split('').join(' ');

/**
 * Read-aloud script: severity, contacts, numbered steps, red flags, missing information and disclaimer.
 * @param {ActionCard} card
 * @returns {string}
 */
export function buildPlainText(card) {
  const lines = [`${formatDomain(card.domain)}. Severity: ${severityLabel(card.severity)}.`, str(card.summary)];
  const contacts = list(card.contacts).map((contact) => `${str(contact.label)}: ${spellDigits(contact.number)}`);
  if (contacts.length) {
    lines.push(`Emergency contacts. ${contacts.join('. ')}.`);
  }
  const actions = list(card.actions);
  if (actions.length) {
    lines.push('What to do now.', ...actions.map((action, n) => `Step ${n + 1}. ${str(action.instruction)}`));
  }
  const redFlags = list(card.redFlags);
  if (redFlags.length) {
    lines.push(`Red flags. ${redFlags.join('. ')}`);
  }
  const missing = list(card.missingInformation);
  if (missing.length) {
    lines.push(`Missing information. ${missing.join(' ')}`);
  }
  lines.push(str(card.disclaimer));
  return lines.filter((line) => line.trim()).join('\n');
}
