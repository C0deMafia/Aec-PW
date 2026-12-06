// @ts-check
/**
 * HTTP layer of the workspace: GET /api/config, POST /api/analyze, and the mapping
 * from API error codes to what the user sees.
 */
import { errorName, isRecord, lookup } from '../safe.js';
import { parseConfig } from './config.js';

/**
 * @typedef {import('../types.js').AnalyzeFailure} AnalyzeFailure
 * @typedef {import('../types.js').AnalyzeRequest} AnalyzeRequest
 * @typedef {import('../types.js').AnalyzeResult} AnalyzeResult
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').PublicConfig} AppConfig
 *
 * @typedef {object} FailureView What the workspace shows for a failed request.
 * @property {string} message Plain-language error, with validation details and the reference id.
 * @property {number | null} retryAfterMs When to offer Try again (0 = at once), or null for never.
 * @property {boolean} showFallback Whether to show the emergency number in place of the card.
 */

/** @type {Readonly<Record<string, string>>} */
const ERROR_MESSAGES = Object.freeze({
  VALIDATION_ERROR: 'Some of the input could not be accepted. Check the text and files, then try again.',
  PAYLOAD_TOO_LARGE: 'The attached files are too large to send. Remove a file or use smaller images.',
  RATE_LIMITED: 'Too many requests right now. Please wait a moment; the Try again button will appear.',
  AI_UNAVAILABLE:
    'The AI service is not configured on this server. If anyone is in danger, call the emergency number shown.',
  AI_TIMEOUT: 'The AI took too long to respond. Please try again.',
  AI_BAD_OUTPUT: 'The AI returned an answer we could not verify. Please try again.',
  AI_UPSTREAM_ERROR: 'The AI service is busy right now. Please try again in a moment.',
  INTERNAL: 'Something went wrong on our side. Please try again.',
  NETWORK: 'Could not reach LifeBridge. Check your connection and try again.',
  TIMEOUT: 'The request took too long and was cancelled. Please try again.',
});
const UNKNOWN_CODE = 'INTERNAL';
/** Failures where the emergency number is shown immediately instead of an Action Card. */
const FALLBACK_CODES = new Set([
  'AI_UNAVAILABLE',
  'AI_TIMEOUT',
  'AI_BAD_OUTPUT',
  'AI_UPSTREAM_ERROR',
  'INTERNAL',
  'NETWORK',
  'TIMEOUT',
]);
/** Transient failures that offer a Try again button. */
const RETRY_CODES = new Set([
  'AI_TIMEOUT',
  'AI_BAD_OUTPUT',
  'AI_UPSTREAM_ERROR',
  'INTERNAL',
  'NETWORK',
  'TIMEOUT',
  'RATE_LIMITED',
]);
/** Codes for HTTP errors that arrive without the JSON error envelope (e.g. from a proxy). */
const STATUS_CODES = Object.freeze({ 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED' });
const MAX_RETRY_AFTER_S = 60;
const DEFAULT_RETRY_AFTER_MS = 20_000;
const MS_PER_SECOND = 1000;
const MAX_DETAIL_CHARS = 200;
const JSON_HEADERS = Object.freeze({ Accept: 'application/json' });

/**
 * Loads and normalizes the public UI configuration.
 * @returns {Promise<AppConfig>}
 * @throws {Error} When the server cannot be reached or answers with an error status.
 */
export async function fetchConfig() {
  const res = await fetch('/api/config', { headers: JSON_HEADERS });
  if (!res.ok) {
    throw new Error(`GET /api/config failed with ${res.status}`);
  }
  /** @type {unknown} */
  const body = await res.json();
  return parseConfig(body);
}

/**
 * Milliseconds to wait before retrying, from the Retry-After header (seconds, capped at one minute).
 * @param {Headers} headers
 * @returns {number}
 */
function retryAfterMs(headers) {
  const seconds = Number(headers.get('Retry-After') ?? Number.NaN);
  return Number.isFinite(seconds) ? Math.min(seconds, MAX_RETRY_AFTER_S) * MS_PER_SECOND : DEFAULT_RETRY_AFTER_MS;
}

/**
 * Failure described by an error response: the `{ error: { code, message, details, requestId } }` envelope,
 * or the HTTP status when the body is not ours.
 * @param {Response} res
 * @param {unknown} body Parsed JSON, or null.
 * @returns {AnalyzeFailure}
 */
function failureFromResponse(res, body) {
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  const code = error.code ?? lookup(STATUS_CODES, String(res.status)) ?? UNKNOWN_CODE;
  return {
    code: /** @type {import('../types.js').FailureCode} */ (String(code)),
    message: String(error.message ?? ''),
    details: Array.isArray(error.details) ? error.details.map(String) : [],
    requestId: typeof error.requestId === 'string' ? error.requestId : undefined,
    retryAfterMs: retryAfterMs(res.headers),
  };
}

/**
 * POSTs the Intake. Never throws: resolves with `{ card }` or with an AnalyzeFailure.
 * @param {AnalyzeRequest} body
 * @param {number} timeoutMs The request is aborted (code `TIMEOUT`) after this long.
 * @returns {Promise<AnalyzeResult>}
 */
export async function postAnalyze(body, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    /** @type {unknown} */
    const data = await res.json().catch(() => null);
    if (res.ok && isRecord(data) && !data.error) {
      return { card: /** @type {ActionCard} */ (data) };
    }
    return failureFromResponse(res, data);
  } catch (err) {
    return { code: errorName(err) === 'AbortError' ? 'TIMEOUT' : 'NETWORK' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What to show for a failure: message, whether and when to offer Try again, and whether to show
 * the emergency number. Unknown codes are treated as INTERNAL.
 * @param {AnalyzeFailure} failure
 * @returns {FailureView}
 */
export function describeFailure({ code, message = '', details = [], requestId, retryAfterMs: wait = 0 }) {
  const known = lookup(ERROR_MESSAGES, code) ? code : UNKNOWN_CODE;
  const info = failureDetails(known, details, message);
  const text = failureMessage(known, info, requestId);
  return {
    message: text,
    retryAfterMs: retryDelay(known, wait),
    showFallback: FALLBACK_CODES.has(known),
  };
}

/**
 * @param {string} known
 * @param {string[]} details
 * @param {string} message
 * @returns {string}
 */
function failureDetails(known, details, message) {
  if (known !== 'VALIDATION_ERROR') {
    return '';
  }
  const content = details.length > 0 ? details.join('; ') : message;
  return content.slice(0, MAX_DETAIL_CHARS);
}

/**
 * @param {string} known
 * @param {string} info
 * @param {string | undefined} requestId
 * @returns {string}
 */
function failureMessage(known, info, requestId) {
  const parts = [lookup(ERROR_MESSAGES, known)];
  if (info) {
    parts.push(`(${info})`);
  }
  if (requestId) {
    parts.push(`Reference: ${requestId}.`);
  }
  return parts.join(' ');
}

/**
 * @param {string} known
 * @param {number} wait
 * @returns {number | null}
 */
function retryDelay(known, wait) {
  if (!RETRY_CODES.has(known)) {
    return null;
  }
  return known === 'RATE_LIMITED' ? wait : 0;
}
