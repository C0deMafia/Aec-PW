// @ts-check
/**
 * Output language and country. Keeps every language and country select in sync and shows the
 * verified directory of the chosen country (SOS chip, emergency page call cards).
 */
import { renderCallGrid } from '../render/views.js';
import { directoryFor } from '../render/directory.js';
import { FALLBACK_COUNTRY } from './config.js';

/**
 * @typedef {import('../types.js').PublicConfig} AppConfig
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
 * Shows `country`'s numbers in the SOS chip, the emergency page heading and its call cards.
 * @param {Elements} els
 * @param {Country} country
 * @param {Document} doc
 */
function showCountry(els, country, doc) {
  els.sosLink.href = `tel:${country.emergency}`;
  els.sosNumber.textContent = country.emergency;
  els.sosCountry.textContent = ` (call, ${country.name})`;
  els.countryName.textContent = `${country.name}, emergency number ${country.emergency}`;
  els.callSlot.replaceChildren(renderCallGrid(directoryFor(country), doc));
}

/**
 * Replaces every country select's options; the composer chip has room for the code only.
 * @param {Elements} els
 * @param {readonly Country[]} countries
 */
function fillCountries(els, countries) {
  for (const select of els.countrySelects) {
    const short = select === els.countrySelect;
    select.replaceChildren(
      ...countries.map(
        (country) => new Option(`${short ? country.code : country.name} · ${country.emergency}`, country.code),
      ),
    );
  }
}

/**
 * Replaces every language select's options (kept as they are when the server sends none).
 * @param {Elements} els
 * @param {readonly Language[]} languages
 */
function fillLanguages(els, languages) {
  if (!languages.length) {
    return;
  }
  for (const select of els.languageSelects) {
    select.replaceChildren(...languages.map(languageOption));
  }
}

/**
 * Keeps the selects in sync when the user changes one of them.
 * @param {Elements} els
 * @param {(code: string) => void} setCountry
 * @param {AbortSignal} signal Removes every listener when aborted.
 */
function bindSelects(els, setCountry, signal) {
  /** @param {string} code Selects `code` in every language select. */
  const setLanguage = (code) => {
    for (const select of els.languageSelects) {
      select.value = code;
    }
  };
  for (const select of els.countrySelects) {
    select.addEventListener('change', () => setCountry(select.value), { signal });
  }
  for (const select of els.languageSelects) {
    select.addEventListener('change', () => setLanguage(select.value), { signal });
  }
}

/**
 * The output language and country controller.
 * @param {Elements} els
 * @param {Document} doc Owns the emergency page call cards.
 */
export function createSettings(els, doc) {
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
    for (const select of els.countrySelects) {
      select.value = code;
    }
    showCountry(els, selectedCountry(), doc);
  }

  /**
   * Replaces the options with the server's languages and countries, then selects the first country.
   * @param {Pick<AppConfig, 'languages' | 'countries'>} config
   */
  function applyConfig(config) {
    fillLanguages(els, config.languages);
    countries = config.countries;
    fillCountries(els, countries);
    setCountry(countries[0]?.code ?? FALLBACK_COUNTRY.code);
  }

  return {
    selectedCountry,
    setCountry,
    applyConfig,
    /** @param {AbortSignal} signal Keeps the selects in sync; aborting removes the listeners. */
    bind: (signal) => bindSelects(els, setCountry, signal),
    /** @returns {string} The output language code. */
    language: () => els.languageSelect.value,
  };
}

/** @typedef {ReturnType<typeof createSettings>} Settings */
