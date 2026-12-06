// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { must } from '../helpers/must.js';
import { TOAST_MS, createStatus } from '../../public/js/app/status.js';

function setup() {
  document.body.innerHTML = `
    <p id="status" role="status"></p>
    <div id="error"><p id="error-text"></p><button id="retry-btn" hidden>Try again</button></div>
    <textarea id="text" aria-invalid="false"></textarea><p id="intake-error" hidden></p>`;
  const get = (id: string) => must(document.getElementById(id), `#${id}`);
  const els = {
    status: get('status'),
    errorBox: get('error'),
    errorText: get('error-text'),
    retryBtn: get('retry-btn') as HTMLButtonElement,
    intakeError: get('intake-error'),
    text: get('text') as HTMLTextAreaElement,
  };
  return { els, status: createStatus(els, window) };
}

describe('createStatus', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('announces politely and hides the toast after a while', () => {
    const { els, status } = setup();
    status.announce('Saved.');
    expect(els.status.textContent).toBe('Saved.');
    expect(els.status.classList.contains('is-shown')).toBe(true);
    vi.advanceTimersByTime(TOAST_MS);
    expect(els.status.classList.contains('is-shown')).toBe(false);
    expect(els.status.textContent).toBe('Saved.');
    status.announce('');
    expect(els.status.classList.contains('is-shown')).toBe(false);
  });

  it('shows Try again only after the given delay, never for null, and hides it when cleared', () => {
    const { els, status } = setup();
    status.showError('Busy.', 3000);
    expect(els.errorBox.classList.contains('is-visible')).toBe(true);
    expect(els.errorText.textContent).toBe('Busy.');
    vi.advanceTimersByTime(2999);
    expect(els.retryBtn.hidden).toBe(true);
    vi.advanceTimersByTime(1);
    expect(els.retryBtn.hidden).toBe(false);

    status.showError('Invalid.');
    vi.runAllTimers();
    expect(els.retryBtn.hidden).toBe(true);

    status.showError('Again.', 0);
    status.showError('');
    vi.runAllTimers();
    expect(els.retryBtn.hidden).toBe(true);
    expect(els.errorBox.classList.contains('is-visible')).toBe(false);
  });

  it('marks the textarea invalid while a field error is shown', () => {
    const { els, status } = setup();
    status.setFieldError('Describe the situation first.');
    expect(els.intakeError.hidden).toBe(false);
    expect(els.text.getAttribute('aria-invalid')).toBe('true');
    status.setFieldError('');
    expect(els.intakeError.hidden).toBe(true);
    expect(els.text.getAttribute('aria-invalid')).toBe('false');
  });
});
