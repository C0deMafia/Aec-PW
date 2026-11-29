// @ts-check
/**
 * Plain-language labels and badges for the enum values in an Action Card.
 * Every lookup has a safe fallback, so unknown values from data never break rendering.
 */
import { lookup } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('./icons.js').IconName} IconName
 * @typedef {'ok' | 'info' | 'warn' | 'danger' | 'neutral'} Tone
 * @typedef {[label: string, tone: Tone, icon?: IconName]} Badge Text first, so status never relies on colour alone.
 */

/** @type {Readonly<Record<string, { label: string, icon: IconName }>>} */
const SEVERITY = Object.freeze({
  critical: { label: 'Critical', icon: 'alert' },
  high: { label: 'High', icon: 'warn' },
  moderate: { label: 'Moderate', icon: 'info' },
  low: { label: 'Low', icon: 'check' },
});

/** @type {{ label: string, icon: IconName }} */
const OTHER_DOMAIN = { label: 'General situation', icon: 'info' };
/** @type {Readonly<Record<string, { label: string, icon: IconName }>>} */
const DOMAINS = Object.freeze({
  medical_emergency: { label: 'Medical emergency', icon: 'heart' },
  medical_history: { label: 'Medical history summary', icon: 'clipboard' },
  road_accident: { label: 'Road accident', icon: 'car' },
  fire: { label: 'Fire', icon: 'flame' },
  natural_disaster: { label: 'Natural disaster', icon: 'waves' },
  crime_or_safety: { label: 'Crime or personal safety', icon: 'shield' },
  public_health: { label: 'Public health', icon: 'users' },
  other: OTHER_DOMAIN,
});

const ACTORS = Object.freeze({
  caller: 'You',
  bystander: 'Bystander',
  caregiver: 'Caregiver',
  authority: 'Authorities',
});
const TIMEFRAMES = Object.freeze({
  immediately: 'Immediately',
  within_1_hour: 'Within 1 hour',
  today: 'Today',
  ongoing: 'Ongoing',
});
const FLAGS = Object.freeze({
  escalation_added: 'Added by safety check',
  dosage_removed: 'Dosage removed — follow your doctor',
  number_redacted: 'Unverified number removed',
});

/** @type {Badge} */
const UNVERIFIED_FACT = ['Not found in input — please confirm', 'warn', 'warn'];
/** @type {Badge} */
const WARNING_CHECK = ['Warning', 'warn', 'warn'];

/** @type {Readonly<Record<string, Badge>>} */
const FACT_STATUS = Object.freeze({
  grounded: ['Matched in your input', 'ok', 'check'],
  transcribed: ['Read from audio/image', 'info', 'info'],
  unverified: UNVERIFIED_FACT,
});
/** @type {Readonly<Record<string, Badge>>} `skipped` is deliberately absent: nothing is shown. */
const LIVE_STATUS = Object.freeze({
  corroborated: ['Corroborated by live web sources', 'ok', 'check'],
  contradicted: ['Contradicted by live web sources', 'danger', 'cross'],
  inconclusive: ['Inconclusive — no clear confirmation found', 'warn', 'warn'],
  error: ['Live web check unavailable', 'neutral', 'info'],
});
/** @type {Readonly<Record<string, Badge>>} */
const CHECK_STATUS = Object.freeze({
  pass: ['Pass', 'ok', 'check'],
  warn: WARNING_CHECK,
  fail: ['Fail', 'danger', 'cross'],
});

/** @type {Badge} */
export const VERIFIED_BADGE = ['Verified', 'ok', 'check'];
/** @type {Badge} */
export const REVIEW_BADGE = ['Needs human review', 'warn', 'warn'];

/** @param {unknown} severity @returns {string} e.g. `Critical`; `Unknown` for anything else. */
export const severityLabel = (severity) => lookup(SEVERITY, severity)?.label ?? 'Unknown';
/** @param {unknown} severity @returns {IconName} */
export const severityIcon = (severity) => lookup(SEVERITY, severity)?.icon ?? 'info';
/** @param {unknown} severity @returns {string} CSS class suffix, e.g. `sev-critical` or `sev-unknown`. */
export const severityClass = (severity) => `sev-${lookup(SEVERITY, severity) ? String(severity) : 'unknown'}`;

/** @param {unknown} domain @returns {string} e.g. `Road accident`. */
export const formatDomain = (domain) => (lookup(DOMAINS, domain) ?? OTHER_DOMAIN).label;
/** @param {unknown} domain @returns {IconName} */
export const domainIcon = (domain) => (lookup(DOMAINS, domain) ?? OTHER_DOMAIN).icon;
/** @param {unknown} actor @returns {string} e.g. `Bystander`. */
export const formatActor = (actor) => lookup(ACTORS, actor) ?? 'Anyone';
/** @param {unknown} timeframe @returns {string} e.g. `Within 1 hour`. */
export const formatTimeframe = (timeframe) => lookup(TIMEFRAMES, timeframe) ?? 'When possible';
/** @param {unknown} flag @returns {string} Why the safety check changed an action. */
export const flagLabel = (flag) => lookup(FLAGS, flag) ?? 'Adjusted by safety check';

/** @param {unknown} status @returns {Badge} */
export const factBadge = (status) => lookup(FACT_STATUS, status) ?? UNVERIFIED_FACT;
/** @param {unknown} status @returns {Badge | undefined} undefined when the check was skipped or is unknown. */
export const liveBadge = (status) => lookup(LIVE_STATUS, status);
/** @param {unknown} status @returns {Badge} */
export const checkBadge = (status) => lookup(CHECK_STATUS, status) ?? WARNING_CHECK;

/** @param {ActionCard} card @returns {boolean} Whether the server verified every check. */
export const isVerified = (card) => card.verification?.status === 'verified';
