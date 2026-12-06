import { resolveContacts, type CountryCode } from './contacts.js';
import {
  OUTPUT_LIMITS,
  type ActionCard,
  type CardMeta,
  type EmergencyContact,
  type LiveCheckResult,
  type MapsLink,
  type ModelOutput,
  type Service,
  type Severity,
  type VerificationCheck,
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
/** Decimal places for coordinates in compact SMS and maps searches. */
const COORD_DECIMALS = { sms: 4, maps: 5 } as const;

/** Latitude/longitude shared by the user (opt-in), in decimal degrees. */
export interface Coordinates {
  lat: number;
  lng: number;
}

/** Everything buildActionCard needs to assemble one Action Card. */
export interface BuildCardInput {
  output: ModelOutput;
  verification: VerificationResult;
  country: CountryCode;
  outputLanguage: string;
  location: Coordinates | undefined;
  liveCheck: LiveCheckResult;
  meta: Pick<CardMeta, 'requestId' | 'model' | 'latencyMs'>;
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
  if (location === undefined) {
    return [];
  }
  const coords = `${location.lat.toFixed(COORD_DECIMALS.maps)},${location.lng.toFixed(COORD_DECIMALS.maps)}`;
  const seen = new Set<string>();
  const links: MapsLink[] = [];
  for (const service of services) {
    const target = MAP_QUERIES[service];
    if (target === undefined || seen.has(target.query)) {
      continue;
    }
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
  if (primary !== undefined) {
    parts.push(`Call ${primary.number}.`);
  }
  if (input.location !== undefined) {
    parts.push(
      `Loc: ${input.location.lat.toFixed(COORD_DECIMALS.sms)},${input.location.lng.toFixed(COORD_DECIMALS.sms)}`,
    );
  }
  return truncate(parts.join(' '), SMS_MAX_CHARS);
}

const clip = (s: string): string => truncate(s, OUTPUT_LIMITS.fieldChars);

/** Includes live evidence in the report without mutating deterministic verification. */
function cardReport({ verification, liveCheck }: BuildCardInput): VerificationResult['report'] {
  const checks = [...verification.report.checks];
  if (liveCheck.status !== 'skipped') {
    let status: VerificationCheck['status'];
    if (liveCheck.status === 'corroborated') {
      status = 'pass';
    } else if (liveCheck.status === 'contradicted') {
      status = 'fail';
    } else {
      status = 'warn';
    }
    checks.push({
      id: 'live_check',
      status,
      message: `Live web cross-check: ${liveCheck.status}.`,
    });
  }
  return { ...verification.report, checks, status: overallStatus(checks) };
}

function cardActions(actions: VerificationResult['actions']): ActionCard['actions'] {
  const escalationAdded = actions[0]?.flags.includes('escalation_added') === true;
  const limit = OUTPUT_LIMITS.actions + Number(escalationAdded);
  return actions.slice(0, limit).map((action) => ({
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
