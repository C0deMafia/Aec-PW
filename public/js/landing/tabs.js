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
 * @property {Window} [win] Owns the rotation timer.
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
  if (!(bar instanceof HTMLElement)) {
    return;
  }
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
  if (key === 'ArrowRight' || key === 'ArrowLeft') {
    return current + STEP_KEYS[key];
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  return null;
}

/**
 * @typedef {object} TabsState
 * @property {HTMLElement} root
 * @property {Window} win
 * @property {HTMLElement[]} tabs
 * @property {(HTMLElement | null)[]} panels
 * @property {HTMLElement[]} scenes Backdrops keyed by `data-scene-key`.
 * @property {Element | null} toggle Play/pause button.
 * @property {number} interval
 * @property {TabsOptions['onChange']} onChange
 * @property {number} index Selected tab.
 * @property {Set<string>} holds Reasons rotation is on hold (e.g. focus inside the showcase).
 * @property {boolean} playing
 * @property {number} remaining Time left on the current tab.
 * @property {number} startedAt When the current timer started.
 * @property {number} timer
 */

/** @param {TabsState} state */
const running = (state) => state.playing && state.holds.size === 0;

/**
 * Banks the time already spent on the current tab, so a resume continues where it stopped.
 * @param {TabsState} state
 */
function bankElapsed(state) {
  if (running(state)) {
    state.remaining = Math.max(0, state.remaining - (Date.now() - state.startedAt));
  }
}

/**
 * Shows the play state (classes and toggle label) and starts the timer when rotation is running.
 * @param {TabsState} state
 */
function arm(state) {
  const { root, toggle, playing, holds, win } = state;
  win.clearTimeout(state.timer);
  root.classList.toggle('is-playing', playing);
  root.classList.toggle('is-held', playing && holds.size > 0);
  if (toggle) {
    const label = `${playing ? 'Pause' : 'Play'} automatic tab rotation`;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
  }
  if (!running(state)) {
    return;
  }
  state.startedAt = Date.now();
  state.timer = win.setTimeout(() => select(state, state.index + 1), state.remaining);
}

/**
 * Marks tab `index` selected (roving tabindex) and shows its panel and scene.
 * @param {TabsState} state
 */
function renderSelection({ tabs, panels, scenes, index }) {
  tabs.forEach((tab, i) => {
    const active = i === index;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    const panel = panels[i];
    if (panel) {
      panel.hidden = !active;
    }
  });
  const key = tabs[index]?.dataset.key;
  for (const scene of scenes) {
    scene.classList.toggle('is-active', scene.dataset.sceneKey === key);
  }
}

/**
 * Selects tab `next` (wrapping around) and restarts its timer.
 * @param {TabsState} state
 * @param {number} next
 * @param {{ focus?: boolean }} [options]
 */
function select(state, next, { focus = false } = {}) {
  state.index = wrap(next, state.tabs.length);
  renderSelection(state);
  const tab = state.tabs[state.index];
  if (focus) {
    tab?.focus();
  }
  state.remaining = state.interval;
  restartProgress(tab);
  arm(state);
  state.onChange?.(tab?.dataset.key, state.index);
}

/**
 * @param {TabsState} state
 * @param {string} reason
 */
function hold(state, reason) {
  if (state.holds.has(reason)) {
    return;
  }
  bankElapsed(state);
  state.holds.add(reason);
  arm(state);
}

/**
 * @param {TabsState} state
 * @param {string} reason
 */
function release(state, reason) {
  if (state.holds.delete(reason)) {
    arm(state);
  }
}

/**
 * Pause freezes the progress bar where it is; play resumes from the same point.
 * An explicit choice wins over a focus hold.
 * @param {TabsState} state
 * @param {boolean} value
 */
function setPlaying(state, value) {
  if (value === state.playing && state.holds.size === 0) {
    return;
  }
  bankElapsed(state);
  state.playing = value;
  state.holds.clear();
  arm(state);
}

