// @ts-check
/**
 * Defensive readers for untrusted data (API responses, sessionStorage, model text).
 * Pure functions: no DOM access.
 */

/** `tel:` + optional `+` + 2-15 digits: the only phone links the UI will render. */
const TEL_RE = /^tel:\+?\d{2,15}$/;
const PERCENT = 100;

/**
 * Own-property lookup, so keys like `__proto__` or `constructor` from data never reach the prototype.
 * @template V
 * @param {Readonly<Record<string, V>>} map
 * @param {unknown} key
 * @returns {V | undefined}
 */
export const lookup = (map, key) => (typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined);

/**
 * The value when it is an array, else an empty array.
 * @template T
 * @param {readonly T[] | null | undefined} value
 * @returns {readonly T[]}
 */
export const list = (value) => (Array.isArray(value) ? value : []);

/**
 * String form of a value; `null` and `undefined` become ''.
 * @param {unknown} value
 * @returns {string}
 */
export const str = (value) => (value === undefined || value === null ? '' : String(value));

/**
 * A 0..1 ratio as a whole percentage, clamped to 0..100 (junk becomes 0).
 * @param {unknown} ratio
 * @returns {number}
 */
export const percent = (ratio) => Math.round(Math.min(1, Math.max(0, Number(ratio) || 0)) * PERCENT);

/**
 * Whether a value is a non-null object (and not an array), e.g. a parsed JSON object.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The `name` of a thrown value (e.g. `AbortError`, `NotAllowedError`), if it has one.
 * @param {unknown} err
 * @returns {unknown}
 */
export const errorName = (err) => (typeof err === 'object' && err !== null && 'name' in err ? err.name : undefined);

/**
 * Normalized URL if it is an absolute http(s) URL, else null (blocks `javascript:`, `data:`, …).
 * @param {unknown} url
 * @returns {string | null}
 */
export function safeHttpUrl(url) {
  try {
    const { protocol, href } = new URL(str(url));
    return protocol === 'https:' || protocol === 'http:' ? href : null;
  } catch {
    // Not a parseable URL: reject it rather than render an unsafe link.
    return null;
  }
}

/**
 * `tel:` href if it is a plain phone number, else null.
 * @param {unknown} tel
 * @returns {string | null}
 */
export const safeTel = (tel) => (TEL_RE.test(str(tel)) ? str(tel) : null);
