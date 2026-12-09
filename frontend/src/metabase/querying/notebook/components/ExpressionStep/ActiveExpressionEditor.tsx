import {
  type MutableRefObject,
  type ReactNode,
  type RefObject,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from "react";
import _ from "underscore";

import type { InlineExpressionEditorControl } from "./InlineExpressionEditor";

type ActiveExpressionEditor = {
  /** Closes the open draft, after a confirmation if it changed, then runs `action`. */
  requestClose: (action: () => void) => void;
};

type ActiveExpressionEditorRef =
  MutableRefObject<ActiveExpressionEditor | null>;

const ActiveExpressionEditorContext =
  createContext<ActiveExpressionEditorRef | null>(null);

/**
 * Shares the open custom column editor between the steps of a notebook, so that a
 * step closes the editor of another stage before it opens its own.
 */
export function ActiveExpressionEditorProvider({
  children,
}: {
  children: ReactNode;
}) {
  const activeEditorRef = useRef<ActiveExpressionEditor | null>(null);
  return (
    <ActiveExpressionEditorContext.Provider value={activeEditorRef}>
      {children}
    </ActiveExpressionEditorContext.Provider>
  );
}

/**
 * Makes the open draft of a step the open editor of the notebook, or of the step alone
 * outside a notebook. Returns a function that runs an action once the open editor of
 * any step has closed.
 */
export function useActiveExpressionEditor({
  draftSession,
  editorControlRef,
  closeDraft,
}: {
  draftSession: number | undefined;
  editorControlRef: RefObject<InlineExpressionEditorControl | null>;
  closeDraft: () => void;
}) {
  const notebookRef = useContext(ActiveExpressionEditorContext);
  const stepRef = useRef<ActiveExpressionEditor | null>(null);
  const activeEditorRef = notebookRef ?? stepRef;

  useEffect(() => {
    if (draftSession === undefined) {
      return;
    }
    const activeEditor: ActiveExpressionEditor = {
      requestClose: (action) => {
        const closeAndRun = () => {
          closeDraft();
          action();
        };
        if (editorControlRef.current) {
          editorControlRef.current.requestClose(closeAndRun);
        } else {
          closeAndRun();
        }
      },
    };
    // A step that opens without a pill click, such as a new custom column step, still
    // closes the editor of another stage.
    const previousEditor = activeEditorRef.current;
    activeEditorRef.current = activeEditor;
    previousEditor?.requestClose(_.noop);
    return () => {
      if (activeEditorRef.current === activeEditor) {
        activeEditorRef.current = null;
      }
    };
  }, [draftSession, editorControlRef, closeDraft, activeEditorRef]);

  return useCallback(
    (action: () => void) => {
      if (activeEditorRef.current) {
        activeEditorRef.current.requestClose(action);
      } else {
        action();
      }
    },
    [activeEditorRef],
  );
}
