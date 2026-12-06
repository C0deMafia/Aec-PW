// @ts-check
/**
 * User feedback: polite announcements (aria-live, also shown briefly as a toast),
 * the error alert with its delayed Try again button, and the composer's inline field error.
 */

/** @typedef {import('./elements.js').Elements} Elements */

/** How long an announcement stays visible as a toast. */
export const TOAST_MS = 6000;

/**
 * Error alert with a Try again button that appears after a delay.
 * @param {Pick<Elements, 'errorBox' | 'errorText' | 'retryBtn'>} els
 * @param {Window} win Owns the retry timer.
 */
function createErrorAlert({ errorBox, errorText, retryBtn }, win) {
  let retryTimer = 0;
  /**
   * Shows (or with '' hides) the error alert. Try again appears after `retryAfterMs`, never when null.
   * @param {string} message
   * @param {number | null} [retryAfterMs]
   */
  return (message, retryAfterMs = null) => {
    win.clearTimeout(retryTimer);
    errorText.textContent = message;
    errorBox.classList.toggle('is-visible', Boolean(message));
    retryBtn.hidden = true;
    if (retryAfterMs === null) {
      return;
    }
    retryTimer = win.setTimeout(() => {
      retryBtn.hidden = false;
    }, retryAfterMs);
  };
}

/**
 * The user feedback controller.
 * @param {Pick<Elements, 'status' | 'errorBox' | 'errorText' | 'retryBtn' | 'intakeError' | 'text'>} els
 * @param {Window} win Owns the toast and retry timers.
 */
export function createStatus(els, win) {
  const { status, intakeError, text } = els;
  let toastTimer = 0;

  return {
    /**
     * Announces `message` to screen readers and shows it as a toast; '' clears it.
     * @param {string} message
     */
    announce(message) {
      status.textContent = message;
      status.classList.toggle('is-shown', Boolean(message));
      win.clearTimeout(toastTimer);
      toastTimer = win.setTimeout(() => status.classList.remove('is-shown'), TOAST_MS);
    },
    showError: createErrorAlert(els, win),
    /**
     * Inline error under the composer, linked to the textarea through aria-describedby and aria-invalid.
     * @param {string} message '' clears it.
     */
    setFieldError(message) {
      intakeError.textContent = message;
      intakeError.hidden = !message;
      text.setAttribute('aria-invalid', String(Boolean(message)));
    },
  };
}

/** @typedef {ReturnType<typeof createStatus>} Status */
