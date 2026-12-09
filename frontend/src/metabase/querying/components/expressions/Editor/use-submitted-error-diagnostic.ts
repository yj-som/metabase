import { setDiagnostics } from "@codemirror/lint";
import { type RefObject, useEffect } from "react";

import type { CodeMirrorRef } from "metabase/common/components/CodeMirror";
import type { ExpressionError } from "metabase/querying/expressions";

import { getErrorDiagnostic } from "./language";

/**
 * Marks the range of a submitted error in the formula, and removes the mark when the
 * error is cleared. Does nothing for an editor that runs live diagnostics.
 */
export function useSubmittedErrorDiagnostic(
  editorRef: RefObject<CodeMirrorRef | null>,
  submittedError: ExpressionError | Error | null | undefined,
) {
  useEffect(() => {
    const view = editorRef.current?.view;
    if (view == null || submittedError === undefined) {
      return;
    }
    const diagnostics = submittedError
      ? [getErrorDiagnostic(submittedError)]
      : [];
    view.dispatch(setDiagnostics(view.state, diagnostics));
  }, [editorRef, submittedError]);
}
