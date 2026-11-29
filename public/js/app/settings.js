// @ts-check
/**
 * Output language and country. Keeps every language and country select in sync and shows the
 * verified directory of the chosen country (SOS chip, emergency page call cards).
 */
import { renderCallGrid } from '../pages/views.js';
import { directoryFor } from '../render/directory.js';
import { FALLBACK_COUNTRY } from './config.js';

/**
 * @typedef {import('../types.js').AppConfig} AppConfig
 * @typedef {import('../types.js').Country} Country
 * @typedef {import('../types.js').Language} Language
 * @typedef {import('./elements.js').Elements} Elements
 */

const DEFAULT_LANGUAGE = 'en';

/**
 * Option label for a language, e.g. `हिन्दी (Hindi)`, or just `English`.
 * @param {Language} language
 * @returns {HTMLOptionElement}
 */
function languageOption(language) {
  const label = language.name === language.nativeName ? language.name : `${language.nativeName} (${language.name})`;
  const option = new Option(label, language.code, false, language.code === DEFAULT_LANGUAGE);
  option.lang = language.code;
  return option;
}

/**
 * @param {Elements} els
 */
export function createSettings(els) {
  /** @type {readonly Country[]} */
  let countries = [FALLBACK_COUNTRY];

  /** @returns {Country} The country chosen in the composer (the fallback when the value is unknown). */
  const selectedCountry = () =>
    countries.find((country) => country.code === els.countrySelect.value) ?? FALLBACK_COUNTRY;

  /**
   * Selects `code` everywhere and shows that country's numbers.
   * @param {string} code
   */
  function setCountry(code) {
    for (const select of els.countrySelects) select.value = code;
    const country = selectedCountry();
    els.sosLink.href = `tel:${country.emergency}`;
    els.sosNumber.textContent = country.emergency;
    els.sosCountry.textContent = ` (call, ${country.name})`;
    els.countryName.textContent = `${country.name}, emergency number ${country.emergency}`;
    els.callSlot.replaceChildren(renderCallGrid(directoryFor(country)));
  }

  /** @param {string} code */
  function setLanguage(code) {
    for (const select of els.languageSelects) select.value = code;
  }

  /**
   * Replaces the options with the server's languages and countries, then selects the first country.
   * @param {Pick<AppConfig, 'languages' | 'countries'>} config
   */
  function applyConfig(config) {
    if (config.languages.length) {
      for (const select of els.languageSelects) select.replaceChildren(...config.languages.map(languageOption));
    }
    countries = config.countries;
    for (const select of els.countrySelects) {
      const short = select === els.countrySelect; // the composer chip has room for the code only
      select.replaceChildren(
        ...countries.map(
          (country) => new Option(`${short ? country.code : country.name} · ${country.emergency}`, country.code),
        ),
      );
    }
    setCountry(countries[0]?.code ?? FALLBACK_COUNTRY.code);
  }

  /** Keeps the selects in sync when the user changes one of them. */
  function bind() {
    for (const select of els.countrySelects) select.addEventListener('change', () => setCountry(select.value));
    for (const select of els.languageSelects) select.addEventListener('change', () => setLanguage(select.value));
  }

  return {
    selectedCountry,
    setCountry,
    applyConfig,
    bind,
    /** @returns {string} The output language code. */
    language: () => els.languageSelect.value,
  };
}

/** @typedef {ReturnType<typeof createSettings>} Settings */