/**
 * Keyboard, click, toggle and focus handling of the tablist.
 * @param {TabsState} state
 * @param {AbortSignal} signal
 */
function bindTabs(state, signal) {
  const { root, tabs, toggle } = state;
  /** @param {KeyboardEvent} event */
  const onKeydown = (event) => {
    const current = tabs.findIndex((tab) => tab === event.currentTarget);
    const next = targetIndex(event.key, current, tabs.length);
    if (next === null) {
      return;
    }
    event.preventDefault();
    select(state, next, { focus: true });
  };
  for (const tab of tabs) {
    tab.addEventListener('keydown', onKeydown, { signal });
    tab.addEventListener('click', () => select(state, tabs.indexOf(tab)), { signal });
  }
  toggle?.addEventListener('click', () => setPlaying(state, !state.playing), { signal });
  root.addEventListener(
    'focusin',
    (event) => {
      if (event.target !== toggle) {
        hold(state, 'focus');
      }
    },
    { signal },
  );
  root.addEventListener(
    'focusout',
    (event) => {
      if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) {
        release(state, 'focus');
      }
    },
    { signal },
  );
}

/**
 * Initial state of the tablist in `root`.
 * @param {HTMLElement} root
 * @param {HTMLElement[]} tabs
 * @param {Required<Pick<TabsOptions, 'interval' | 'reducedMotion' | 'win'>> & Pick<TabsOptions, 'onChange'>} options
 * @returns {TabsState}
 */
function createState(root, tabs, { interval, reducedMotion, onChange, win }) {
  return {
    root,
    win,
    tabs,
    panels: tabs.map((tab) => root.ownerDocument.getElementById(tab.getAttribute('aria-controls') ?? '')),
    scenes: queryAll(root, '[data-scene-key]'),
    toggle: root.querySelector('[data-autoplay-toggle]'),
    interval,
    onChange,
    index: Math.max(
      0,
      tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'),
    ),
    holds: new Set(),
    playing: !reducedMotion,
    remaining: interval,
    startedAt: 0,
    timer: 0,
  };
}

/**
 * ARIA tablist controller (automatic activation, roving tabindex, Arrow/Home/End).
 * @param {HTMLElement} root Element containing `[role="tab"]` buttons and an optional `[data-autoplay-toggle]`.
 * @param {TabsOptions} [options]
 */
export function initTabs(root, { interval = DEFAULT_INTERVAL, reducedMotion = false, onChange, win = window } = {}) {
  const tabs = queryAll(root, '[role="tab"]');
  if (tabs.length === 0) {
    return null;
  }
  const state = createState(root, tabs, { interval, reducedMotion, onChange, win });
  const listeners = new AbortController();
  root.style.setProperty('--tab-interval', `${interval}ms`);
  bindTabs(state, listeners.signal);
  select(state, state.index);

  return {
    /** @param {number} next @param {{ focus?: boolean }} [options] Selects tab `next` (wrapping around). */
    select: (next, options) => select(state, next, options),
    /** @param {string} key Selects the tab with this `data-key`, if any. */
    show(key) {
      const i = tabs.findIndex((tab) => tab.dataset.key === key);
      if (i >= 0) {
        select(state, i);
      }
    },
    play: () => setPlaying(state, true),
    pause: () => setPlaying(state, false),
    /** @returns {number} */
    get index() {
      return state.index;
    },
    /** @returns {string | undefined} `data-key` of the selected tab. */
    get key() {
      return tabs[state.index]?.dataset.key;
    },
    /** @returns {boolean} */
    get playing() {
      return state.playing;
    },
    /** Stops the timer and removes every listener. */
    destroy() {
      win.clearTimeout(state.timer);
      listeners.abort();
    },
  };
}

/** @typedef {NonNullable<ReturnType<typeof initTabs>>} TabsController */
