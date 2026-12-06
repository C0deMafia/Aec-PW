// @ts-check
/**
 * Typed DOM helpers shared by the workspace, the landing page and the renderers.
 * Data is written only through textContent or fixed attribute names, never innerHTML.
 */

/**
 * @typedef {Node | string | false | 0 | null | undefined} Child Falsy children are skipped.
 * @typedef {Record<string, string | undefined>} Props `class`, `text` (textContent) or any attribute; undefined values are skipped.
 * @typedef {<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: Child[]) => HTMLElementTagNameMap[K]} ElementFactory
 */

/**
 * Element with `id`, checked against the expected class. Throws when markup and code disagree,
 * so a missing element fails loudly at start-up instead of later as a null dereference.
 * @template {HTMLElement} T
 * @param {string} id
 * @param {{ new (): T, prototype: T }} type e.g. `HTMLButtonElement`.
 * @param {Document} [doc]
 * @returns {T}
 */
export function byId(id, type, doc = document) {
  const element = doc.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`#${id} is missing or is not a ${type.name}`);
  }
  return element;
}

/**
 * Closest ancestor (or the target itself) matching `selector` and `type`, e.g. the button behind a click.
 * @template {Element} T
 * @param {EventTarget | null} target
 * @param {string} selector
 * @param {{ new (): T, prototype: T }} type
 * @returns {T | null}
 */
export function closestOf(target, selector, type) {
  const match = target instanceof Element ? target.closest(selector) : null;
  return match instanceof type ? match : null;
}

/**
 * HTML elements under `root` that match `selector`, in document order.
 * @param {ParentNode} root
 * @param {string} selector
 * @returns {HTMLElement[]}
 */
export function queryAll(root, selector) {
  return Array.from(root.querySelectorAll(selector)).filter((element) => element instanceof HTMLElement);
}

/**
 * Element factory bound to a document: `e('p', { class: 'x', text: 'Hi' }, child…)`.
 * @param {Document} [doc]
 * @returns {ElementFactory}
 */
export function elementFactory(doc = document) {
  return (tag, props = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined) {
        continue;
      }
      if (key === 'class') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = value;
      } else {
        node.setAttribute(key, value);
      }
    }
    for (const child of children) {
      if (child) {
        node.append(child);
      }
    }
    return node;
  };
}
