// @vitest-environment jsdom
/**
 * Workspace controllers on their own, against the real app.html markup: the card page, the
 * language/country settings, the page renderer and the attachments list. app.test.ts covers how
 * initWorkspace wires them together; these cover the edge cases that are awkward to reach from there.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { must } from '../helpers/must.js';
import { listCountries } from '../../src/domain/contacts.js';
import { ALLOWED_MIME_TYPES } from '../../src/domain/schema.js';
import { createAttachments } from '../../public/js/app/attachments.js';
import { createCardPage } from '../../public/js/app/cards.js';
import { FALLBACK_COUNTRY } from '../../public/js/app/config.js';
import { getElements } from '../../public/js/app/elements.js';
import { createPages } from '../../public/js/app/pages.js';
import { createSettings } from '../../public/js/app/settings.js';
import { createCardStore } from '../../public/js/app/store.js';
import { makeCard } from './fixtures.js';

const APP_HTML = readFileSync(resolve(process.cwd(), 'public/app.html'), 'utf8');
type Card = ReturnType<typeof makeCard>;

function loadApp() {
  document.body.innerHTML = new DOMParser().parseFromString(APP_HTML, 'text/html').body.innerHTML;
  return getElements(document);
}

const fakeStatus = () => ({ announce: vi.fn(), showError: vi.fn(), setFieldError: vi.fn() });
const byId = (id: string) => must(document.getElementById(id), `#${id}`);

/** A window with only what the card page uses; no speechSynthesis, so Read aloud is unavailable. */
function fakeWindow(clipboard = { writeText: vi.fn(() => Promise.resolve()) }) {
  return {
    navigator: { clipboard },
    print: vi.fn(),
    setTimeout: vi.fn(),
    addEventListener: vi.fn(),
  };
}

describe('createCardPage', () => {
  let listeners: AbortController;
  beforeEach(() => {
    listeners = new AbortController();
  });
  afterEach(() => {
    listeners.abort();
  });

  function setup(cards: Card[] = []) {
    const els = loadApp();
    const store = createCardStore(null);
    const ids = cards.map((card) => store.add(card));
    const status = fakeStatus();
    const win = fakeWindow();
    const page = createCardPage({ els, store, status, doc: document, win: win as unknown as Window });
    page.bind(listeners.signal);
    return { els, ids, status, win, page };
  }

  it('shows "not found" for a missing id, an unknown id and an empty store', () => {
    const { els, page } = setup();
    for (const id of [undefined, 'nope']) {
      const view = page.render(id);
      expect(view.title).toBe('Action Card not found');
      expect(view.heading?.textContent).toBe('Action Card not found');
      expect(els.summarySlot.hidden).toBe(true);
      expect(els.summarySlot.childElementCount).toBe(0);
    }
  });

  it('hides Read aloud when the browser cannot speak', () => {
    const { ids, page } = setup([makeCard()]);
    const view = page.render(ids[0]);
    expect(view.title).toBe('Road accident');
    expect(byId('speak-btn').hidden).toBe(true);
  });

  it('copies an empty SMS and names the download "lifebridge" for a card without them', async () => {
    const createObjectURL = vi.fn(() => 'blob:card');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const sparse = { ...makeCard(), smsText: undefined, meta: undefined } as unknown as Card;
    const { ids, page, win, status } = setup([sparse]);
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    page.render(ids[0]);

    byId('copy-btn').click();
    await vi.waitFor(() => {
      expect(status.announce).toHaveBeenCalledWith('SMS text copied to the clipboard.');
    });
    expect(win.navigator.clipboard.writeText).toHaveBeenCalledWith('');

    byId('download-btn').click();
    const link = download.mock.instances[0] as HTMLAnchorElement;
    expect(link.download).toBe('action-card-lifebridge.json');
    expect(win.setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000);
    expect(status.announce).toHaveBeenLastCalledWith('Action Card downloaded as JSON.');
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  it('ignores clicks on the summary card outside the tool buttons, and copies nothing after leaving', () => {
    const { els, ids, page, win } = setup([makeCard()]);
    page.render(ids[0]);
    els.summarySlot.querySelector('h2, h3, p')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const stray = document.createElement('button');
    stray.id = 'not-a-tool';
    els.summarySlot.append(stray);
    stray.click();
    expect(win.print).not.toHaveBeenCalled();
    expect(win.navigator.clipboard.writeText).not.toHaveBeenCalled();

    page.leave();
    byId('copy-btn').click();
    expect(win.navigator.clipboard.writeText).toHaveBeenCalledWith('');
  });

  it('reads aloud in English when the card has no output language', () => {
    const speak = vi.fn();
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class extends EventTarget {
        lang = '';
        rate = 1;
      },
    );
    const els = loadApp();
    const store = createCardStore(null);
    const id = store.add({ ...makeCard(), meta: undefined } as unknown as Card);
    const win = { ...fakeWindow(), speechSynthesis: { speak, cancel: vi.fn() } };
    const page = createCardPage({ els, store, status: fakeStatus(), doc: document, win: win as unknown as Window });
    page.bind(listeners.signal);
    page.render(id);
    expect(byId('speak-btn').hidden).toBe(false);
    byId('speak-btn').click();
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ lang: 'en' });
    vi.unstubAllGlobals();
  });
});

