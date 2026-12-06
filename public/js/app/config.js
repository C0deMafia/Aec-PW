// @ts-check
/** Client defaults used until GET /api/config answers, and normalization of its response. */
import { isRecord } from '../safe.js';

/**
 * @typedef {import('../types.js').PublicConfig} AppConfig
 * @typedef {import('../types.js').Country} Country
 * @typedef {import('../types.js').Language} Language
 * @typedef {import('../types.js').Limits} Limits
 */

/**
 * Country shown before (or if) GET /api/config loads. Its only number is 112, the GSM-standard emergency
 * number that any mobile phone in India and the EU can dial, so the page is never without a number to call.
 * Every other number, and the full directory, comes only from the server.
 * @type {Readonly<Country>}
 */
export const FALLBACK_COUNTRY = Object.freeze({ code: 'IN', name: 'India', emergency: '112', contacts: [] });

const MAX_DEFAULT_FILE_BYTES = 5_242_880;

/**
 * Limits until the server's arrive. No file type is accepted before then: the server owns that list.
 * @type {Readonly<Limits>}
 */
const DEFAULT_LIMITS = Object.freeze({
  maxTextChars: 10_000,
  maxFiles: 4,
  maxFileBytes: MAX_DEFAULT_FILE_BYTES,
  allowedMimeTypes: [],
});

/**
 * Client-side deadline for POST /api/analyze until the server sends its own. Matches the server's
 * `requestTimeoutMs = 2 × GEMINI_TIMEOUT_MS + 10 s` (src/app.ts) with the default 30 s Gemini timeout.
 */
const DEFAULT_REQUEST_TIMEOUT_MS = 70_000;

/** @type {Readonly<AppConfig>} */
export const DEFAULT_CONFIG = Object.freeze({
  languages: [],
  countries: [FALLBACK_COUNTRY],
  limits: DEFAULT_LIMITS,
  aiAvailable: true,
  requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
});

/**
 * Non-empty array, or undefined.
 * @param {unknown} value
 * @returns {unknown[] | undefined}
 */
const nonEmpty = (value) => (Array.isArray(value) && value.length > 0 ? value : undefined);

/**
 * Server limits, each falling back to the default when missing or invalid.
 * @param {unknown} raw
 * @returns {Limits}
 */
function parseLimits(raw) {
  const data = isRecord(raw) ? raw : {};
  /** @param {'maxTextChars' | 'maxFiles' | 'maxFileBytes'} key */
  const positive = (key) => {
    const value = Number(data[key]);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_LIMITS[key];
  };
  return {
    maxTextChars: positive('maxTextChars'),
    maxFiles: positive('maxFiles'),
    maxFileBytes: positive('maxFileBytes'),
    allowedMimeTypes: Array.isArray(data.allowedMimeTypes)
      ? data.allowedMimeTypes.map(String)
      : DEFAULT_LIMITS.allowedMimeTypes,
  };
}

/**
 * Normalizes the GET /api/config body (our own same-origin server) and fills gaps with defaults.
 * @param {unknown} raw Parsed JSON.
 * @returns {AppConfig}
 */
export function parseConfig(raw) {
  const data = isRecord(raw) ? raw : {};
  const timeout = Number(data.requestTimeoutMs);
  return {
    languages: /** @type {Language[] | undefined} */ (nonEmpty(data.languages)) ?? [],
    countries: /** @type {Country[] | undefined} */ (nonEmpty(data.countries)) ?? [FALLBACK_COUNTRY],
    limits: parseLimits(data.limits),
    aiAvailable: data.aiAvailable !== false,
    requestTimeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_REQUEST_TIMEOUT_MS,
  };
}
