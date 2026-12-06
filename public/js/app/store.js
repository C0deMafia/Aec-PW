// @ts-check
/**
 * Action Cards created in this browser tab. Kept in memory and mirrored to sessionStorage,
 * which the browser clears when the tab closes. Nothing is sent to or stored on the server.
 */
import { isRecord } from '../safe.js';

/**
 * @typedef {import('../types.js').ActionCard} ActionCard
 * @typedef {import('../types.js').CardEntry} CardEntry
 * @typedef {Pick<Storage, 'getItem' | 'setItem'>} CardStorage
 */

const STORAGE_KEY = 'lifebridge.cards.v1';
const DEFAULT_MAX_CARDS = 25;
const ID_RE = /^[\w-]{1,64}$/;
const MAX_BASE_ID_CHARS = 48;
const ID_RADIX = 36;
/** The second card with the same base id gets `-2`. */
const FIRST_DUPLICATE_SUFFIX = 2;

/**
 * Whether a value read from storage looks like a CardEntry.
 * @param {unknown} value
 * @returns {value is CardEntry}
 */
const isEntry = (value) =>
  isRecord(value) && ID_RE.test(String(value.id)) && Number.isFinite(value.createdAt) && isRecord(value.card);

/**
 * Entries saved in `storage`, or [] when storage is missing, blocked or corrupt.
 * @param {CardStorage | null | undefined} storage
 * @param {number} max
 * @returns {CardEntry[]}
 */
function restore(storage, max) {
  try {
    /** @type {unknown} */
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isEntry).slice(0, max) : [];
  } catch {
    // Missing or corrupt saved cards: start this tab with an empty list.
    return [];
  }
}

/**
 * URL-safe id derived from the request id (or the time), made unique among `taken`.
 * @param {ActionCard} card
 * @param {number} now
 * @param {(id: string) => boolean} taken
 * @returns {string}
 */
function uniqueId(card, now, taken) {
  const base =
    String(card?.meta?.requestId ?? '')
      .replace(/[^\w-]/g, '')
      .slice(0, MAX_BASE_ID_CHARS) || `card-${now.toString(ID_RADIX)}`;
  let id = base;
  for (let n = FIRST_DUPLICATE_SUFFIX; taken(id); n++) {
    id = `${base}-${n}`;
  }
  return id;
}

/**
 * @param {CardStorage | null | undefined} storage Usually `sessionStorage`; may be unavailable or throw.
 * @param {{ max?: number }} [options] Oldest cards beyond `max` are dropped.
 */
export function createCardStore(storage, { max = DEFAULT_MAX_CARDS } = {}) {
  let items = restore(storage, max);
  let persisted = true;

  const save = () => {
    try {
      if (!storage) {
        persisted = false;
        return false;
      }
      storage.setItem(STORAGE_KEY, JSON.stringify(items));
      persisted = true;
      return true;
    } catch {
      // quota exceeded or storage blocked: keep the in-memory copy only
      persisted = false;
      return false;
    }
  };

  return {
    /**
     * Adds a card and returns its id.
     * @param {ActionCard} card
     * @param {number} [now]
     * @returns {string}
     */
    add(card, now = Date.now()) {
      const id = uniqueId(card, now, (candidate) => items.some((item) => item.id === candidate));
      items = [{ id, createdAt: now, card }, ...items].slice(0, max);
      save();
      return id;
    },
    /** @param {string} id @returns {CardEntry | null} */
    get: (id) => items.find((item) => item.id === id) ?? null,
    /** @returns {CardEntry[]} Newest first (a copy). */
    list: () => items.slice(),
    wasPersisted: () => persisted,
  };
}

/** @typedef {ReturnType<typeof createCardStore>} CardStore */
