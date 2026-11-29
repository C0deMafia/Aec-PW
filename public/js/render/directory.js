// @ts-check
/**
 * Verified emergency contacts for a country. The numbers come only from GET /api/config
 * (the server's verified directory); the browser keeps no copy and the AI never supplies them.
 */
import { list, safeTel, str } from '../safe.js';

/**
 * @typedef {import('../types.js').Country} Country
 * @typedef {import('../types.js').EmergencyContact} EmergencyContact
 */

const GENERAL_EMERGENCY_LABEL = 'Emergency (all services)';

/**
 * The country's general emergency number as a contact.
 * @param {Pick<Country, 'emergency'>} country
 * @returns {EmergencyContact}
 */
export function generalContact(country) {
  const number = str(country.emergency);
  return { service: 'general_emergency', label: GENERAL_EMERGENCY_LABEL, number, tel: `tel:${number}` };
}

/**
 * Callable contacts of a country, general emergency number first. Falls back to the general number
 * alone when the directory is missing (e.g. GET /api/config could not be loaded).
 * @param {Pick<Country, 'emergency'> & Partial<Country>} country
 * @returns {EmergencyContact[]}
 */
export function directoryFor(country) {
  const contacts = list(country.contacts).filter((contact) => safeTel(contact?.tel));
  return contacts.length ? contacts : [generalContact(country)];
}
