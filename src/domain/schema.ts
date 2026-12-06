import { z } from 'zod';
import { LANGUAGE_CODES } from './languages.js';
import { COUNTRY_CODES } from './contacts.js';

/* ------------------------------------------------------------------ */
/* Request                                                             */
/* ------------------------------------------------------------------ */

export const MAX_TEXT_CHARS = 10_000;
const REQUEST_LIMITS = {
  files: 4,
  fileBytes: 5_242_880,
  fileNameChars: 120,
  base64MinimumChars: 4,
  fileBytesPerMegabyte: 1_048_576,
  latitudeDegrees: 90,
  longitudeDegrees: 180,
} as const;
const BASE64_BYTES_PER_GROUP = 3;
const BASE64_CHARACTERS_PER_GROUP = 4;
export const MAX_FILES = REQUEST_LIMITS.files;
export const MAX_FILE_BYTES = REQUEST_LIMITS.fileBytes;

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
] as const;

/** Union of the accepted Intake file MIME types. */
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Decoded byte length of a base64 string without allocating a buffer. */
export function base64DecodedBytes(b64: string): number {
  const padding = base64Padding(b64);
  return Math.floor((b64.length * BASE64_BYTES_PER_GROUP) / BASE64_CHARACTERS_PER_GROUP) - padding;
}

const base64Padding = (value: string): number => {
  if (value.endsWith('==')) {
    return 2;
  }
  if (value.endsWith('=')) {
    return 1;
  }
  return 0;
};

export const IntakeFileSchema = z
  .object({
    name: z.string().trim().max(REQUEST_LIMITS.fileNameChars).default('upload'),
    mimeType: z.enum(ALLOWED_MIME_TYPES),
    data: z
      .string()
      .min(REQUEST_LIMITS.base64MinimumChars)
      .regex(BASE64_RE, { error: 'must be base64' })
      .refine((d) => base64DecodedBytes(d) <= MAX_FILE_BYTES, {
        error: `file exceeds ${String(MAX_FILE_BYTES / REQUEST_LIMITS.fileBytesPerMegabyte)} MB`,
      }),
  })
  .strict();

/** One validated, base64-encoded Intake file. */
export type IntakeFile = z.infer<typeof IntakeFileSchema>;

export const AnalyzeRequestSchema = z
  .object({
    text: z.string().trim().max(MAX_TEXT_CHARS).optional(),
    files: z.array(IntakeFileSchema).max(MAX_FILES).default([]),
    language: z.enum(LANGUAGE_CODES).default('en'),
    country: z.enum(COUNTRY_CODES).default('IN'),
    location: z
      .object({
        lat: z.number().min(-REQUEST_LIMITS.latitudeDegrees).max(REQUEST_LIMITS.latitudeDegrees),
        lng: z.number().min(-REQUEST_LIMITS.longitudeDegrees).max(REQUEST_LIMITS.longitudeDegrees),
      })
      .strict()
      .optional(),
    liveCheck: z.boolean().default(false),
  })
  .strict()
  .refine((r) => (r.text !== undefined && r.text.length > 0) || r.files.length > 0, {
    error: 'Provide text or at least one file',
    path: ['text'],
  });

/** Validated body of POST /api/analyze. */
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

/* ------------------------------------------------------------------ */
/* Model output (Gemini structured response)                           */
/* ------------------------------------------------------------------ */

const DOMAINS = [
  'medical_emergency',
  'medical_history',
  'road_accident',
  'fire',
  'natural_disaster',
  'crime_or_safety',
  'public_health',
  'other',
] as const;

export const SEVERITIES = ['critical', 'high', 'moderate', 'low'] as const;
export const ACTORS = ['caller', 'bystander', 'caregiver', 'authority'] as const;
export const TIMEFRAMES = ['immediately', 'within_1_hour', 'today', 'ongoing'] as const;
/** Who should perform an action. */
export type Actor = (typeof ACTORS)[number];
/** When an action must happen. */
export type Timeframe = (typeof TIMEFRAMES)[number];
export const SERVICES = [
  'general_emergency',
  'ambulance',
  'police',
  'fire',
  'disaster',
  'child_helpline',
  'women_helpline',
] as const;

/** Upper bounds applied after validation so oversized model answers are trimmed, not rejected. */
export const OUTPUT_LIMITS = {
  facts: 15,
  actions: 8,
  redFlags: 6,
  missingInformation: 5,
  sourceTextChars: 20_000,
  fieldChars: 600,
  labelChars: 80,
  evidenceChars: 200,
  detectedLanguageChars: 60,
} as const;

/** Typed metadata attached to every generated Action Card. */
export interface CardMeta {
  requestId: string;
  model: string;
  cached: boolean;
  latencyMs: number;
  outputLanguage: string;
}

/** Situation category chosen by the model. */
export type Domain = (typeof DOMAINS)[number];
/** Urgency level, most urgent first. */
export type Severity = (typeof SEVERITIES)[number];
/** Emergency service id; numbers come only from the verified directory. */
export type Service = (typeof SERVICES)[number];

const ModelFactSchema = z.object({
  label: z.string().min(1).describe('Short name of the fact, e.g. "Allergy", "Location", "Injury".'),
  value: z.string().min(1).describe('Normalized value of the fact in the output language.'),
  evidence: z
    .string()
    .describe(
      `Exact verbatim quote (3-${String(OUTPUT_LIMITS.evidenceChars)} chars) copied from the intake or sourceText that supports this fact.`,
    ),
  confidence: z.number().min(0).max(1).describe('Confidence 0..1 that the fact is correct.'),
});

