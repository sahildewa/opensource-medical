import { useCallback, useState } from "react";
import { notifyError } from "../components/Toast";

export type FieldErrors = Partial<Record<string, string>>;

export function firstMessage(errors: FieldErrors): string | null {
  for (const message of Object.values(errors)) {
    if (message) return message;
  }
  return null;
}

/**
 * Scroll the open dialog (or the page) to the first inline field error and
 * focus its control, so a validation message is never hidden behind a popup.
 */
export function scrollToFirstError(): void {
  window.requestAnimationFrame(() => {
    const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter(
      (node) => node.offsetParent !== null
    );
    const scope: ParentNode = dialogs.length > 0 ? dialogs[dialogs.length - 1] : document;
    const marker = scope.querySelector<HTMLElement>("[data-field-error]");
    if (!marker) return;
    marker.scrollIntoView({ block: "center", behavior: "smooth" });
    marker
      .querySelector<HTMLElement>("input, select, textarea")
      ?.focus({ preventScroll: true });
  });
}

/**
 * Tracks per-field validation messages. `show` renders them, raises one short
 * toast and scrolls to the first problem; it returns false when anything failed.
 */
export function useFieldErrors() {
  const [errors, setErrors] = useState<FieldErrors>({});

  const clear = useCallback(() => setErrors({}), []);

  const show = useCallback((next: FieldErrors) => {
    setErrors(next);
    const message = firstMessage(next);
    if (message) {
      notifyError(message);
      scrollToFirstError();
    }
    return message === null;
  }, []);

  return { errors, setErrors, clear, show };
}
