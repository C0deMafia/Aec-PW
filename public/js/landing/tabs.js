// @ts-check
/**
 * Accessible auto-rotating tab showcase (WAI-ARIA tabs with automatic activation).
 * Rotation pauses while the showcase is hovered or focused and can be stopped with a toggle (WCAG 2.2.2).
 */
import { queryAll } from '../dom.js';

/**
 * @typedef {object} TabsOptions
 * @property {number} [interval] Milliseconds per tab.
 * @property {boolean} [reducedMotion] Never auto-advance.
 * @property {(key: string | undefined, index: number) => void} [onChange]
 */

/** Default time each tab stays selected. */
export const DEFAULT_INTERVAL = 6000;
/** Arrow keys move the selection by one tab. */
const STEP_KEYS = Object.freeze({ ArrowRight: 1, ArrowLeft: -1 });

/**
 * `index` wrapped into 0..length-1 (negative values count from the end).
 * @param {number} index
 * @param {number} length
 * @returns {number}
 */
const wrap = (index, length) => ((index % length) + length) % length;

/**
 * Restarts the CSS fill animation of a tab's progress bar.
 * @param {HTMLElement | undefined} tab
 */
function restartProgress(tab) {
  const bar = tab?.querySelector('.tab-progress');
  if (!(bar instanceof HTMLElement)) return;
  bar.classList.remove('is-running');
  void bar.offsetWidth; // force a reflow so the animation starts again
  bar.classList.add('is-running');
}

/**
 * Index of the tab a key press moves to, or null for keys the tablist ignores.
 * @param {string} key
 * @param {number} current
 * @param {number} count
 * @returns {number | null}
 */
function targetIndex(key, current, count) {
  if (key === 'ArrowRight' || key === 'ArrowLeft') return current + STEP_KEYS[key];
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * ARIA tablist controller (automatic activation, roving tabindex, Arrow/Home/End).
 * @param {HTMLElement} root Element containing `[role="tab"]` buttons and an optional `[data-autoplay-toggle]`.
 * @param {TabsOptions} [options]
 */
export function initTabs(root, { interval = DEFAULT_INTERVAL, reducedMotion = false, onChange } = {}) {
  const tabs = queryAll(root, '[role="tab"]');
  if (tabs.length === 0) return null;
  const doc = root.ownerDocument;
  const panels = tabs.map((tab) => doc.getElementById(tab.getAttribute('aria-controls') ?? ''));
  const scenes = queryAll(root, '[data-scene-key]');
  const toggle = root.querySelector('[data-autoplay-toggle]');
  /** @type {Set<string>} Reasons rotation is on hold (e.g. focus inside the showcase). */
  const holds = new Set();
  let index = Math.max(
    0,
    tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'),
  );
  let playing = !reducedMotion;
  let remaining = interval;
  let startedAt = 0;
  let timer = 0;

  root.style.setProperty('--tab-interval', `${interval}ms`);

  const running = () => playing && holds.size === 0;
  const currentKey = () => tabs[index]?.dataset.key;

  /** Banks the time already spent on the current tab, so a resume continues where it stopped. */
  function bankElapsed() {
    if (running()) remaining = Math.max(0, remaining - (Date.now() - startedAt));
  }

  function arm() {
    clearTimeout(timer);
    root.classList.toggle('is-playing', playing);
    root.classList.toggle('is-held', playing && holds.size > 0);
    if (toggle) {
      const label = `${playing ? 'Pause' : 'Play'} automatic tab rotation`;
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
    }
    if (!running()) return;
    startedAt = Date.now();
    timer = window.setTimeout(() => select(index + 1), remaining);
  }

  /**
   * Selects tab `next` (wrapping around) and restarts its timer.
   * @param {number} next
   * @param {{ focus?: boolean }} [options]
   */
  function select(next, { focus = false } = {}) {
    index = wrap(next, tabs.length);
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      const panel = panels[i];
      if (panel) panel.hidden = !active;
    });
    const key = currentKey();
    for (const scene of scenes) scene.classList.toggle('is-active', scene.dataset.sceneKey === key);
    if (focus) tabs[index]?.focus();
    remaining = interval;
    restartProgress(tabs[index]);
    arm();
    onChange?.(key, index);
  }

  /** @param {string} reason */
  function hold(reason) {
    if (holds.has(reason)) return;
    bankElapsed();
    holds.add(reason);
    arm();
  }

  /** @param {string} reason */
  function release(reason) {
    if (holds.delete(reason)) arm();
  }

  /**
   * Pause freezes the progress bar where it is; play resumes from the same point.
   * @param {boolean} value
   */
  function setPlaying(value) {
    if (value === playing && holds.size === 0) return;
    bankElapsed();
    playing = value;
    holds.clear(); // an explicit choice wins over a focus hold
    arm();
  }

  /** @param {KeyboardEvent} event */
  function onKeydown(event) {
    const current = tabs.findIndex((tab) => tab === event.currentTarget);
    const next = targetIndex(event.key, current, tabs.length);
    if (next === null) return;
    event.preventDefault();
    select(next, { focus: true });
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  for (const tab of tabs) {
    tab.addEventListener('keydown', onKeydown, { signal });
    tab.addEventListener('click', () => select(tabs.indexOf(tab)), { signal });
  }
  toggle?.addEventListener('click', () => setPlaying(!playing), { signal });
  root.addEventListener(
    'focusin',
    (event) => {
      if (event.target !== toggle) hold('focus');
    },
    { signal },
  );
  root.addEventListener(
    'focusout',
    (event) => {
      if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) release('focus');
    },
    { signal },
  );

  select(index);

  return {
    select,
    /** @param {string} key Selects the tab with this `data-key`, if any. */
    show(key) {
      const i = tabs.findIndex((tab) => tab.dataset.key === key);
      if (i >= 0) select(i);
    },
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    /** @returns {number} */
    get index() {
      return index;
    },
    /** @returns {string | undefined} `data-key` of the selected tab. */
    get key() {
      return currentKey();
    },
    /** @returns {boolean} */
    get playing() {
      return playing;
    },
    /** Stops the timer and removes every listener. */
    destroy() {
      clearTimeout(timer);
      listeners.abort();
    },
  };
}

/** @typedef {NonNullable<ReturnType<typeof initTabs>>} TabsController */
