import { useCallback, useRef, useState } from "react";

import * as Lib from "metabase-lib";

import { findExpression } from "../../../components/FormulaEditor/utils";

type ExpressionDraft = {
  /** Changes on each opening, so the editor starts over with every draft. */
  session: number;
  /** The custom column that the draft edits, or null for a new one */
  clause: Lib.ExpressionClause | null;
};

/**
 * Which custom column of a step has an open editor. The edited column is found again in
 * each query, so reordering columns keeps the editor on the same one.
 */
export function useExpressionDraft({
  query,
  stageIndex,
  isInitiallyOpen,
}: {
  query: Lib.Query;
  stageIndex: number;
  isInitiallyOpen: boolean;
}) {
  const sessionRef = useRef(0);
  const [draft, setDraft] = useState<ExpressionDraft | null>(() =>
    isInitiallyOpen ? { session: 0, clause: null } : null,
  );

  const open = useCallback((clause: Lib.ExpressionClause | null) => {
    sessionRef.current += 1;
    setDraft({ session: sessionRef.current, clause });
  }, []);

  const close = useCallback(() => setDraft(null), []);

  /** True when the editor already edits the column, or the new draft if no column is given */
  const isOpenFor = (clause?: Lib.ExpressionClause) => {
    if (draft == null) {
      return false;
    }
    if (clause == null || draft.clause == null) {
      return clause == null && draft.clause == null;
    }
    return Lib.isSameClause(clause, draft.clause);
  };

  const editedExpression =
    draft?.clause != null
      ? findExpression(query, stageIndex, draft.clause)
      : undefined;

  return {
    draft,
    editedExpression,
    isEditedExpressionRemoved:
      draft?.clause != null && editedExpression == null,
    isOpenFor,
    open,
    close,
  };
}
