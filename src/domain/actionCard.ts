import { resolveContacts, type CountryCode } from './contacts.js';
import {
  OUTPUT_LIMITS,
  type ActionCard,
  type EmergencyContact,
  type LiveCheckResult,
  type MapsLink,
  type ModelOutput,
  type Service,
  type Severity,
} from './schema.js';
import { squish, truncate } from './text.js';
import { overallStatus, type VerificationResult } from './verify.js';

export const DISCLAIMER =
  'LifeBridge is an AI assistant, not a medical professional or emergency service. ' +
  'In any life-threatening situation call the emergency number shown on this card first. ' +
  'Facts marked "needs review" must be confirmed by a person.';

export const SMS_MAX_CHARS = 300;

/** Budget for each part of the SMS text so the whole message fits {@link SMS_MAX_CHARS}. */
const SMS_PART_CHARS = { summary: 140, firstAction: 80 } as const;
/** Decimal places for coordinates: 4 in the SMS (about 11 m), 5 in map searches (about 1 m). */
const SMS_COORD_DECIMALS = 4;

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface BuildCardInput {
  output: ModelOutput;
  verification: VerificationResult;
  country: CountryCode;
  outputLanguage: string;
  location: Coordinates | undefined;
  liveCheck: LiveCheckResult;
  meta: { requestId: string; model: string; latencyMs: number };
}

const MAP_QUERIES: Partial<Record<Service, { label: string; query: string }>> = {
  ambulance: { label: 'Nearest hospitals', query: 'hospital' },
  general_emergency: { label: 'Nearest hospitals', query: 'hospital' },
  police: { label: 'Nearest police station', query: 'police station' },
  fire: { label: 'Nearest fire station', query: 'fire station' },
  disaster: { label: 'Nearest relief shelters', query: 'relief shelter' },
};

/** Google Maps search links (Maps URLs API) for services relevant to the situation. */
export function buildMapsLinks(services: readonly Service[], location: Coordinates | undefined): MapsLink[] {
  if (location === undefined) return [];
  const coords = `${location.lat.toFixed(5)},${location.lng.toFixed(5)}`;
  const seen = new Set<string>();
  const links: MapsLink[] = [];
  for (const service of services) {
    const target = MAP_QUERIES[service];
    if (target === undefined || seen.has(target.query)) continue;
    seen.add(target.query);
    const params = new URLSearchParams({ api: '1', query: `${target.query} near ${coords}` });
    links.push({ label: target.label, url: `https://www.google.com/maps/search/?${params.toString()}` });
  }
  return links;
}

const SEVERITY_TAG: Record<Severity, string> = {
  critical: 'CRITICAL',
  high: 'URGENT',
  moderate: 'MODERATE',
  low: 'LOW',
};

/** Short, plain-text message that fits a single SMS / WhatsApp forward on weak networks. */
export function buildSmsText(input: {
  severity: Severity;
  summary: string;
  firstAction: string | undefined;
  contacts: readonly EmergencyContact[];
  location: Coordinates | undefined;
}): string {
  const parts = [
    `[LifeBridge ${SEVERITY_TAG[input.severity]}]`,
    truncate(squish(input.summary), SMS_PART_CHARS.summary),
  ];
  if (input.firstAction !== undefined) {
    parts.push(`Do now: ${truncate(squish(input.firstAction), SMS_PART_CHARS.firstAction)}`);
  }
  const primary = input.contacts[0];
  if (primary !== undefined) parts.push(`Call ${primary.number}.`);
  if (input.location !== undefined) {
    parts.push(
      `Loc: ${input.location.lat.toFixed(SMS_COORD_DECIMALS)},${input.location.lng.toFixed(SMS_COORD_DECIMALS)}`,
    );
  }
  return truncate(parts.join(' '), SMS_MAX_CHARS);
}

const clip = (s: string): string => truncate(s, OUTPUT_LIMITS.fieldChars);

/** Includes live evidence in the report without mutating deterministic verification. */
function cardReport({ verification, liveCheck }: BuildCardInput): VerificationResult['report'] {
  const checks = [...verification.report.checks];
  if (liveCheck.status !== 'skipped') {
    checks.push({
      id: 'live_check',
      status: liveCheck.status === 'corroborated' ? 'pass' : liveCheck.status === 'contradicted' ? 'fail' : 'warn',
      message: `Live web cross-check: ${liveCheck.status}.`,
    });
  }
  return { ...verification.report, checks, status: overallStatus(checks) };
}

function cardActions(actions: VerificationResult['actions']): ActionCard['actions'] {
  // +1 leaves room for the "call now" step the escalation check may prepend.
  return actions.slice(0, OUTPUT_LIMITS.actions + 1).map((action) => ({
    ...action,
    instruction: clip(action.instruction),
    rationale: clip(action.rationale),
  }));
}

function cardFacts(facts: VerificationResult['facts']): ActionCard['facts'] {
  return facts.slice(0, OUTPUT_LIMITS.facts).map((fact) => ({
    ...fact,
    label: truncate(fact.label, OUTPUT_LIMITS.labelChars),
    value: clip(fact.value),
    evidence: truncate(fact.evidence, OUTPUT_LIMITS.evidenceChars),
  }));
}

/** Assembles the final, size-bounded Action Card returned by the API. */
export function buildActionCard(input: BuildCardInput): ActionCard {
  const { output, verification, country, location } = input;
  const contacts = resolveContacts(country, verification.services);
  const actions = cardActions(verification.actions);
  const summary = clip(verification.summary);

  return {
    domain: output.domain,
    severity: output.severity,
    summary,
    detectedLanguage: truncate(output.detectedLanguage, OUTPUT_LIMITS.detectedLanguageChars),
    sourceText: truncate(output.sourceText, OUTPUT_LIMITS.sourceTextChars),
    facts: cardFacts(verification.facts),
    actions,
    redFlags: verification.redFlags.slice(0, OUTPUT_LIMITS.redFlags).map(clip),
    missingInformation: verification.missingInformation.slice(0, OUTPUT_LIMITS.missingInformation).map(clip),
    contacts,
    verification: cardReport(input),
    liveCheck: input.liveCheck,
    smsText: buildSmsText({
      severity: output.severity,
      summary,
      firstAction: actions[0]?.instruction,
      contacts,
      location,
    }),
    mapsLinks: buildMapsLinks(verification.services, location),
    disclaimer: DISCLAIMER,
    meta: { ...input.meta, cached: false, outputLanguage: input.outputLanguage },
  };
}
