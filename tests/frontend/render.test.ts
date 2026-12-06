// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { must } from '../helpers/must.js';
import { listCountries } from '../../src/domain/contacts.js';
import { renderActionCard, renderEmergencyFallback } from '../../public/js/render/card.js';
import { directoryFor, generalContact } from '../../public/js/render/directory.js';
import {
  checkBadge,
  factBadge,
  flagLabel,
  formatActor,
  formatDomain,
  formatTimeframe,
  severityClass,
  severityLabel,
} from '../../public/js/render/labels.js';
import { buildPlainText } from '../../public/js/render/plainText.js';
import { renderSummaryCard } from '../../public/js/render/summary.js';
import { safeHttpUrl, safeTel } from '../../public/js/safe.js';
import { makeCard } from './fixtures.js';

const XSS = '<img src=x onerror=alert(1)>';

it('marks the English disclaimer inside a Hindi card with its own language', () => {
  const card = makeCard();
  const root = renderActionCard({ ...card, meta: { ...card.meta, outputLanguage: 'hi' } });
  expect(root.lang).toBe('hi');
  expect(root.querySelector('.disclaimer')?.getAttribute('lang')).toBe('en');
});

function sectionByTitle(root: HTMLElement, title: string): HTMLElement {
  const heading = Array.from(root.querySelectorAll('h4')).find((h) => h.textContent.startsWith(title));
  if (!heading) {
    throw new Error(`Section "${title}" not rendered`);
  }
  return must(heading.parentElement, `parent of "${title}" heading`);
}

describe('label helpers', () => {
  it('maps enum values to readable labels with safe fallbacks', () => {
    expect(severityLabel('critical')).toBe('Critical');
    expect(severityLabel('low')).toBe('Low');
    expect(severityLabel('constructor')).toBe('Unknown');
    expect(severityClass('high')).toBe('sev-high');
    expect(severityClass('toString')).toBe('sev-unknown');
    expect(formatTimeframe('within_1_hour')).toBe('Within 1 hour');
    expect(formatTimeframe('bogus')).toBe('When possible');
    expect(formatActor('bystander')).toBe('Bystander');
    expect(formatActor('__proto__')).toBe('Anyone');
    expect(formatDomain('road_accident')).toBe('Road accident');
    expect(formatDomain('nope')).toBe('General situation');
    expect(flagLabel('bogus')).toBe('Adjusted by safety check');
    expect(factBadge('bogus')).toEqual(factBadge('unverified'));
    expect(checkBadge('bogus')).toEqual(checkBadge('warn'));
  });

  it('only accepts absolute http(s) URLs', () => {
    expect(safeHttpUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeHttpUrl('http://example.com')).toBe('http://example.com/');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('/relative')).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });

  it('only accepts plain tel: numbers', () => {
    expect(safeTel('tel:112')).toBe('tel:112');
    expect(safeTel('tel:+441234')).toBe('tel:+441234');
    expect(safeTel('javascript:alert(1)')).toBeNull();
    expect(safeTel('tel:1')).toBeNull();
    expect(safeTel(undefined)).toBeNull();
  });
});