describe('createSettings', () => {
  const india = listCountries().find((country) => country.code === 'IN');
  const us = listCountries().find((country) => country.code === 'US');

  it('keeps the built-in languages when the config has none, and falls back to India without countries', () => {
    const els = loadApp();
    const settings = createSettings(els, document);
    const languages = Array.from(els.languageSelect.options, (option) => option.value);
    settings.applyConfig({ languages: [], countries: [] });
    expect(Array.from(els.languageSelect.options, (option) => option.value)).toEqual(languages);
    expect(settings.selectedCountry()).toBe(FALLBACK_COUNTRY);
    expect(els.sosNumber.textContent).toBe(FALLBACK_COUNTRY.emergency);
    expect(els.countrySelect.options).toHaveLength(0);
  });

  it('shows the fallback numbers for a country code it does not know', () => {
    const els = loadApp();
    const settings = createSettings(els, document);
    settings.applyConfig({ languages: [], countries: [india, us].filter((c) => c !== undefined) });
    settings.setCountry('US');
    expect(els.sosNumber.textContent).toBe('911');
    settings.setCountry('ZZ');
    expect(settings.selectedCountry()).toBe(FALLBACK_COUNTRY);
    expect(els.sosLink.getAttribute('href')).toBe(`tel:${FALLBACK_COUNTRY.emergency}`);
    expect(els.callSlot.querySelector('a[href^="tel:"]')).not.toBeNull();
  });
});

describe('createPages', () => {
  it('returns no heading when the view has none', () => {
    const els = loadApp();
    document.querySelector('[data-view="samples"] h1')?.remove();
    const render = createPages({
      els,
      doc: document,
      store: createCardStore(null),
      cardPage: { render: vi.fn(), leave: vi.fn(), bind: vi.fn() },
      beforeRender: vi.fn(),
    });
    const view = render({ name: 'samples', title: 'Samples', params: [], path: '/app/samples' });
    expect(view).toEqual({ title: 'Samples', heading: null });
    expect(document.querySelector<HTMLElement>('[data-view="samples"]')?.hidden).toBe(false);
  });
});

describe('createAttachments', () => {
  const LIMITS = { maxTextChars: 10_000, maxFiles: 4, maxFileBytes: 1024, allowedMimeTypes: [...ALLOWED_MIME_TYPES] };
  let listeners: AbortController;
  beforeEach(() => {
    listeners = new AbortController();
  });
  afterEach(() => {
    listeners.abort();
  });

  function setup() {
    const els = loadApp();
    const status = fakeStatus();
    const attachments = createAttachments({ els, status, doc: document, limits: () => LIMITS });
    attachments.bind(listeners.signal);
    return { els, status, attachments };
  }
  const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });

  it('reports rejected files without announcing an attachment', async () => {
    const { status, attachments } = setup();
    await attachments.add([new File(['<p>'], 'page.html', { type: 'text/html' })]);
    expect(status.showError).toHaveBeenLastCalledWith(expect.stringContaining('page.html: unsupported type'));
    expect(status.announce).not.toHaveBeenCalled();
    expect(attachments.count()).toBe(0);
  });

  it('ignores the Remove button of a file already dropped by name', async () => {
    const { els, status, attachments } = setup();
    await attachments.add([pdf('a.pdf'), pdf('b.pdf')]);
    attachments.removeByName('a.pdf');
    els.fileList.querySelector<HTMLButtonElement>('[aria-label="Remove a.pdf"]')?.click();
    expect(attachments.count()).toBe(1);
    expect(status.announce).not.toHaveBeenCalledWith('Removed b.pdf.');
    expect((await attachments.encode()).map((file) => file.name)).toEqual(['b.pdf']);
  });

  it('attaches an image as it is when the browser cannot decode it', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.reject(new Error('decode failed'))),
    );
    const { status, attachments } = setup();
    await attachments.add([new File(['png'], 'photo.png', { type: 'image/png' })]);
    expect(status.announce).toHaveBeenLastCalledWith('1 file(s) attached. 1 of 4 used.');
    expect((await attachments.encode())[0]).toMatchObject({ name: 'photo.png', mimeType: 'image/png' });
    vi.unstubAllGlobals();
  });

  it('rejects unsupported, oversized, empty and excess images before any decoding or reading', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    const read = vi.spyOn(FileReader.prototype, 'readAsDataURL');
    const { attachments, status } = setup();
    await attachments.add([
      new File(['svg'], 'bad.svg', { type: 'image/svg+xml' }),
      new File(['x'.repeat(LIMITS.maxFileBytes + 1)], 'large.png', { type: 'image/png' }),
      new File([], 'empty.png', { type: 'image/png' }),
      ...Array.from({ length: LIMITS.maxFiles }, (_, i) => pdf(`${String(i)}.pdf`)),
      new File(['png'], 'excess.png', { type: 'image/png' }),
    ]);
    expect(attachments.count()).toBe(LIMITS.maxFiles);
    expect(decode).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(status.showError).toHaveBeenLastCalledWith(expect.stringContaining('excess.png: you can attach up to 4'));
    vi.unstubAllGlobals();
  });

  it('checks prepared image sizes again before attaching', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 2000, height: 2000, close: vi.fn() })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['x'.repeat(LIMITS.maxFileBytes + 1)], { type: 'image/jpeg' }));
    });
    const { attachments, status } = setup();
    await attachments.add([new File(['png'], 'photo.png', { type: 'image/png' })]);
    expect(attachments.count()).toBe(0);
    expect(status.showError).toHaveBeenLastCalledWith(expect.stringContaining('photo.jpg:'));
    vi.unstubAllGlobals();
  });

  it('attaches nothing when the file input reports no file list', async () => {
    const { els, attachments } = setup();
    Object.defineProperty(els.fileInput, 'files', { value: null, configurable: true });
    els.fileInput.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(els.fileInput.value).toBe('');
    });
    expect(attachments.count()).toBe(0);
  });
});
