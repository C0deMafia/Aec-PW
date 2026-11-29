// @ts-check
/** Scroll effects of the landing page: the condensing hero and reveal-on-scroll. */

/** Past this share of the collapse, the hero swaps to its condensed headline. */
const CONDENSE_AT = 0.45;
/** Share of an element that must be visible before it is revealed. */
const REVEAL_THRESHOLD = 0.15;
const PROGRESS_DECIMALS = 3;

/**
 * Hero height for a scroll offset: shrinks 1:1 with scrolling, never below `min`.
 * @param {number} scrollY
 * @param {number} full Height at the top of the page.
 * @param {number} min Banner height.
 * @returns {number}
 */
export function heroHeight(scrollY, full, min) {
  return Math.round(Math.max(min, full - Math.max(0, scrollY)));
}

/**
 * Collapse progress in [0, 1]; 0 when there is nothing to collapse.
 * @param {number} scrollY
 * @param {number} full
 * @param {number} min
 * @returns {number}
 */
export function heroProgress(scrollY, full, min) {
  const range = full - min;
  if (!(range > 0)) return 0;
  return Math.min(1, Math.max(0, scrollY / range));
}

/**
 * Scroll-linked hero: the slot reserves the full height, the sticky hero shrinks as the page scrolls
 * and swaps headlines (class `is-condensed`) past CONDENSE_AT. Scroll work is batched per animation frame.
 * @param {HTMLElement} slot `[data-hero-slot]` containing `.hero`.
 * @param {{ win?: Window, reducedMotion?: boolean, onCondense?: (condensed: boolean) => void }} [options]
 */
export function initHero(slot, { win = window, reducedMotion = false, onCondense } = {}) {
  const hero = slot.querySelector('.hero');
  if (!(hero instanceof HTMLElement) || reducedMotion) return null;
  /** @param {string} name CSS custom property in px. */
  const readPx = (name) => parseFloat(win.getComputedStyle(slot).getPropertyValue(name)) || 0;
  let full = 0;
  let min = 0;
  let frame = 0;
  let condensed = false;

  const update = () => {
    frame = 0;
    const y = win.scrollY;
    if (full > min) hero.style.height = `${heroHeight(y, full, min)}px`;
    const progress = heroProgress(y, full, min);
    slot.style.setProperty('--hero-progress', progress.toFixed(PROGRESS_DECIMALS));
    const next = progress > CONDENSE_AT;
    if (next === condensed) return;
    condensed = next;
    slot.classList.toggle('is-condensed', next);
    onCondense?.(next);
  };
  const measure = () => {
    min = readPx('--hero-min');
    full = slot.offsetHeight - readPx('--band');
    update();
  };
  const onScroll = () => {
    if (!frame) frame = win.requestAnimationFrame(update);
  };

  win.addEventListener('scroll', onScroll, { passive: true });
  win.addEventListener('resize', measure);
  measure();

  return {
    update,
    measure,
    /** @returns {boolean} Whether the condensed headline is showing. */
    get condensed() {
      return condensed;
    },
    /** Removes the listeners and restores the hero's natural height. */
    destroy() {
      win.cancelAnimationFrame(frame);
      win.removeEventListener('scroll', onScroll);
      win.removeEventListener('resize', measure);
      hero.style.height = '';
    },
  };
}

/**
 * Adds `is-visible` once each element scrolls into view (immediately without IntersectionObserver
 * or with reduced motion).
 * @param {readonly Element[]} elements
 * @param {{ win?: Window & typeof globalThis, reducedMotion?: boolean }} [options]
 * @returns {IntersectionObserver | null}
 */
export function initReveal(elements, { win = window, reducedMotion = false } = {}) {
  /** @param {Element} element */
  const show = (element) => element.classList.add('is-visible');
  if (reducedMotion || typeof win.IntersectionObserver !== 'function') {
    elements.forEach(show);
    return null;
  }
  const observer = new win.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        show(entry.target);
        observer.unobserve(entry.target);
      }
    },
    { threshold: REVEAL_THRESHOLD },
  );
  elements.forEach((element) => observer.observe(element));
  return observer;
}
