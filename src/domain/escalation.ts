import { allowedNumbers, numberFor, SERVICE_LABELS, type CountryCode } from './contacts.js';
import type { ModelAction, Service, Severity, VerificationCheck, VerifiedAction } from './schema.js';

/**
 * Critical escalation rule: for urgent situations the first action must tell
 * someone to contact emergency services. If the model forgot, the engine adds
 * it, in the card's language, using a number from the verified directory.
 */

const CALL_VERB_RE = /\b(call|dial|phone|ring|contact|alert)\b/i;
const EMERGENCY_SERVICE_RE =
  /\b(emergency|ambulance|police|fire\s*(brigade|service|department)|rescue|responders?|helpline|paramedics?)\b/i;
/** Calling verbs in common Indian output languages (Hindi/Marathi, Bengali, Hinglish). */
const LOCAL_CALL_RE = /(कॉल|फ़ोन|फोन|बुलाएँ|बुलाएं|बुलाओ|बुलाइए|बोलवा|কল|ফোন|ডাকুন|call\s+karo|phone\s+karo|bulao)/iu;
/** Emergency service words in Hindi/Marathi and Bengali. */
const LOCAL_SERVICE_RE = /(एम्बुलेंस|एंबुलेंस|पुलिस|आपातकालीन|दमकल|अग्निशमन|रुग्णवाहिका|অ্যাম্বুলেন্স|পুলিশ|জরুরি|দমকল|ambulance\s+ko)/iu;
const NEGATED_RE = /\b(do\s+not|don't|never|avoid)\s+(touch\s+or\s+)?(call|dial|phone|ring|contact|alert)\b/i;

const URGENT_SEVERITIES: ReadonlySet<Severity> = new Set(['critical', 'high']);

/**
 * True when an action actually tells someone to call emergency services: a
 * calling verb paired with a verified number or a service word.
 * "Do not contact the live wire", "phone the family" and "move 100 metres away" do not count.
 */
export function mentionsEmergencyCall(action: ModelAction, country: CountryCode): boolean {
  const text = action.instruction;
  const callVerb = CALL_VERB_RE.test(text) || LOCAL_CALL_RE.test(text);
  if (!callVerb || NEGATED_RE.test(text)) {
    return false;
  }
  const numberHit = Array.from(allowedNumbers(country)).some((n) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(text));
  return numberHit || EMERGENCY_SERVICE_RE.test(text) || LOCAL_SERVICE_RE.test(text);
}

type EscalationWording = (number: string, label: string) => { instruction: string; rationale: string };

const ENGLISH_ESCALATION: EscalationWording = (n, l) => ({
  instruction: `Call ${n} (${l}) now.`,
  rationale: 'This situation is urgent; trained responders must be alerted first.',
});

/** Localized wording of the added "call now" action. */
const ESCALATION_TEXT: Readonly<Record<string, EscalationWording>> = {
  en: ENGLISH_ESCALATION,
  hi: (n, l) => ({
    instruction: `अभी ${n} (${l}) पर कॉल करें।`,
    rationale: 'स्थिति गंभीर है; सबसे पहले प्रशिक्षित मदद को सूचित करें।',
  }),
  mr: (n, l) => ({
    instruction: `आत्ताच ${n} (${l}) वर कॉल करा.`,
    rationale: 'परिस्थिती गंभीर आहे; आधी प्रशिक्षित मदतीला कळवा.',
  }),
  bn: (n, l) => ({
    instruction: `এখনই ${n} (${l}) নম্বরে কল করুন।`,
    rationale: 'পরিস্থিতি গুরুতর; সবার আগে প্রশিক্ষিত সাহায্যকারীদের জানান।',
  }),
  es: (n, l) => ({
    instruction: `Llame al ${n} (${l}) ahora.`,
    rationale: 'La situación es urgente; avise primero a los servicios de emergencia.',
  }),
  fr: (n, l) => ({
    instruction: `Appelez le ${n} (${l}) maintenant.`,
    rationale: 'La situation est urgente ; prévenez d’abord les secours.',
  }),
};

/** Escalation wording for a language, falling back to English. */
export function escalationText(
  language: string,
  number: string,
  label: string,
): { instruction: string; rationale: string } {
  return (ESCALATION_TEXT[language] ?? ENGLISH_ESCALATION)(number, label);
}

/** Inputs to applyCriticalEscalation. */
export interface EscalationInput {
  actions: readonly VerifiedAction[];
  severity: Severity;
  services: ReadonlySet<Service>;
  country: CountryCode;
  language: string;
}

/** Returns the actions (with a "call now" step prepended when needed) and the check to report. */
export function applyCriticalEscalation(input: EscalationInput): {
  actions: VerifiedAction[];
  check: VerificationCheck;
} {
  const { actions, severity, services, country, language } = input;
  const urgent = URGENT_SEVERITIES.has(severity);
  const first = actions[0];
  if (!urgent || (first !== undefined && mentionsEmergencyCall(first, country))) {
    return {
      actions: [...actions],
      check: {
        id: 'critical_escalation',
        status: 'pass',
        message: urgent ? 'First action already contacts emergency services.' : 'Not an urgent situation.',
      },
    };
  }

  const service: Service = services.has('ambulance') ? 'ambulance' : 'general_emergency';
  const number = numberFor(country, service);
  const wording = escalationText(language, number, SERVICE_LABELS[service]);
  const callNow: VerifiedAction = {
    instruction: wording.instruction,
    actor: 'caller',
    timeframe: 'immediately',
    rationale: wording.rationale,
    flags: ['escalation_added'],
  };
  return {
    actions: [callNow, ...actions],
    check: {
      id: 'critical_escalation',
      status: 'pass',
      message: `Added "call ${number}" as the first action because severity is ${severity}.`,
    },
  };
}
