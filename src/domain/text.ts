/**
 * Text utilities used by the Verification Engine to decide whether a model
 * "evidence" quote really appears in the user's Intake.
 */

/**
 * Normalizes text for tolerant matching: Unicode NFKC, lower case, curly quotes
 * and dashes unified, punctuation removed, whitespace collapsed. Works for any
 * script (Devanagari, Tamil, Arabic, ...) because it keeps all letters/marks/numbers.
 */
export function normalizeForMatch(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’“”`"']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/** Negation words (English, Hindi/Hinglish, Bengali) that must appear in the input if a quote uses them. */
const NEGATION_WORDS: ReadonlySet<string> = new Set([
  'not',
  'no',
  'never',
  'none',
  'without',
  'nahi',
  'nahin',
  'na',
  'नहीं',
  'ना',
  'না',
  'নেই',
]);

/** Minimum normalized evidence length; shorter quotes are too generic to prove anything. */
export const MIN_EVIDENCE_CHARS = 3;

/** Minimum share of evidence words that must appear inside one corpus window for a fuzzy match. */
const FUZZY_MATCH_RATIO = 0.8;
const MIN_FUZZY_WORDS = 3;

const isNumber = (w: string): boolean => /^\p{N}+$/u.test(w);

/** True when the words just before or after a match negate it ("not diabetic", "diabetic nahi"). */
function negatedAround(corpusWords: readonly string[], start: number, end: number, needle: readonly string[]): boolean {
  const neighbours = [corpusWords[start - 1], corpusWords[end]].filter((w): w is string => w !== undefined);
  return neighbours.some((w) => NEGATION_WORDS.has(w) && !needle.includes(w));
}

function hasExactEvidence(corpusWords: readonly string[], words: readonly string[]): boolean {
  for (let start = 0; start + words.length <= corpusWords.length; start += 1) {
    const exact = words.every((word, index) => corpusWords[start + index] === word);
    if (exact && !negatedAround(corpusWords, start, start + words.length, words)) {
      return true;
    }
  }
  return false;
}

function matchesWindow(window: readonly string[], words: readonly string[], required: readonly string[]): boolean {
  const hasExtraNegation = window.some((word) => NEGATION_WORDS.has(word) && !words.includes(word));
  if (hasExtraNegation || required.some((word) => !window.includes(word))) {
    return false;
  }
  const hits = words.filter((word) => window.includes(word)).length;
  return hits / words.length >= FUZZY_MATCH_RATIO;
}

function hasFuzzyEvidence(corpusWords: readonly string[], words: readonly string[]): boolean {
  const required = words.filter((word) => isNumber(word) || NEGATION_WORDS.has(word));
  const windowSize = words.length + 2;
  for (let start = 0; start < corpusWords.length; start += 1) {
    if (matchesWindow(corpusWords.slice(start, start + windowSize), words, required)) {
      return true;
    }
  }
  return false;
}

/**
 * True when `evidence` occurs in `corpus` after normalization, without a
 * negation the quote does not contain. If there is no exact match, the quote is
 * accepted when one nearby window holds ≥ 80% of its words, all of its numbers
 * and negations, and no extra negation (models sometimes drop a filler word).
 */
export function containsEvidence(corpus: string, evidence: string): boolean {
  const needle = normalizeForMatch(evidence);
  if (needle.length < MIN_EVIDENCE_CHARS) {
    return false;
  }
  const haystack = normalizeForMatch(corpus);
  if (haystack.length === 0) {
    return false;
  }

  const corpusWords = haystack.split(' ');
  const words = needle.split(' ');

  if (hasExactEvidence(corpusWords, words)) {
    return true;
  }
  if (words.length < MIN_FUZZY_WORDS) {
    return false;
  }
  return hasFuzzyEvidence(corpusWords, words);
}

/** Truncates to `max` characters on a code point boundary, appending an ellipsis. */
export function truncate(input: string, max: number): string {
  const chars = Array.from(input);
  if (chars.length <= max) {
    return input;
  }
  return `${chars
    .slice(0, Math.max(0, max - 1))
    .join('')
    .trimEnd()}…`;
}

/** Collapses internal whitespace and trims. */
export function squish(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}
