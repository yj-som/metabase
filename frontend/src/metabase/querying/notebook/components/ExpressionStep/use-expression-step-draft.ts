import { useCallback, useEffect, useMemo, useRef } from "react";

import * as Lib from "metabase-lib";

import type { NotebookStepProps } from "../../types";

import { useActiveExpressionEditor } from "./ActiveExpressionEditor";
import type { InlineExpressionEditorControl } from "./InlineExpressionEditor";
import { useExpressionDraft } from "./use-expression-draft";
import { getExpressionPreviewQuery, getQueryWithExpression } from "./utils";

type UseExpressionStepDraftOptions = Pick<
  NotebookStepProps,
  "draftPreview" | "updateQuery"
> & {
  query: Lib.Query;
  stageIndex: number;
  isInitiallyOpen: boolean;
};

/**
 * Opens, runs, applies and discards the draft of a custom column step. A run shows the
 * draft in the step preview, and only Done changes the question.
 */
export function useExpressionStepDraft({
  query,
  stageIndex,
  isInitiallyOpen,
  draftPreview,
  updateQuery,
}: UseExpressionStepDraftOptions) {
  const editorControlRef = useRef<InlineExpressionEditorControl>(null);
  const isApplyingRef = useRef(false);
  const {
    draft,
    editedExpression,
    isEditedExpressionRemoved,
    isOpenFor,
    open,
    close,
  } = useExpressionDraft({ query, stageIndex, isInitiallyOpen });

  const editedClause = editedExpression?.clause;
  const editedName = editedClause
    ? Lib.displayInfo(query, stageIndex, editedClause).displayName
    : undefined;

  const availableColumns = useMemo(
    () =>
      draft
        ? Lib.expressionableColumns(query, stageIndex, editedExpression?.index)
        : [],
    [draft, query, stageIndex, editedExpression?.index],
  );

  const closeDraft = useCallback(() => {
    close();
    draftPreview?.clear();
  }, [close, draftPreview]);

  useEffect(() => {
    if (isEditedExpressionRemoved && !isApplyingRef.current) {
      closeDraft();
    }
  }, [isEditedExpressionRemoved, closeDraft]);

  const runAfterClosingEditor = useActiveExpressionEditor({
    draftSession: draft?.session,
    editorControlRef,
    closeDraft,
  });

  const handleOpen = (clause?: Lib.ExpressionClause) => {
    if (isOpenFor(clause)) {
      return;
    }
    runAfterClosingEditor(() => {
      draftPreview?.clear();
      open(clause ?? null);
    });
  };

  const handleRemove = (clause: Lib.ExpressionClause) => {
    runAfterClosingEditor(() =>
      updateQuery(Lib.removeClause(query, stageIndex, clause)),
    );
  };

  const handleRun = (name: string, clause: Lib.ExpressionClause) => {
    const previewQuery = getExpressionPreviewQuery({
      query,
      stageIndex,
      editedClause,
      name,
      clause,
      fallbackName: editedName,
    });
    if (previewQuery) {
      draftPreview?.show(previewQuery);
    }
  };

  const handleDone = async (name: string, clause: Lib.ExpressionClause) => {
    if (isApplyingRef.current) {
      return;
    }
    isApplyingRef.current = true;
    try {
      const nextQuery = getQueryWithExpression({
        query,
        stageIndex,
        editedClause,
        name,
        clause,
      });
      await updateQuery(nextQuery);
      close();
      draftPreview?.clear(
        Lib.previewQuery(nextQuery, stageIndex, "expressions", null),
      );
    } finally {
      isApplyingRef.current = false;
    }
  };

  return {
    draft,
    editedExpression,
    editedName,
    availableColumns,
    editorControlRef,
    handleOpen,
    handleRemove,
    handleRun,
    handleDone,
    closeDraft,
  };
}
