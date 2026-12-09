import type { KeyboardEvent, RefObject } from "react";

import { isInEditorControls, isRunShortcut } from "./utils";

/**
 * Keys of the formula and the footer: Mod+Enter runs the draft before the editor or the
 * query builder handle it, and Escape asks to close unless a nested control used it.
 *
 * Escape from anywhere in the editor first closes a nested view, such as the function
 * browser, when `onCloseNestedView` reports one.
 */
export function useEditorKeys({
  footerRef,
  onRun,
  onCloseNestedView,
  onEscape,
}: {
  footerRef: RefObject<HTMLElement | null>;
  onRun: () => void;
  onCloseNestedView: () => boolean;
  onEscape: () => void;
}) {
  const handleKeyDownCapture = (event: KeyboardEvent) => {
    if (isRunShortcut(event) && isInEditorControls(event.target, footerRef)) {
      event.preventDefault();
      event.stopPropagation();
      onRun();
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const isEscape =
      event.key === "Escape" &&
      !event.defaultPrevented &&
      !event.nativeEvent.isComposing;
    if (!isEscape) {
      return;
    }
    if (onCloseNestedView()) {
      event.stopPropagation();
    } else if (isInEditorControls(event.target, footerRef)) {
      event.stopPropagation();
      onEscape();
    }
  };

  return { handleKeyDownCapture, handleKeyDown };
}
