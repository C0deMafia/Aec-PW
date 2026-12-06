import type { CountryCode } from './contacts.js';
import { applyCriticalEscalation } from './escalation.js';
import { createAdviceGuard, detectPromptInjection, type AdviceGuard } from './guards.js';
import type {
  ActionFlag,
  CheckId,
  FactStatus,
  ModelOutput,
  Service,
  VerificationCheck,
  VerificationReport,
  VerifiedAction,
  VerifiedFact,
} from './schema.js';
import { containsEvidence } from './text.js';

/**
 * Verification Engine: deterministic checks run on every validated model
 * response before it reaches the user. Pure functions, no I/O.
 *
 *   facts → grounding + confidence → guards (numbers, doses) → escalation → injection → status
 */

/** Facts below this confidence are flagged for human confirmation. */
const LOW_CONFIDENCE_THRESHOLD = 0.6;
const PERCENT_SCALE = 100;
/** Share of facts that must be traceable to the Intake for the card to count as verified. */
const MIN_GROUNDING_SCORE = 0.8;
/** Checks that must pass for the card to be marked "verified". */
const MUST_PASS: ReadonlySet<CheckId> = new Set<CheckId>(['evidence_grounding', 'low_confidence', 'prompt_injection']);

/** Inputs to runVerification. */
export interface VerificationInput {
  output: ModelOutput;
  /** Text typed by the user (trusted as evidence). */
  userText: string;
  /** Whether the Intake contained audio/image/PDF files (enables `transcribed` status). */
  hasFiles: boolean;
  country: CountryCode;
  /** Output language of the card; used for any action the engine adds. Default `en`. */
  language?: string;
}

/** Repaired card content plus the Verification Report. */
export interface VerificationResult {
  summary: string;
  facts: VerifiedFact[];
  actions: VerifiedAction[];
  redFlags: string[];
  missingInformation: string[];
  services: Service[];
  report: VerificationReport;
}

/* ------------------------------ facts ------------------------------ */

/**
 * Where a fact's evidence quote was found: in the user's typed text (`grounded`),
 * only in the model's transcription of attached files (`transcribed`), or nowhere.
 */
function factStatus(evidence: string, userText: string, transcription: string | undefined): FactStatus {
  if (containsEvidence(userText, evidence)) {
    return 'grounded';
  }
  if (transcription !== undefined && containsEvidence(transcription, evidence)) {
    return 'transcribed';
  }
  return 'unverified';
}

/** Classifies each fact by where its evidence quote was found and flags facts that need a human. */
function verifyFacts(output: ModelOutput, userText: string, hasFiles: boolean, guard: AdviceGuard): VerifiedFact[] {
  const transcription = hasFiles ? output.sourceText : undefined;
  return output.facts.map((fact) => {
    const status = factStatus(fact.evidence, userText, transcription);
    const needsReview = status === 'unverified' || fact.confidence < LOW_CONFIDENCE_THRESHOLD;
    // Grounded facts may legitimately quote numbers from the user's own records; unverified ones may not.
    const value = status === 'unverified' ? guard.numbers(fact.value) : fact.value;
    return { ...fact, value, status, needsReview };
  });
}

const traceableCount = (facts: readonly VerifiedFact[]): number =>
  facts.filter((f) => f.status !== 'unverified').length;

/** Share of facts traceable to the input, rounded to 2 decimals (0 when there are no facts). */
export function groundingScoreOf(facts: readonly VerifiedFact[]): number {
  if (facts.length === 0) {
    return 0;
  }
  return Math.round((traceableCount(facts) / facts.length) * PERCENT_SCALE) / PERCENT_SCALE;
}

function groundingCheck(facts: readonly VerifiedFact[], score: number): VerificationCheck {
  if (facts.length === 0) {
    return {
      id: 'evidence_grounding',
      status: 'warn',
      message: 'No facts could be extracted, so nothing could be checked against the input.',
    };
  }
  const traceable = traceableCount(facts);
  return {
    id: 'evidence_grounding',
    status: score >= MIN_GROUNDING_SCORE ? 'pass' : 'warn',
    message: `${String(traceable)} of ${String(facts.length)} facts are traceable to the input (${String(Math.round(score * PERCENT_SCALE))}%).`,
  };
}

