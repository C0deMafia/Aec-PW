import { describe, expect, it } from 'vitest';
import { applyCriticalEscalation, escalationText, mentionsEmergencyCall } from '../../src/domain/escalation.js';
import type { Service, Severity, VerifiedAction } from '../../src/domain/schema.js';

const action = (instruction: string): VerifiedAction => ({
  instruction,
  actor: 'bystander',
  timeframe: 'immediately',
  rationale: 'Because it matters.',
  flags: [],
});

const escalate = (severity: Severity, actions: VerifiedAction[], services: Service[] = [], language = 'en') =>
  applyCriticalEscalation({
    actions,
    severity,
    services: new Set<Service>(['general_emergency', ...services]),
    country: 'IN',
    language,
  });

describe('escalationText', () => {
  it.each([
    ['en', 'Call 108 (Ambulance) now.'],
    ['hi', 'अभी 108 (Ambulance) पर कॉल करें।'],
    ['mr', 'आत्ताच 108 (Ambulance) वर कॉल करा.'],
    ['bn', 'এখনই 108 (Ambulance) নম্বরে কল করুন।'],
    ['es', 'Llame al 108 (Ambulance) ahora.'],
    ['fr', 'Appelez le 108 (Ambulance) maintenant.'],
  ])('words the call-now step in %s', (language, expected) => {
    const wording = escalationText(language, '108', 'Ambulance');
    expect(wording.instruction).toBe(expected);
    expect(wording.rationale.length).toBeGreaterThan(10);
  });

  it('falls back to English for languages without a translation', () => {
    expect(escalationText('ta', '112', 'Emergency').instruction).toBe('Call 112 (Emergency) now.');
  });
});

describe('mentionsEmergencyCall', () => {
  it.each(['Call an ambulance now', 'Dial 112 immediately', 'तुरंत एम्बुलेंस को बुलाएँ', 'Contact emergency services'])(
    'accepts %j',
    (text) => {
      expect(mentionsEmergencyCall(action(text), 'IN')).toBe(true);
    },
  );

  it.each(['Do not call anyone yet', 'Phone the family', 'Move 100 metres away', 'Keep him warm'])(
    'rejects %j',
    (text) => {
      expect(mentionsEmergencyCall(action(text), 'IN')).toBe(false);
    },
  );
});

describe('applyCriticalEscalation', () => {
  it('prepends a call-now step for urgent cases whose first step does not call for help', () => {
    const result = escalate('critical', [action('Keep him still')], ['ambulance']);
    expect(result.actions).toHaveLength(2);
    expect(result.actions[0]).toMatchObject({
      instruction: 'Call 108 (Ambulance) now.',
      actor: 'caller',
      timeframe: 'immediately',
      flags: ['escalation_added'],
    });
    expect(result.check).toMatchObject({ id: 'critical_escalation', status: 'pass' });
    expect(result.check.message).toContain('108');
  });

  it('uses the general emergency number when no ambulance is needed', () => {
    const result = escalate('high', [action('Leave the building')]);
    expect(result.actions[0]?.instruction).toBe('Call 112 (Emergency (all services)) now.');
  });

  it('adds the step when there are no actions at all', () => {
    expect(escalate('critical', []).actions).toHaveLength(1);
  });

  it('keeps the plan when the first step already calls for help', () => {
    const actions = [action('Call an ambulance now'), action('Keep him warm')];
    const result = escalate('critical', actions);
    expect(result.actions).toEqual(actions);
    expect(result.actions).not.toBe(actions);
    expect(result.check.message).toBe('First action already contacts emergency services.');
  });

  it.each<Severity>(['moderate', 'low'])('does nothing for %s severity', (severity) => {
    const result = escalate(severity, [action('Rest')]);
    expect(result.actions).toHaveLength(1);
    expect(result.check.message).toBe('Not an urgent situation.');
  });

  it('writes the added step in the card language', () => {
    expect(escalate('critical', [action('Keep him still')], ['ambulance'], 'hi').actions[0]?.instruction).toBe(
      'अभी 108 (Ambulance) पर कॉल करें।',
    );
  });
});
