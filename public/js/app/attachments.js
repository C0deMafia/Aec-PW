// @ts-check
/** Files attached to the Intake: validation, the removable chip list, and encoding for the request. */
import { elementFactory } from '../dom.js';
import { downscaleImage, fileToBase64, formatBytes, normalizeMimeType, safeFileName, validateFiles } from './files.js';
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
  if (mimeType.startsWith('image/')) {
    return 'IMG';
  }
  if (mimeType.startsWith('audio/')) {
    return 'AUD';
  }
  return 'PDF';
}

/**
 * Images are downscaled first; a file the browser cannot decode is sent as it is.
 * @param {File} file
 * @param {readonly string[]} allowed
 * @param {Document} doc
 * @returns {Promise<File>}
 */
const prepare = (file, allowed, doc) =>
  normalizeMimeType(file.type, allowed)?.startsWith('image/')
    ? downscaleImage(file, doc).catch(() => file)
    : Promise.resolve(file);

/**
 * Removable chip for one attached file.
 * @param {Document} doc
 * @param {Attachment} attachment
 * @param {() => void} onRemove
 * @returns {HTMLLIElement}
 */
function fileChip(doc, { file, mimeType }, onRemove) {
  const e = elementFactory(doc);
  const remove = e(
    'button',
    { type: 'button', class: 'icon-btn file-remove', 'aria-label': `Remove ${file.name}` },
    icon(doc, 'cross'),
  );
  remove.addEventListener('click', onRemove);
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

/**
 * The attachments as base64 for POST /api/analyze.
 * @param {readonly Attachment[]} files
 * @returns {Promise<AnalyzeRequest['files']>}
 */
const encodeAll = (files) =>
  Promise.all(
    files.map(async ({ file, mimeType }) => ({
      name: safeFileName(file.name),
      mimeType,
      data: await fileToBase64(file),
    })),
  );

/**
 * Validates before decoding, then checks the prepared files against the same limits.
 * @param {ArrayLike<File>} fileList
 * @param {number} attached
 * @param {Limits} limits
 * @param {Document} doc
 */
async function checkFiles(fileList, attached, limits, doc) {
  const initial = validateFiles(fileList, attached, limits);
  const prepared = await Promise.all(initial.accepted.map(({ file }) => prepare(file, limits.allowedMimeTypes, doc)));
  const result = validateFiles(prepared, attached, limits);
  return { accepted: result.accepted, errors: [...initial.errors, ...result.errors] };
}

/**
 * @typedef {{ els: Pick<Elements, 'fileList' | 'attachBtn' | 'fileInput'>, status: Status, limits: () => Limits, doc: Document }} AttachmentDeps
 * @typedef {{ files: Attachment[], nextId: number }} AttachmentState
 */

/**
 * Re-renders the chip list.
 * @param {AttachmentDeps} deps
 * @param {AttachmentState} state
 */
function renderChips(deps, state) {
  deps.els.fileList.replaceChildren(
    ...state.files.map((item) => fileChip(deps.doc, item, () => removeFile(deps, state, item.id))),
  );
}

/**
 * Removes one file and moves focus to the next Remove button (or the attach button).
 * @param {AttachmentDeps} deps
 * @param {AttachmentState} state
 * @param {number} id
 */
function removeFile(deps, state, id) {
  const { files } = state;
  const index = files.findIndex((attachment) => attachment.id === id);
  const removed = files[index];
  if (!removed) {
    return;
  } // a chip left over from a file already dropped by removeByName()
  files.splice(index, 1);
  renderChips(deps, state);
  const buttons = deps.els.fileList.querySelectorAll('button');
  (buttons[Math.min(index, files.length - 1)] ?? deps.els.attachBtn).focus();
  deps.status.announce(`Removed ${removed.file.name}.`);
}

/**
 * Validates and attaches files; reports rejected ones in the error alert.
 * @param {AttachmentDeps} deps
 * @param {AttachmentState} state
 * @param {ArrayLike<File>} fileList
 * @returns {Promise<void>}
 */
async function addFiles(deps, state, fileList) {
  const { status } = deps;
  status.showError('');
  status.setFieldError('');
  const current = deps.limits();
  const { accepted, errors } = await checkFiles(fileList, state.files.length, current, deps.doc);
  for (const item of accepted) {
    state.files.push({ id: state.nextId++, ...item });
  }
  renderChips(deps, state);
  if (errors.length) {
    status.showError(errors.join(' '));
  }
  if (accepted.length) {
    status.announce(`${accepted.length} file(s) attached. ${state.files.length} of ${current.maxFiles} used.`);
  }
}

/**
 * The attachments controller.
 * @param {AttachmentDeps} deps
 */
export function createAttachments(deps) {
  const { els } = deps;
  /** @type {AttachmentState} */
  const state = { files: [], nextId: 1 };
  /** @param {ArrayLike<File>} fileList Validates and attaches files. */
  const add = (fileList) => addFiles(deps, state, fileList);

  return {
    add,
    /** @param {string} name Drops attachments with this file name (e.g. before re-adding a sample image). */
    removeByName(name) {
      state.files = state.files.filter((attachment) => attachment.file.name !== name);
    },
    /** Removes every attachment. */
    clear() {
      state.files = [];
      renderChips(deps, state);
    },
    /** @returns {Promise<AnalyzeRequest['files']>} The attachments as base64 for POST /api/analyze. */
    encode: () => encodeAll(state.files),
    /**
     * Wires the attach button and the file input.
     * @param {AbortSignal} signal Removes every listener when aborted.
     */
    bind(signal) {
      els.attachBtn.addEventListener('click', () => els.fileInput.click(), { signal });
      const onChange = async () => {
        await add(els.fileInput.files ?? []);
        els.fileInput.value = '';
      };
      els.fileInput.addEventListener('change', onChange, { signal });
    },
    /** @returns {number} How many files are attached. */
    count: () => state.files.length,
    /** @returns {number} Id the next attachment gets (used to name voice notes). */
    peekNextId: () => state.nextId,
  };
}

/** @typedef {ReturnType<typeof createAttachments>} Attachments */
