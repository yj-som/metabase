import { type RefObject, useCallback, useState } from "react";

import type { ExpressionError } from "metabase/querying/expressions";
import type * as Lib from "metabase-lib";

import type { EditorHandle } from "../../../../components/expressions/Editor";

/**
 * The name and the formula of a draft. A submitted error stays on screen until the next
 * change of the name or the formula.
 */
export function useInlineDraft({
  initialName,
  initialClause,
  editorRef,
}: {
  initialName: string;
  initialClause: Lib.ExpressionClause | undefined;
  editorRef: RefObject<EditorHandle | null>;
}) {
  const [name, setName] = useState(initialName);
  const [clause, setClause] = useState(initialClause ?? null);
  const [error, setError] = useState<ExpressionError | null>(null);
  const [source, setSource] = useState<string>();
  const [openedSource, setOpenedSource] = useState<string>();
  const [submittedError, setSubmittedError] = useState<
    ExpressionError | Error | null
  >(null);

  const handleSourceChange = useCallback((source: string) => {
    setSource(source);
    setOpenedSource((openedSource) => openedSource ?? source);
    setSubmittedError(null);
  }, []);

  const handleNameChange = useCallback((name: string) => {
    setName(name);
    setSubmittedError(null);
  }, []);

  const handleExpressionChange = useCallback(
    (clause: Lib.ExpressionClause | null, error: ExpressionError | null) => {
      setError(error);
      if (!error) {
        setClause(clause);
      }
    },
    [],
  );

  const handleShortcutSubmit = useCallback(
    (name: string, clause: Lib.ExpressionClause) => {
      setClause(clause);
      setError(null);
      setName(name);
    },
    [],
  );

  /** Validates the exact text in the editor, and shows its error if it is invalid. */
  const submit = (
    onValid: (name: string, clause: Lib.ExpressionClause) => void,
  ) => {
    const result = editorRef.current?.validate();
    if (result == null) {
      return;
    }
    if (result.error) {
      setSubmittedError(result.error);
      return;
    }
    onValid(name, result.expressionClause);
  };

  return {
    name,
    clause,
    error,
    displayedError: submittedError,
    isReady: source !== undefined,
    isDirty: source !== openedSource || name !== initialName,
    handleNameChange,
    handleSourceChange,
    handleExpressionChange,
    handleShortcutSubmit,
    submit,
  };
}
