import type { KeyboardEvent, RefObject } from "react";

export const EDITOR_ID = "expression-content";

export function isRunShortcut(event: KeyboardEvent) {
  return (
    event.key === "Enter" &&
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey &&
    !event.nativeEvent.isComposing
  );
}

/**
 * True for keys typed in the formula or in the footer, but not in nested controls such
 * as the function browser, which handle their own keys.
 */
export function isInEditorControls(
  target: EventTarget,
  footerRef: RefObject<HTMLElement | null>,
) {
  if (!(target instanceof Node)) {
    return false;
  }
  const isInFormula =
    target instanceof Element && target.closest(`#${EDITOR_ID}`) != null;
  return isInFormula || footerRef.current?.contains(target) === true;
}