function confidenceCheck(facts: readonly VerifiedFact[]): VerificationCheck {
  const low = facts.filter((f) => f.confidence < LOW_CONFIDENCE_THRESHOLD);
  return {
    id: 'low_confidence',
    status: low.length === 0 ? 'pass' : 'warn',
    message:
      low.length === 0
        ? 'All facts have adequate confidence.'
        : `Please confirm: ${low.map((f) => f.label).join(', ')}.`,
  };
}

/* ------------------------- model-written text ------------------------- */

function guardActions(output: ModelOutput, guard: AdviceGuard): VerifiedAction[] {
  return output.actions.map((action) => {
    const instruction = guard.advice(action.instruction);
    const rationale = guard.advice(action.rationale);
    const flags: ActionFlag[] = [];
    if (instruction.redacted || rationale.redacted) {
      flags.push('number_redacted');
    }
    if (instruction.dosed || rationale.dosed) {
      flags.push('dosage_removed');
    }
    return { ...action, instruction: instruction.text, rationale: rationale.text, flags };
  });
}

function guardChecks(guard: AdviceGuard): VerificationCheck[] {
  const { redactions, dosageEdits } = guard.tally;
  return [
    {
      id: 'phone_number_guard',
      status: 'pass',
      message:
        redactions === 0
          ? 'No unverified phone numbers in the answer.'
          : `Removed ${String(redactions)} unverified phone number(s); use the verified contacts below.`,
    },
    {
      id: 'dosage_guard',
      status: 'pass',
      message:
        dosageEdits === 0
          ? 'No medication doses were suggested.'
          : `Removed ${String(dosageEdits)} suggested medication dose(s); follow a doctor's prescription.`,
    },
  ];
}

/* ---------------------------- other checks ---------------------------- */

const CONTACT_RESOLUTION_CHECK: VerificationCheck = {
  id: 'contact_resolution',
  status: 'pass',
  message: 'Emergency numbers come from the verified directory, not from the AI model.',
};

function injectionCheck(userText: string, sourceText: string): VerificationCheck {
  const suspected = detectPromptInjection(userText) || detectPromptInjection(sourceText);
  return {
    id: 'prompt_injection',
    status: suspected ? 'warn' : 'pass',
    message: suspected
      ? 'The input contains instruction-like text; it was treated strictly as data. Review the card carefully.'
      : 'No instruction-like text detected in the input.',
  };
}

/** "verified" only when nothing failed and every must-pass check passed. */
export function overallStatus(checks: readonly VerificationCheck[]): VerificationReport['status'] {
  const ok = checks.every((c) => c.status !== 'fail' && (!MUST_PASS.has(c.id) || c.status === 'pass'));
  return ok ? 'verified' : 'needs_review';
}

/* ------------------------------ engine ------------------------------ */

/**
 * Runs every deterministic check on a validated model response and returns the
 * repaired content plus a Verification Report.
 */
export function runVerification(input: VerificationInput): VerificationResult {
  const { output, userText, hasFiles, country } = input;
  const guard = createAdviceGuard(country);

  const facts = verifyFacts(output, userText, hasFiles, guard);
  const groundingScore = groundingScoreOf(facts);
  const summary = guard.advice(output.summary).text;
  const guarded = guardActions(output, guard);
  const redFlags = output.redFlags.map((item) => guard.advice(item).text);
  const missingInformation = output.missingInformation.map((item) => guard.advice(item).text);

  const services = new Set<Service>(['general_emergency', ...output.services]);
  const escalation = applyCriticalEscalation({
    actions: guarded,
    severity: output.severity,
    services,
    country,
    language: input.language ?? 'en',
  });

  const checks: VerificationCheck[] = [
    { id: 'schema', status: 'pass', message: 'Model output matched the required structure.' },
    groundingCheck(facts, groundingScore),
    confidenceCheck(facts),
    ...guardChecks(guard),
    escalation.check,
    CONTACT_RESOLUTION_CHECK,
    injectionCheck(userText, output.sourceText),
  ];

  return {
    summary,
    facts,
    actions: escalation.actions,
    redFlags,
    missingInformation,
    services: Array.from(services),
    report: { status: overallStatus(checks), groundingScore, checks },
  };
}
