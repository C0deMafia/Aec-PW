// @ts-check
/**
 * Pure DOM builders for the sample Intakes: suggestion cards under the composer and the /app/samples grid.
 * Each card carries `data-search` (sidebar search) and a `data-sample` button (loads the sample).
 */
import { elementFactory } from '../dom.js';
import { icon } from '../render/icons.js';
import { lookup } from '../safe.js';

/**
 * @typedef {import('../types.js').SampleIntake} SampleIntake
 * @typedef {import('../render/icons.js').IconName} IconName
 */

/** @type {readonly [label: string, icon: IconName]} */
const TEXT_INPUT = ['Text', 'text'];
/** @type {Readonly<Record<string, readonly [label: string, icon: IconName]>>} */
const INPUT_LABELS = Object.freeze({
  text: TEXT_INPUT,
  photo: ['Photo', 'camera'],
  voice: ['Voice', 'mic'],
  live: ['Live web check', 'globe'],
});

/** @param {Document} doc */
function builders(doc) {
  const e = elementFactory(doc);
  /** @param {IconName} name */
  const i = (name) => icon(doc, name);
  return { e, i };
}

/**
 * Suggestion cards under the composer ("Try sample →").
 * @param {readonly Pick<SampleIntake, 'id' | 'title' | 'icon'>[]} samples
 * @param {Document} [doc]
 * @returns {HTMLLIElement[]}
 */
export function renderSuggestions(samples, doc = document) {
  const { e, i } = builders(doc);
  return samples.map((sample) =>
    e(
      'li',
      { class: 'suggest-item', 'data-search': sample.title },
      e(
        'button',
        { type: 'button', class: 'suggest', 'data-sample': sample.id },
        e(
          'span',
          { class: 'suggest-head' },
          e('span', { class: `tile tile-${sample.icon}`, 'aria-hidden': 'true' }, i(sample.icon)),
          e('span', { class: 'suggest-title', text: sample.title }),
        ),
        e('span', { class: 'suggest-foot' }, 'Try sample', i('arrow')),
      ),
    ),
  );
}

/**
 * Label and icon for each input type of a sample; unknown types show as Text.
 * @param {readonly string[]} inputs
 * @returns {(readonly [label: string, icon: IconName])[]}
 */
const inputTags = (inputs) => inputs.map((kind) => lookup(INPUT_LABELS, kind) ?? TEXT_INPUT);
/**
 * The /app/samples grid.
 * @param {readonly Pick<SampleIntake, 'id' | 'title' | 'description' | 'icon' | 'inputs'>[]} samples
 * @param {Document} [doc]
 * @returns {HTMLLIElement[]}
 */
export function renderSampleGrid(samples, doc = document) {
  const { e, i } = builders(doc);
  return samples.map((sample) =>
    e(
      'li',
      { class: 'sample-card', 'data-search': `${sample.title} ${sample.description}` },
      e('span', { class: `tile tile-${sample.icon}`, 'aria-hidden': 'true' }, i(sample.icon)),
      e('h2', { class: 'sample-title', text: sample.title }),
      e('p', { class: 'sample-desc', text: sample.description }),
      e(
        'ul',
        { class: 'input-tags', 'aria-label': 'Inputs' },
        ...inputTags(sample.inputs).map(([label, iconName]) => e('li', {}, i(iconName), label)),
      ),
      e(
        'button',
        { type: 'button', class: 'btn btn-light', 'data-sample': sample.id },
        'Use this sample',
        e('span', { class: 'visually-hidden', text: `: ${sample.title}` }),
        i('arrow'),
      ),
    ),
  );
}
