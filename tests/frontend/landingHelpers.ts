import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';

const LANDING_HTML = readFileSync(resolve(process.cwd(), 'public/index.html'), 'utf8');

/** Replaces the global document's body with the landing page body. */
export function loadLanding(): void {
  const parsed = new DOMParser().parseFromString(LANDING_HTML, 'text/html');
  document.documentElement.className = '';
  document.body.innerHTML = parsed.body.innerHTML;
}

/** Looks an element up by selector; the unused rest parameter lets `T` be inferred from a type argument only. */
export const $ = <T extends Element = HTMLElement>(selector: string, ..._witness: T[]): T => {
  const el = document.querySelector<T>(selector);
  if (!el) {
    throw new Error(`missing ${selector}`);
  }
  return el;
};
export interface FakeWin {
  scrollY: number;
  listeners: Record<string, (() => void) | undefined>;
  frames: (() => void)[];
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string): void;
  requestAnimationFrame(fn: () => void): number;
  cancelAnimationFrame(id: number): void;
  getComputedStyle(el: Element): { getPropertyValue(name: string): string };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
  flush(): void;
}

export function fakeWindow(vars: Record<string, string> = { '--band': ' 28px', '--hero-min': ' 264px' }): FakeWin {
  const win: FakeWin = {
    scrollY: 0,
    listeners: {},
    frames: [],
    addEventListener(type, fn) {
      win.listeners[type] = fn;
    },
    removeEventListener(type) {
      win.listeners[type] = undefined;
    },
    requestAnimationFrame(fn) {
      win.frames.push(fn);
      return win.frames.length;
    },
    cancelAnimationFrame: vi.fn(),
    getComputedStyle: () => ({ getPropertyValue: (name: string) => vars[name] ?? '' }),
    // Delegate to the (possibly faked) global timers, looked up at call time.
    setTimeout: (fn, ms) => Number(setTimeout(fn, ms)),
    clearTimeout: (id) => {
      clearTimeout(id);
    },
    flush() {
      win.frames.splice(0).forEach((fn) => {
        fn();
      });
    },
  };
  return win;
}

export function setSlotHeight(slot: HTMLElement, value: number): void {
  Object.defineProperty(slot, 'offsetHeight', { configurable: true, get: () => value });
}
