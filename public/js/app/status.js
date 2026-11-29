// @ts-check
/**
 * User feedback: polite announcements (aria-live, also shown briefly as a toast),
 * the error alert with its delayed Try again button, and the composer's inline field error.
 */

/** @typedef {import('./elements.js').Elements} Elements */

/** How long an announcement stays visible as a toast. */
export const TOAST_MS = 6000;

/**
 * @param {Pick<Elements, 'status' | 'errorBox' | 'errorText' | 'retryBtn' | 'intakeError' | 'text'>} els
 */
export function createStatus({ status, errorBox, errorText, retryBtn, intakeError, text }) {
  let toastTimer = 0;
  let retryTimer = 0;

  /**
   * Announces `message` to screen readers and shows it as a toast; '' clears it.
   * @param {string} message
   */
  function announce(message) {
    status.textContent = message;
    status.classList.toggle('is-shown', Boolean(message));
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => status.classList.remove('is-shown'), TOAST_MS);
  }

  /**
   * Shows (or with '' hides) the error alert. Try again appears after `retryAfterMs`, never when null.
   * @param {string} message
   * @param {number | null} [retryAfterMs]
   */
  function showError(message, retryAfterMs = null) {
    clearTimeout(retryTimer);
    errorText.textContent = message;
    errorBox.classList.toggle('is-visible', Boolean(message));
    retryBtn.hidden = true;
    if (retryAfterMs === null) return;
    retryTimer = window.setTimeout(() => {
      retryBtn.hidden = false;
    }, retryAfterMs);
  }

  /**
   * Inline error under the composer, linked to the textarea through aria-describedby and aria-invalid.
   * @param {string} message '' clears it.
   */
  function setFieldError(message) {
    intakeError.textContent = message;
    intakeError.hidden = !message;
    text.setAttribute('aria-invalid', String(Boolean(message)));
  }

  return { announce, showError, setFieldError };
}

/** @typedef {ReturnType<typeof createStatus>} Status */
