// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { makeCard } from './fixtures.js';
import { FakeMediaRecorder, installFakeMic } from './fakes.js';
import {
  CONFIG,
  json,
  apiError,
  byId,
  boot,
  typeText,
  submitText,
  createCard,
  click,
  useWorkspaceHooks,
} from './appHelpers.js';

describe('app.js', () => {
  useWorkspaceHooks();

  describe('config and samples', () => {
    it('populates every language and country select from /api/config', async () => {
      await boot(() => json(200, makeCard()));
      expect(byId<HTMLSelectElement>('language-select').options[1]?.textContent).toBe('हिन्दी (Hindi)');
      expect(byId<HTMLSelectElement>('qs-language').options).toHaveLength(2);
      expect(Array.from(byId<HTMLSelectElement>('country-select').options).map((o) => o.textContent)).toEqual([
        'IN · 112',
        'US · 911',
      ]);
      expect(byId<HTMLSelectElement>('qs-country').options[1]?.textContent).toBe('United States · 911');
      expect(byId<HTMLSelectElement>('emergency-country').options).toHaveLength(2);
      expect(byId('char-count').textContent).toBe('0 / 10,000 characters');
    });

    it('falls back to defaults when /api/config fails', async () => {
      await boot(() => json(200, makeCard()), new Response('nope', { status: 500 }));
      expect(byId('status').textContent).toContain('Using defaults');
      expect(byId<HTMLSelectElement>('country-select').value).toBe('IN');
    });

    it('announces when the AI is not configured', async () => {
      await boot(() => json(200, makeCard()), { ...CONFIG, aiAvailable: false });
      expect(byId('status').textContent).toContain('not configured');
    });

    it('shows three suggestion cards that load a sample into the composer', async () => {
      await boot(() => json(200, makeCard()));
      const buttons = byId('sample-list').querySelectorAll('button');
      expect(buttons).toHaveLength(3);
      buttons[1]?.click();
      await vi.waitFor(() => {
        expect(byId('status').textContent).toContain('Sample loaded: Chest pain');
      });
      expect(byId<HTMLTextAreaElement>('intake-text').value).toContain('chest pain');
      expect(document.activeElement?.id).toBe('intake-text');
      expect(byId('char-count').textContent).toMatch(/^\d{3} \/ 10,000 characters$/);
    });

    it('uses a sample from the samples page: navigates to /app and turns on the live check', async () => {
      await boot(() => json(200, makeCard()), CONFIG, '/app/samples');
      expect(byId('sample-grid').querySelectorAll(':scope > li')).toHaveLength(6);
      const flood = Array.from(byId('sample-grid').querySelectorAll('button')).find((b) =>
        b.textContent.includes('Flood warning'),
      );
      flood?.click();
      expect(location.pathname).toBe('/app');
      await vi.waitFor(() => {
        expect(byId('status').textContent).toContain('Live web check turned on');
      });
      expect(byId('live-btn').getAttribute('aria-pressed')).toBe('true');
      expect(byId<HTMLTextAreaElement>('intake-text').value).toContain('Dam gates');
    });

    it('ignores a sample button with an unknown id', async () => {
      await boot(() => json(200, makeCard()));
      history.replaceState(null, '', '/app/samples');
      const stray = document.createElement('button');
      stray.dataset.sample = 'nope';
      document.body.append(stray);
      stray.click();
      expect(location.pathname).toBe('/app/samples');
      expect(byId<HTMLTextAreaElement>('intake-text').value).toBe('');
    });

    it('attaches a generated prescription image for the photo sample', async () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        new Proxy({}, { get: (_t, k) => (k === 'canvas' ? undefined : vi.fn()) }) as CanvasRenderingContext2D,
      );
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
        cb(new Blob(['png'], { type: 'image/png' }));
      });
      let sent: Record<string, unknown> = {};
      await boot((body) => {
        sent = body;
        return json(200, makeCard());
      });
      click('[data-sample="prescription-photo"]');
      await vi.waitFor(() => {
        expect(byId('file-list').textContent).toContain('prescription-sample.png');
      });
      byId('status').textContent = '';
      click('[data-sample="prescription-photo"]');
      await vi.waitFor(() => {
        expect(byId('status').textContent).toContain('Sample loaded');
      });
      expect(byId('file-list').querySelectorAll('li')).toHaveLength(1);
      await createCard('Can you read this prescription?');
      expect(sent.files).toEqual([{ name: 'prescription-sample.png', mimeType: 'image/png', data: 'cG5n' }]);
    });
  });

  describe('submit', () => {
    it('asks for input instead of sending an empty request', async () => {
      const analyze = await boot(() => json(200, makeCard()));
      byId<HTMLFormElement>('intake-form').requestSubmit();
      expect(byId('intake-error').textContent).toContain('Describe the situation');
      expect(byId('intake-text').getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement?.id).toBe('intake-text');
      expect(analyze).not.toHaveBeenCalled();
      typeText('   ');
      expect(byId('intake-error').hidden).toBe(false);
      typeText('help');
      expect(byId('intake-error').hidden).toBe(true);
      expect(byId('intake-text').getAttribute('aria-invalid')).toBe('false');
    });

    it('sends the Intake, stores the card and opens its page with focus on the heading', async () => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            ok({ coords: { latitude: 28.612345, longitude: 77.209876 } } as GeolocationPosition);
          },
        },
      });
      const analyze = await boot(() => json(200, makeCard()));
      const country = byId<HTMLSelectElement>('country-select');
      country.value = 'US';
      country.dispatchEvent(new Event('change'));
      byId('location-btn').click();
      expect(byId('location-btn').getAttribute('aria-pressed')).toBe('true');
      await createCard('  my father has chest pain  ');
      expect(analyze.mock.calls[0]?.[0]).toEqual({
        text: 'my father has chest pain',
        files: [],
        language: 'en',
        country: 'US',
        liveCheck: false,
        location: { lat: 28.612, lng: 77.21 },
      });
      expect(location.pathname).toBe('/app/cards/req-123');
      expect(document.title).toBe('Road accident · LifeBridge');
      expect(document.activeElement?.id).toBe('card-title');
      expect(byId('card-title').tagName).toBe('H1');
      expect(byId('summary-title').textContent).toBe('Road accident');
      expect(Array.from(byId('breadcrumb').querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
        '/app',
        '/app/cards',
        '/app/cards/req-123',
      ]);
      expect(byId('breadcrumb').hidden).toBe(false);
      expect(byId('recent-list').querySelector('a')?.getAttribute('href')).toBe('/app/cards/req-123');
      expect(byId('status').textContent).toContain('Action Card ready. Severity Critical.');
      expect(byId<HTMLTextAreaElement>('intake-text').value).toBe('');
      expect(JSON.parse(sessionStorage.getItem('lifebridge.cards.v1') ?? '[]')).toHaveLength(1);
    });

    it('announces a card that has no summary', async () => {
      await boot(() => json(200, { ...makeCard(), summary: undefined }));
      await createCard();
      expect(byId('status').textContent).toBe('Action Card ready. Severity Critical. ');
    });

    it('continues without location when it is unavailable', async () => {
      const analyze = await boot(() => json(200, makeCard()));
      byId('location-btn').click();
      await createCard('flood');
      expect(analyze.mock.calls[0]?.[0]).not.toHaveProperty('location');
    });

    it('continues without location when the user denies it', async () => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => {
            fail(null as never);
          },
        },
      });
      const analyze = await boot(() => json(200, makeCard()));
      byId('location-btn').click();
      await createCard('flood');
      expect(analyze.mock.calls[0]?.[0]).not.toHaveProperty('location');
      expect(byId('status').textContent).toContain('Action Card ready');
    });

    it('shows progress, ignores a second submit while busy and keeps focus on the send button', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let release: (r: Response) => void = () => undefined;
      const analyze = await boot(
        () =>
          new Promise<Response>((r) => {
            release = r;
          }),
      );
      typeText('help');
      const submit = byId<HTMLButtonElement>('submit-btn');
      submit.focus();
      byId<HTMLFormElement>('intake-form').requestSubmit();
      byId<HTMLFormElement>('intake-form').requestSubmit();
      await vi.waitFor(() => {
        expect(analyze).toHaveBeenCalledTimes(1);
      });
      expect(submit.getAttribute('aria-disabled')).toBe('true');
      expect(byId('submit-label').textContent).toBe('Creating Action Card…');
      expect(document.activeElement).toBe(submit);
      expect(byId('card-region').getAttribute('aria-busy')).toBe('true');
      expect(byId('suggestions').hidden).toBe(true);
      expect(byId('card-region').querySelector('[aria-current="step"]')?.textContent).toContain(
        'Structuring with Gemini',
      );
      vi.advanceTimersByTime(4000);
      expect(byId('card-region').querySelector('[aria-current="step"]')?.textContent).toContain('Verifying');
      expect(byId('status').textContent).toContain('usually takes 5–20 seconds');
      vi.useRealTimers();
      release(json(200, makeCard()));
      await vi.waitFor(() => {
        expect(submit.getAttribute('aria-disabled')).toBe('false');
      });
      expect(analyze).toHaveBeenCalledTimes(1);
    });

    it('stays on the current page when the user navigated away while waiting', async () => {
      let release: (r: Response) => void = () => undefined;
      const analyze = await boot(
        () =>
          new Promise<Response>((r) => {
            release = r;
          }),
      );
      typeText('help');
      byId<HTMLFormElement>('intake-form').requestSubmit();
      await vi.waitFor(() => {
        expect(analyze).toHaveBeenCalledTimes(1);
      });
      click('[data-nav="emergency"]');
      release(json(200, makeCard()));
      await vi.waitFor(() => {
        expect(byId('recent-list').children).toHaveLength(1);
      });
      expect(location.pathname).toBe('/app/emergency');
    });

    it.each([
      ['AI_TIMEOUT', 504],
      ['AI_BAD_OUTPUT', 502],
      ['AI_UPSTREAM_ERROR', 502],
      ['INTERNAL', 500],
    ])('offers retry and the emergency number for %s', async (code, status) => {
      await boot(() => apiError(status, code));
      await submitText('help');
      await vi.waitFor(() => {
        expect(byId('retry-btn').hidden).toBe(false);
      });
      expect(byId('error-text').textContent).toContain('Reference: req-9.');
      expect(byId('card-region').querySelector('a.call-btn')?.getAttribute('href')).toBe('tel:112');
      expect(byId('card-region').querySelector('h2')?.textContent).toBe('Emergency number for India');
      expect(location.pathname).toBe('/app');
    });

    it('shows the emergency number without retry when the AI is unavailable', async () => {
      await boot(() => apiError(503, 'AI_UNAVAILABLE'));
      byId<HTMLSelectElement>('country-select').value = 'US';
      await submitText('fire in the kitchen');
      expect(byId('error-text').textContent).toContain('not configured');
      expect(byId('retry-btn').hidden).toBe(true);
      expect(byId('card-region').querySelector('a.call-btn')?.getAttribute('href')).toBe('tel:911');
    });

    it('shows validation details without retry or fallback', async () => {
      await boot(() => apiError(400, 'VALIDATION_ERROR', { details: ['text: too long', 'files.0: bad type'] }));
      await submitText('x');
      expect(byId('error-text').textContent).toContain('(text: too long; files.0: bad type)');
      expect(byId('retry-btn').hidden).toBe(true);
      expect(byId('card-region').children).toHaveLength(0);
      expect(byId('suggestions').hidden).toBe(false);
    });

    it('shows retry for rate limits only after the Retry-After wait', async () => {
      await boot(() => apiError(429, 'RATE_LIMITED', {}, { 'Retry-After': '0' }));
      await submitText('help');
      expect(byId('error-text').textContent).toContain('wait a moment');
      await vi.waitFor(() => {
        expect(byId('retry-btn').hidden).toBe(false);
      });
    });

    it('maps a 413 without an error envelope to PAYLOAD_TOO_LARGE', async () => {
      await boot(() => new Response('<html>too big</html>', { status: 413 }));
      await submitText('x');
      expect(byId('error-text').textContent).toContain('too large');
    });

    it('reports network errors and retries on click', async () => {
      const analyze = await boot(() => {
        throw new TypeError('Failed to fetch');
      });
      await submitText('help');
      expect(byId('error-text').textContent).toContain('Could not reach LifeBridge');
      byId('retry-btn').click();
      await vi.waitFor(() => {
        expect(analyze).toHaveBeenCalledTimes(2);
      });
    });

    it('aborts after the timeout from /api/config', async () => {
      await boot(
        (_body, init) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }),
        { ...CONFIG, requestTimeoutMs: 30 },
      );
      await submitText('help');
      expect(byId('error-text').textContent).toContain('took too long');
      await vi.waitFor(() => {
        expect(byId('retry-btn').hidden).toBe(false);
      });
    });

    it('explains a file that cannot be read while building the request', async () => {
      await boot(() => json(200, makeCard()));
      const input = byId<HTMLInputElement>('file-input');
      Object.defineProperty(input, 'files', {
        value: [new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' })],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await vi.waitFor(() => {
        expect(byId('file-list').children).toHaveLength(1);
      });
      vi.stubGlobal(
        'FileReader',
        class {
          readAsDataURL() {
            throw new Error('boom');
          }
        },
      );
      await submitText('x');
      expect(byId('error-text').textContent).toContain('Could not read an attached file');
    });
  });

  describe('files and voice', () => {
    it('opens the hidden file picker from the + button', async () => {
      await boot(() => json(200, makeCard()));
      const pick = vi.spyOn(byId<HTMLInputElement>('file-input'), 'click').mockImplementation(() => undefined);
      byId('attach-btn').click();
      expect(pick).toHaveBeenCalled();
    });

    it('attaches, lists and removes files', async () => {
      await boot(() => json(200, makeCard()));
      const input = byId<HTMLInputElement>('file-input');
      const files = [
        new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' }),
        new File(['x'], 'a.txt', { type: 'text/plain' }),
        new File(['a'], 'note.webm', { type: 'audio/webm' }),
      ];
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      await vi.waitFor(() => {
        expect(byId('file-list').querySelectorAll('li')).toHaveLength(2);
      });
      expect(byId('error-text').textContent).toContain('a.txt: unsupported type');
      expect(Array.from(byId('file-list').querySelectorAll('.file-icon')).map((i) => i.textContent)).toEqual([
        'PDF',
        'AUD',
      ]);
      click('#file-list button[aria-label="Remove scan.pdf"]');
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove note.webm');
      click('#file-list button[aria-label="Remove note.webm"]');
      expect(byId('file-list').querySelectorAll('li')).toHaveLength(0);
      expect(document.activeElement?.id).toBe('attach-btn');
      expect(byId('status').textContent).toBe('Removed note.webm.');
    });

    it('records a voice note with a stable name, aria-pressed and a double-click guard', async () => {
      let grant: (stream: unknown) => void = () => undefined;
      const track = { stop: vi.fn() };
      const { gum } = installFakeMic(
        () =>
          new Promise((r) => {
            grant = r;
          }),
      );
      await boot(() => json(200, makeCard()));
      const btn = byId<HTMLButtonElement>('record-btn');
      btn.click();
      btn.click();
      expect(gum).toHaveBeenCalledTimes(1);
      grant({ getTracks: () => [track] });
      await vi.waitFor(() => {
        expect(btn.getAttribute('aria-pressed')).toBe('true');
      });
      expect(byId('record-label').textContent).toBe('Record voice note');
      expect(byId('record-timer').hidden).toBe(false);
      btn.click();
      await vi.waitFor(() => {
        expect(byId('file-list').textContent).toContain('voice-note-1.webm');
      });
      expect(btn.getAttribute('aria-pressed')).toBe('false');
      expect(track.stop).toHaveBeenCalled();
    });

    it('explains a recording that fails after it started', async () => {
      installFakeMic();
      await boot(() => json(200, makeCard()));
      const btn = byId<HTMLButtonElement>('record-btn');
      btn.click();
      await vi.waitFor(() => {
        expect(btn.getAttribute('aria-pressed')).toBe('true');
      });
      FakeMediaRecorder.instances[0]?.onerror?.({ error: new Error('device lost') });
      await vi.waitFor(() => {
        expect(byId('error-text').textContent).toContain('The voice note could not be saved');
      });
      expect(btn.getAttribute('aria-pressed')).toBe('false');
      expect(byId('file-list').childElementCount).toBe(0);
    });

    it('stops an active recording and includes it when submitting', async () => {
      installFakeMic();
      const analyze = await boot(() => json(200, makeCard()));
      byId('record-btn').click();
      await vi.waitFor(() => {
        expect(byId('record-btn').getAttribute('aria-pressed')).toBe('true');
      });
      byId<HTMLFormElement>('intake-form').requestSubmit();
      await vi.waitFor(() => {
        expect(analyze).toHaveBeenCalledTimes(1);
      });
      expect(analyze.mock.calls[0]?.[0].files).toEqual([expect.objectContaining({ mimeType: 'audio/webm' })]);
    });

    it('explains microphone denial', async () => {
      installFakeMic(() => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })));
      await boot(() => json(200, makeCard()));
      byId('record-btn').click();
      await vi.waitFor(() => {
        expect(byId('error-text').textContent).toContain('Microphone access was blocked');
      });
      expect(byId('record-btn').getAttribute('aria-pressed')).toBe('false');
    });

    it('disables recording when unsupported', async () => {
      await boot(() => json(200, makeCard()));
      expect(byId<HTMLButtonElement>('record-btn').disabled).toBe(true);
      expect(byId('record-label').textContent).toContain('not supported');
    });
  });
});