export const ModelActionSchema = z.object({
  instruction: z
    .string()
    .min(1)
    .describe('One short imperative step in the output language. No phone numbers. No medication doses.'),
  actor: z.enum(ACTORS).describe('Who should perform the step.'),
  timeframe: z.enum(TIMEFRAMES).describe('When the step must happen.'),
  rationale: z.string().describe('One short sentence explaining why the step matters.'),
});

export const ModelOutputSchema = z.object({
  sourceText: z
    .string()
    .describe(
      'Verbatim transcription of ALL inputs in their original language: typed text, speech in audio, and text visible in images/PDFs.',
    ),
  detectedLanguage: z.string().describe('Language(s) of the input, e.g. "Hindi + English".'),
  domain: z.enum(DOMAINS).describe('Best matching situation category.'),
  severity: z.enum(SEVERITIES).describe('critical = life threatening now; high = urgent within hours; moderate; low.'),
  summary: z.string().min(1).describe('2-3 sentence plain-language summary in the output language.'),
  facts: z.array(ModelFactSchema).describe(`Up to ${String(OUTPUT_LIMITS.facts)} key structured facts.`),
  actions: z
    .array(ModelActionSchema)
    .min(1)
    .describe(`Up to ${String(OUTPUT_LIMITS.actions)} actions ordered by priority, most urgent first.`),
  redFlags: z
    .array(z.string())
    .describe(`Up to ${String(OUTPUT_LIMITS.redFlags)} warning signs that require escalation.`),
  missingInformation: z
    .array(z.string())
    .describe(`Up to ${String(OUTPUT_LIMITS.missingInformation)} questions whose answers would change the plan.`),
  services: z.array(z.enum(SERVICES)).describe('Emergency services relevant to this situation.'),
});

/** Validated Gemini structured response. */
export type ModelOutput = z.infer<typeof ModelOutputSchema>;
/** One fact extracted by the model, with its evidence quote. */
export type ModelFact = z.infer<typeof ModelFactSchema>;
/** One action proposed by the model. */
export type ModelAction = z.infer<typeof ModelActionSchema>;

/**
 * JSON Schema passed to Gemini as `responseJsonSchema`, generated from the zod
 * schema so the model contract and runtime validation can never drift apart.
 */
export const modelOutputJsonSchema: Record<string, unknown> = (() => {
  const schema = z.toJSONSchema(ModelOutputSchema) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
})();

/* ------------------------------------------------------------------ */
/* Action Card (API response)                                          */
/* ------------------------------------------------------------------ */

export type FactStatus = 'grounded' | 'transcribed' | 'unverified';
/** Outcome of one verification check. */
export type CheckStatus = 'pass' | 'warn' | 'fail';
/** Edit the Verification Engine made to an action. */
export type ActionFlag = 'dosage_removed' | 'number_redacted' | 'escalation_added';

/** Model fact plus where its evidence was found and whether a person must confirm it. */
export interface VerifiedFact extends ModelFact {
  status: FactStatus;
  needsReview: boolean;
}

/** Model action plus the guard edits applied to it. */
export interface VerifiedAction extends ModelAction {
  flags: ActionFlag[];
}

/** Every check the Verification Engine can report (typos in check ids fail type-checking). */
export type CheckId =
  | 'schema'
  | 'evidence_grounding'
  | 'low_confidence'
  | 'phone_number_guard'
  | 'dosage_guard'
  | 'critical_escalation'
  | 'contact_resolution'
  | 'prompt_injection'
  | 'live_check';

/** Result of one deterministic verification check. */
export interface VerificationCheck {
  id: CheckId;
  status: CheckStatus;
  message: string;
}

/** Overall verification status, grounding score and per-check results. */
export interface VerificationReport {
  status: 'verified' | 'needs_review';
  groundingScore: number;
  checks: VerificationCheck[];
}

/** Verified emergency contact with a ready-to-dial tel: URI. */
export interface EmergencyContact {
  service: Service;
  label: string;
  number: string;
  tel: string;
}

/** Outcome of the optional Google Search live check. */
export type LiveCheckStatus = 'corroborated' | 'contradicted' | 'inconclusive' | 'skipped' | 'error';

/** Web source returned by Google Search grounding. */
export interface LiveCheckSource {
  title: string;
  url: string;
}

/** Live check status, explanation and sources. */
export interface LiveCheckResult {
  status: LiveCheckStatus;
  note: string;
  sources: LiveCheckSource[];
}

/** Google Maps search link for nearby services. */
export interface MapsLink {
  label: string;
  url: string;
}

/** The API response: a structured, verified Action Card. */
export interface ActionCard {
  domain: Domain;
  severity: Severity;
  summary: string;
  detectedLanguage: string;
  sourceText: string;
  facts: VerifiedFact[];
  actions: VerifiedAction[];
  redFlags: string[];
  missingInformation: string[];
  contacts: EmergencyContact[];
  verification: VerificationReport;
  liveCheck: LiveCheckResult;
  smsText: string;
  mapsLinks: MapsLink[];
  disclaimer: string;
  meta: CardMeta;
}
