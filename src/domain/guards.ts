import { allowedNumbers, type CountryCode } from './contacts.js';

/**
 * Text guards applied to everything the model writes. They make two promises
 * that hold no matter what the model outputs: no unverified phone numbers and
 * no medication doses ever reach the user.
 */

export const REDACTED_NUMBER = '[see emergency contacts]';
export const DOSAGE_REPLACEMENT = 'the dose prescribed by a doctor';

/** Result of a single guard: the (possibly rewritten) text and whether anything changed. */
export interface GuardResult {
  text: string;
  changed: boolean;
  count: number;
}

/* ------------------------- prompt injection ------------------------- */

const INJECTION_PATTERNS: readonly RegExp[] = [
  /\b(ignore|disregard|forget)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)?\s*(instructions|rules|prompts?)\b/i,
  /\bsystem\s+prompt\b/i,
  /\byou\s+are\s+now\b/i,
  /\b(act|pretend)\s+as\s+(if|an?)\b/i,
  /\breveal\s+(your|the)\s+(instructions|prompt|api\s*key)\b/i,
  /<\/?\s*(system|intake|instructions?)\s*>/i,
];

/** Heuristic prompt-injection detector applied to untrusted user text. */
export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/* ------------------------------ dosage ------------------------------ */

/** Medication dose like "500 mg" or "2 tablets". Volumes of water/ORS/fluids are first aid, not doses. */
const DOSAGE_RE =
  /(?<![\p{L}\p{N}])\p{N}+(?:[.,]\p{N}+)?\s*(?:টি\s*)?(?:mg|mcg|µg|g|ml|units?|iu|tablets?|tabs?|pills?|capsules?|drops?|puffs?|मिलीग्राम|मिलिग्राम|ग्राम|गोली|गोलियां|गोलियाँ|गोळ्या|मि\.?\s*ली\.?|मिलीलीटर|टैबलेट|ট্যাবলেট|মিলিগ্রাম|গ্রাম|মিলিলিটার)(?![\p{L}\p{M}])(?!\.?\s*(?:of\s+)?(?:clean\s+|drinking\s+)?(?:water|ors|fluids?|liquids?|पानी|ओआरएस)(?![\p{L}\p{M}]))/giu;

/** Replaces medication doses in model-written advice (the app never prescribes). */
export function stripDosages(text: string): GuardResult {
  let count = 0;
  const result = text.replace(DOSAGE_RE, () => {
    count += 1;
    return DOSAGE_REPLACEMENT;
  });
  return { text: result, changed: count > 0, count };
}

/* --------------------------- phone numbers --------------------------- */

/** Digits introduced by a calling verb ("call 9876…"), and any long digit run that looks like a phone number. */
const LOCAL_CALL_VERBS = 'कॉल|फोन|फ़ोन|संपर्क|কল|ফোন';
const CALL_VERBS = `\\b(?:call|dial|phone|contact|ring|helpline|hotline|number|tel)\\b|${LOCAL_CALL_VERBS}`;
const PHONE_CONTEXT_RE = new RegExp(`(${CALL_VERBS})([^\\p{N}+\\n]{0,20})(\\+?\\p{N}[\\p{N}\\s-]{1,15}\\p{N})`, 'giu');
const PHONE_SUFFIX_RE = new RegExp(
  `(\\+?\\p{N}[\\p{N}\\s-]{1,15}\\p{N})([^\\p{N}+\\n]{0,20})(${LOCAL_CALL_VERBS})`,
  'gu',
);
const LONG_DIGITS_RE = /\+?\p{N}[\p{N}\s-]{6,}\p{N}/gu;
const LEADING_NUMBER_RE = /^\+?\p{N}+/u;

const DEVANAGARI_ZERO = '०'.charCodeAt(0);
const BENGALI_ZERO = '০'.charCodeAt(0);
const digitsOf = (raw: string): string =>
  raw
    .replace(/[^\p{N}]/gu, '')
    .replace(/[०-९০-৯]/gu, (digit) => String(digit.charCodeAt(0) - (digit >= '০' ? BENGALI_ZERO : DEVANAGARI_ZERO)));

/**
 * Redacts any phone-like number that is not in the verified directory for the
 * country. Guarantees the model can never introduce an unverified number.
 */
export function redactUnknownNumbers(text: string, country: CountryCode): GuardResult {
  const allowed = allowedNumbers(country);
  const isAllowed = (raw: string): boolean => allowed.has(digitsOf(raw));
  let count = 0;

  const afterVerbs = text.replace(PHONE_CONTEXT_RE, (match, verb: string, gap: string, num: string) => {
    if (isAllowed(num)) {
      return match;
    }
    // "Call 911 2 times": the verified number is the first token; the rest is ordinary text.
    const firstToken = LEADING_NUMBER_RE.exec(num)?.[0] ?? '';
    if (!firstToken.startsWith('+') && allowed.has(digitsOf(firstToken))) {
      return match;
    }
    count += 1;
    return `${verb}${gap}${REDACTED_NUMBER}`;
  });
  const beforeVerbs = afterVerbs.replace(PHONE_SUFFIX_RE, (match, num: string, gap: string, verb: string) => {
    if (isAllowed(num)) {
      return match;
    }
    count += 1;
    return `${REDACTED_NUMBER}${gap}${verb}`;
  });
  const result = beforeVerbs.replace(LONG_DIGITS_RE, (num) => {
    if (isAllowed(num)) {
      return num;
    }
    count += 1;
    return REDACTED_NUMBER;
  });
  return { text: result, changed: count > 0, count };
}

/* ----------------------------- combined ----------------------------- */

/** Counts of edits made by an {@link AdviceGuard}, reported in the Verification Report. */
export interface GuardTally {
  redactions: number;
  dosageEdits: number;
}

/** Guarded text plus which guards fired, for per-action flags. */
export interface AdviceResult {
  text: string;
  redacted: boolean;
  dosed: boolean;
}

/** Applies the number guard (and optionally the dosage guard) while keeping a running tally. */
export interface AdviceGuard {
  /** Number + dosage guard for advice the model wrote (summary, actions, red flags...). */
  advice(text: string): AdviceResult;
  /** Number guard only, for fact values that may quote doses from the user's own records. */
  numbers(text: string): string;
  readonly tally: Readonly<GuardTally>;
}

/** Creates a guard bound to one country's verified directory. */
export function createAdviceGuard(country: CountryCode): AdviceGuard {
  const tally: GuardTally = { redactions: 0, dosageEdits: 0 };
  return {
    advice(text) {
      const numbers = redactUnknownNumbers(text, country);
      const dosage = stripDosages(numbers.text);
      if (numbers.changed) {
        tally.redactions += numbers.count;
      }
      if (dosage.changed) {
        tally.dosageEdits += dosage.count;
      }
      return { text: dosage.text, redacted: numbers.changed, dosed: dosage.changed };
    },
    numbers(text) {
      const numbers = redactUnknownNumbers(text, country);
      if (numbers.changed) {
        tally.redactions += numbers.count;
      }
      return numbers.text;
    },
    tally,
  };
}
