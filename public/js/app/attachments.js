// @ts-check
/** Files attached to the Intake: validation, the removable chip list, and encoding for the request. */
import { elementFactory } from '../dom.js';
import { downscaleImage, fileToBase64, formatBytes, normalizeMimeType, safeFileName, validateFiles } from '../files.js';
import { icon } from '../render/icons.js';

/**
 * @typedef {import('../types.js').AnalyzeRequest} AnalyzeRequest
 * @typedef {import('../types.js').Attachment} Attachment
 * @typedef {import('../types.js').Limits} Limits
 * @typedef {import('./elements.js').Elements} Elements
 * @typedef {import('./status.js').Status} Status
 */

/**
 * Short type tag shown on a file chip.
 * @param {string} mimeType
 * @returns {'IMG' | 'AUD' | 'PDF'}
 */
function fileKind(mimeType) {
  if (mimeType.startsWith('image/')) return 'IMG';
  if (mimeType.startsWith('audio/')) return 'AUD';
  return 'PDF';
}

/**
 * Images are downscaled first; a file the browser cannot decode is sent as it is.
 * @param {File} file
 * @param {readonly string[]} allowed
 * @returns {Promise<File>}
 */
const prepare = (file, allowed) =>
  normalizeMimeType(file.type, allowed)?.startsWith('image/')
    ? downscaleImage(file).catch(() => file)
    : Promise.resolve(file);

/**
 * @param {{ els: Pick<Elements, 'fileList' | 'attachBtn' | 'fileInput'>, status: Status, limits: () => Limits, doc: Document }} deps
 */
export function createAttachments({ els, status, limits, doc }) {
  const e = elementFactory(doc);
  /** @type {Attachment[]} */
  let files = [];
  let nextId = 1;

  /** @param {Attachment} attachment */
  function chip({ id, file, mimeType }) {
    const remove = e(
      'button',
      { type: 'button', class: 'icon-btn file-remove', 'aria-label': `Remove ${file.name}` },
      icon(doc, 'cross'),
    );
    remove.addEventListener('click', () => removeFile(id));
    return e(
      'li',
      { class: 'file-chip' },
      e('span', { class: 'file-icon', 'aria-hidden': 'true', text: fileKind(mimeType) }),
      e(
        'span',
        { class: 'file-text' },
        e('span', { class: 'file-name', text: file.name }),
        e('span', { class: 'file-size', text: formatBytes(file.size) }),
      ),
      remove,
    );
  }

  function render() {
    els.fileList.replaceChildren(...files.map(chip));
  }

  /**
   * Removes one file and moves focus to the next Remove button (or the attach button).
   * @param {number} id
   */
  function removeFile(id) {
    const index = files.findIndex((attachment) => attachment.id === id);
    const [removed] = files.splice(index, 1);
    render();
    const buttons = els.fileList.querySelectorAll('button');
    (buttons[Math.min(index, files.length - 1)] ?? els.attachBtn).focus();
    if (removed) status.announce(`Removed ${removed.file.name}.`);
  }

  /**
   * Validates and attaches files; reports rejected ones in the error alert.
   * @param {ArrayLike<File>} fileList
   * @returns {Promise<void>}
   */
  async function add(fileList) {
    status.showError('');
    status.setFieldError('');
    const current = limits();
    const prepared = await Promise.all(Array.from(fileList, (file) => prepare(file, current.allowedMimeTypes)));
    const { accepted, errors } = validateFiles(prepared, files.length, current);
    for (const item of accepted) files.push({ id: nextId++, ...item });
    render();
    if (errors.length) status.showError(errors.join(' '));
    if (accepted.length)
      status.announce(`${accepted.length} file(s) attached. ${files.length} of ${current.maxFiles} used.`);
  }

  /** @param {string} name Drops attachments with this file name (e.g. before re-adding a sample image). */
  function removeByName(name) {
    files = files.filter((attachment) => attachment.file.name !== name);
  }

  function clear() {
    files = [];
    render();
  }

  /** @returns {Promise<AnalyzeRequest['files']>} The attachments as base64 for POST /api/analyze. */
  const encode = () =>
    Promise.all(
      files.map(async ({ file, mimeType }) => ({
        name: safeFileName(file.name),
        mimeType,
        data: await fileToBase64(file),
      })),
    );

  function bind() {
    els.attachBtn.addEventListener('click', () => els.fileInput.click());
    els.fileInput.addEventListener('change', async () => {
      await add(els.fileInput.files ?? []);
      els.fileInput.value = '';
    });
  }

  return {
    add,
    removeByName,
    clear,
    encode,
    bind,
    /** @returns {number} How many files are attached. */
    count: () => files.length,
    /** @returns {number} Id the next attachment gets (used to name voice notes). */
    peekNextId: () => nextId,
  };
}

/** @typedef {ReturnType<typeof createAttachments>} Attachments */