describe('renderActionCard', () => {
  it('renders every section of the Action Card', () => {
    const root = renderActionCard(makeCard());
    expect(root.tagName).toBe('ARTICLE');
    expect(root.querySelector('#card-title')?.textContent).toBe('Road accident');
    expect(root.querySelector('#card-title')?.getAttribute('tabindex')).toBe('-1');
    expect(root.querySelector('.summary')?.textContent).toContain('unconscious');
    for (const title of [
      'Emergency contacts',
      'What to do now',
      'Red flags',
      'Facts extracted',
      'Missing information',
      'Live web check',
      'Nearby services',
    ]) {
      expect(sectionByTitle(root, title)).toBeTruthy();
    }
    expect(root.querySelectorAll('ol.action-list > li')).toHaveLength(3);
    expect(root.querySelectorAll('.fact')).toHaveLength(3);
    expect(root.querySelectorAll('details')).toHaveLength(2);
    expect(root.querySelector('.disclaimer')?.textContent).toContain('not a substitute');
    expect(root.querySelector('.card-meta')?.textContent).toBe(
      'Model gemini-flash-latest · Fresh result · 2140 ms · Ref req-123',
    );
  });

  it('can render the title as the page h1 with h2 sections', () => {
    const root = renderActionCard(makeCard(), document, { level: 1 });
    expect(root.querySelector('#card-title')?.tagName).toBe('H1');
    expect(root.querySelectorAll('h2.section-title').length).toBeGreaterThan(3);
    expect(root.querySelector('h4')).toBeNull();
  });

  it('conveys severity and verification with text, not colour alone', () => {
    const root = renderActionCard(makeCard());
    const severity = root.querySelector('.badge-severity');
    expect(severity?.textContent).toBe('Severity: Critical');
    expect(severity?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(root.textContent).toContain('Needs human review');
    expect(root.textContent).toContain('Evidence grounding 67%');
    expect(root.querySelector('.review-banner')).not.toBeNull();

    const verified = renderActionCard(
      makeCard({ severity: 'low', verification: { status: 'verified', groundingScore: 1, checks: [] } }),
    );
    expect(verified.textContent).toContain('Verified');
    expect(verified.textContent).toContain('Severity: Low');
    expect(verified.querySelector('.review-banner')).toBeNull();
  });

  it('renders emergency contacts as tel: links with clear labels', () => {
    const links = Array.from(renderActionCard(makeCard()).querySelectorAll<HTMLAnchorElement>('a.call-btn'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108']);
    expect(links[0]?.textContent).toBe('Call 112 — Emergency (all services)');
  });

  it('drops contacts whose tel value is not a plain phone number', () => {
    const card = makeCard({
      contacts: [{ service: 'police', label: 'Police', number: '100', tel: 'javascript:alert(1)' }],
    });
    const root = renderActionCard(card);
    expect(root.querySelector('a.call-btn')).toBeNull();
    expect(root.textContent).not.toContain('Emergency contacts');
  });

  it('shows actor, timeframe and safety flags for each action', () => {
    const root = renderActionCard(makeCard());
    const [first, , third] = Array.from(root.querySelectorAll('.action'));
    expect(first?.textContent).toContain('Who: You');
    expect(first?.textContent).toContain('When: Immediately');
    expect(first?.textContent).toContain('Added by safety check');
    expect(first?.querySelector('.chip-urgent')).not.toBeNull();
    expect(third?.textContent).toContain('Dosage removed');
    expect(third?.textContent).toContain('Unverified number removed');
    expect(third?.querySelector('.action-why')).toBeNull();
  });

  it('labels fact verification status and quotes evidence', () => {
    const facts = Array.from(renderActionCard(makeCard()).querySelectorAll('.fact'));
    expect(facts[0]?.textContent).toContain('Matched in your input');
    expect(facts[0]?.querySelector('q')?.textContent).toBe('sir se bahut khoon beh raha hai');
    expect(facts[1]?.classList.contains('fact-review')).toBe(true);
    expect(facts[1]?.textContent).toContain('Not found in input — please confirm');
    expect(facts[1]?.textContent).toContain('Needs review');
  });

  it('labels audio and image facts with their confidence', () => {
    const facts = Array.from(renderActionCard(makeCard()).querySelectorAll('.fact'));
    expect(facts[2]?.textContent).toContain('Read from audio/image');
    expect(facts[2]?.textContent).toContain('Confidence 80%');
  });

  it('renders malicious model text as inert text', () => {
    const card = makeCard({
      summary: XSS,
      sourceText: XSS,
      redFlags: [XSS],
      facts: [{ label: XSS, value: XSS, evidence: XSS, confidence: 0.9, status: 'grounded', needsReview: false }],
      actions: [{ instruction: XSS, rationale: XSS, actor: 'caller', timeframe: 'immediately', flags: [] }],
      liveCheck: { status: 'inconclusive', note: XSS, sources: [{ title: XSS, url: 'https://ok.example.com' }] },
    });
    const root = renderActionCard(card);
    document.body.replaceChildren(root);
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelectorAll('[onerror]')).toHaveLength(0);
    expect(root.querySelector('.summary')?.textContent).toBe(XSS);
    expect(root.querySelector('.action-text')?.textContent).toBe(XSS);
    expect(root.querySelector('.fact-label')?.textContent).toBe(XSS);
    expect(root.querySelector('.ext-link')?.textContent).toContain(XSS);
  });

  it('never links non-http(s) live check sources or maps links', () => {
    const card = makeCard({
      liveCheck: {
        status: 'contradicted',
        note: 'Official sources say otherwise.',
        sources: [
          { title: 'Evil', url: 'javascript:alert(document.cookie)' },
          { title: 'Data', url: 'data:text/html,<script>alert(1)</script>' },
          { title: 'Official', url: 'https://gov.example.org/advisory' },
        ],
      },
      mapsLinks: [{ label: 'Bad', url: 'javascript:alert(1)' }],
    });
    const root = renderActionCard(card);
    const live = sectionByTitle(root, 'Live web check');
    const anchors = Array.from(live.querySelectorAll('a'));
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.getAttribute('href')).toBe('https://gov.example.org/advisory');
    expect(anchors[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchors[0]?.getAttribute('target')).toBe('_blank');
    expect(live.textContent).toContain('Contradicted by live web sources');
    expect(root.querySelectorAll('a[href^="javascript"], a[href^="data"]')).toHaveLength(0);
    expect(root.textContent).not.toContain('Nearby services');
  });

  it('omits the live check section when it was skipped', () => {
    const root = renderActionCard(makeCard({ liveCheck: { status: 'skipped', note: '', sources: [] } }));
    expect(root.textContent).not.toContain('Live web check');
  });

  it('sets lang to the output language and falls back for invalid tags', () => {
    const base = makeCard();
    const hindi = renderActionCard(makeCard({ meta: { ...base.meta, outputLanguage: 'hi' } }));
    expect(hindi.lang).toBe('hi');
    expect(hindi.dir).toBe('ltr');
    for (const rtl of ['ar', 'ur']) {
      expect(renderActionCard(makeCard({ meta: { ...base.meta, outputLanguage: rtl } })).dir).toBe('rtl');
    }
    expect(renderActionCard(makeCard({ meta: { ...base.meta, outputLanguage: '"><x' } })).lang).toBe('en');
  });

  it('tolerates missing optional arrays', () => {
    const partial = { ...makeCard(), facts: undefined, redFlags: null } as unknown as ReturnType<typeof makeCard>;
    const root = renderActionCard(partial);
    expect(root.querySelector('.fact')).toBeNull();
    expect(root.textContent).not.toContain('Red flags');
  });
});

describe('renderActionCard with sparse or unusual input', () => {
  type Card = ReturnType<typeof makeCard>;

  it('omits the source, steps and live source list when they are empty, and the provenance without meta', () => {
    const root = renderActionCard({
      ...makeCard({ sourceText: '', actions: [], liveCheck: { status: 'inconclusive', note: 'n', sources: [] } }),
      meta: undefined,
    } as unknown as Card);
    expect(root.textContent).not.toContain('What Gemini read');
    expect(root.textContent).not.toContain('What to do now');
    const live = sectionByTitle(root, 'Live web check');
    expect(live.textContent).toContain('Inconclusive');
    expect(live.querySelector('a')).toBeNull();
    expect(root.querySelector('.card-meta')?.textContent).toBe('Fresh result');
    expect(root.lang).toBe('en');
  });

  it('names unlabelled links after their host or Google Maps', () => {
    const root = renderActionCard(
      makeCard({
        mapsLinks: [{ label: '', url: 'https://maps.example.com/search' }],
        liveCheck: { status: 'corroborated', note: 'n', sources: [{ title: '', url: 'https://news.example.com/a' }] },
      }),
    );
    expect(sectionByTitle(root, 'Nearby services').querySelector('a')?.textContent).toContain('Open in Google Maps');
    expect(sectionByTitle(root, 'Live web check').querySelector('a')?.textContent).toContain('news.example.com');
  });

  it('labels the source without a detected language and marks cached results', () => {
    const base = makeCard();
    const root = renderActionCard(makeCard({ detectedLanguage: '', meta: { ...base.meta, cached: true } }));
    const summaries = Array.from(root.querySelectorAll('details summary'), (summary) => summary.textContent);
    expect(summaries).toContain('What Gemini read from your input');
    expect(root.querySelector('.card-meta')?.textContent).toContain('Cached result');
  });

  it('clamps the title level to h1..h6', () => {
    const titleTag = (level: number) =>
      renderActionCard(makeCard(), document, { level }).querySelector('#card-title')?.tagName;
    expect(titleTag(0)).toBe('H1');
    expect(titleTag(9)).toBe('H6');
    expect(titleTag(Number.NaN)).toBe('H6');
  });
});

describe('buildPlainText', () => {
  it('produces a read-aloud script with severity, steps and spelled-out numbers', () => {
    const text = buildPlainText(makeCard());
    expect(text).toContain('Road accident. Severity: Critical.');
    expect(text).toContain('Emergency (all services): 1 1 2');
    expect(text).toContain('Step 1. Call 112');
    expect(text).toContain('Step 2. Press a clean cloth');
    expect(text).toContain('Red flags. Breathing stops');
    expect(text).toContain('Missing information.');
    expect(text).toContain('not a substitute');
    expect(text).not.toContain('<');
  });

  it('skips empty sections of a sparse card', () => {
    const sparse = { ...makeCard(), contacts: [], actions: [], redFlags: [], missingInformation: [], disclaimer: '' };
    expect(buildPlainText(sparse)).toBe(`Road accident. Severity: Critical.\n${makeCard().summary}`);
  });
});

describe('emergency fallback', () => {
  it('renders the country emergency number when the AI is unavailable', () => {
    const el = renderEmergencyFallback({ name: 'United States', emergency: '911' }, 'AI unavailable.');
    expect(el.querySelector('#fallback-card-title')?.textContent).toBe('Emergency number for United States');
    expect(el.querySelector('#fallback-card-title')?.tagName).toBe('H3');
    expect(
      renderEmergencyFallback({ name: 'X', emergency: '1' }, 'm', document, { level: 2 }).querySelector('h2'),
    ).not.toBeNull();
    expect(el.querySelector('a')?.getAttribute('href')).toBe('tel:911');
    expect(el.querySelector('a')?.textContent).toContain('Call 911');
  });
});

describe('verified directory (from GET /api/config)', () => {
  it('uses the server directory as is, general emergency number first', () => {
    for (const country of listCountries()) {
      const contacts = directoryFor(country);
      expect(contacts).toEqual(country.contacts);
      expect(contacts[0]).toEqual(generalContact(country));
    }
    const india = listCountries().find((c) => c.code === 'IN');
    expect(india && directoryFor(india).map((c) => c.number)).toEqual([
      '112',
      '108',
      '100',
      '101',
      '1078',
      '1098',
      '181',
    ]);
  });

  it('falls back to the general number when the directory is missing or unsafe', () => {
    const only999 = [
      { service: 'general_emergency', label: 'Emergency (all services)', number: '999', tel: 'tel:999' },
    ];
    expect(directoryFor({ emergency: '999' })).toEqual(only999);
    expect(directoryFor({ emergency: '999', contacts: [] })).toEqual(only999);
    const unsafe = [{ service: 'police' as const, label: 'Police', number: '1', tel: 'javascript:alert(1)' }];
    expect(directoryFor({ emergency: '999', contacts: unsafe })).toEqual(only999);
  });
});

describe('renderSummaryCard', () => {
  it('summarises severity, stats, contacts and tools', () => {
    const el = renderSummaryCard(makeCard());
    expect(el.className).toBe('profile-card sev-critical');
    expect(el.querySelector('#summary-title')?.textContent).toBe('Road accident');
    expect(el.querySelector('.sev-pill')?.textContent).toBe('Critical severity');
    expect(el.querySelector('.pc-sub')?.textContent).toBe('Severity: Critical · Needs human review');
    expect(Array.from(el.querySelectorAll('.pc-stat')).map((s) => s.textContent)).toEqual([
      'Facts3',
      'Actions3',
      'Grounding67%',
    ]);
    expect(Array.from(el.querySelectorAll('a.pc-row')).map((a) => a.getAttribute('href'))).toEqual([
      'tel:112',
      'tel:108',
    ]);
    expect(Array.from(el.querySelectorAll('.pc-tags li')).map((l) => l.textContent)).toEqual([
      'Emergency (all services)',
      'Ambulance',
    ]);
    for (const id of ['copy-btn', 'download-btn', 'speak-btn', 'print-btn']) {
      expect(el.querySelector(`#${id}`)?.tagName).toBe('BUTTON');
    }
    expect(el.querySelector('#speak-btn')?.getAttribute('aria-pressed')).toBe('false');
    expect(el.textContent).toContain('Detected language: Hindi + English');
    expect(el.textContent).toContain('Corroborated by live web sources');
    expect(el.querySelector('.pc-about')?.getAttribute('lang')).toBe('en');
  });

  it('handles verified, unknown and sparse cards safely', () => {
    const verified = renderSummaryCard(
      makeCard({
        severity: 'low',
        domain: 'fire',
        verification: { status: 'verified', groundingScore: 1, checks: [] },
      }),
    );
    expect(verified.className).toBe('profile-card sev-low');
    expect(verified.textContent).toContain('Verified');
    const sparse = renderSummaryCard({
      ...makeCard(),
      severity: 'bogus',
      domain: 'nope',
      detectedLanguage: '',
      contacts: [{ service: 'police', label: XSS, number: '1', tel: 'javascript:alert(1)' }],
      liveCheck: { status: 'skipped', note: '', sources: [] },
      meta: undefined,
    } as unknown as ReturnType<typeof makeCard>);
    expect(sparse.className).toBe('profile-card sev-unknown');
    expect(sparse.querySelector('#summary-title')?.textContent).toBe('General situation');
    expect(sparse.querySelector('a[href^="javascript"]')).toBeNull();
    expect(sparse.querySelector('img')).toBeNull();
    expect(sparse.textContent).not.toContain('Live web check');
    expect(sparse.textContent).not.toContain('Detected language');
  });
});
