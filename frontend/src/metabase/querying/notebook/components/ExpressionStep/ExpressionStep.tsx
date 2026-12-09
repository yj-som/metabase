import { type JSX, useMemo } from "react";
import { createPortal } from "react-dom";

import { useTranslateContent } from "metabase/content-translation/hooks";
import { Box } from "metabase/ui";
import * as Lib from "metabase-lib";

import type { NotebookStepProps } from "../../types";
import { ClauseStep } from "../ClauseStep";

import { InlineExpressionEditor } from "./InlineExpressionEditor";
import { useExpressionStepDraft } from "./use-expression-step-draft";

export const ExpressionStep = ({
  color,
  updateQuery,
  isLastOpened,
  reportTimezone,
  readOnly,
  step,
  draftPreview,
  footerContainer,
}: NotebookStepProps): JSX.Element => {
  const { query, stageIndex } = step;
  const tc = useTranslateContent();

  const expressions = useMemo(
    () => Lib.expressions(query, stageIndex),
    [query, stageIndex],
  );

  const {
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
  } = useExpressionStepDraft({
    query,
    stageIndex,
    isInitiallyOpen: isLastOpened && !readOnly,
    draftPreview,
    updateQuery,
  });

  const renderExpressionName = (expression: Lib.ExpressionClause) => {
    return tc(Lib.displayInfo(query, stageIndex, expression).longDisplayName);
  };

  const handleReorderExpression = (
    sourceClause: Lib.ExpressionClause,
    targetClause: Lib.ExpressionClause,
  ) => {
    updateQuery(Lib.swapClauses(query, stageIndex, sourceClause, targetClause));
  };

  const editor = draft && (
    <Box mt="sm">
      <InlineExpressionEditor
        key={draft.session}
        controlRef={editorControlRef}
        query={query}
        stageIndex={stageIndex}
        expressionIndex={editedExpression?.index}
        clause={editedExpression?.clause}
        name={editedName}
        availableColumns={availableColumns}
        reportTimezone={reportTimezone}
        onRun={handleRun}
        onDone={handleDone}
        onCancel={closeDraft}
      />
    </Box>
  );

  return (
    <>
      {/* The pills ask the open editor to close first, so the editor's click guard skips them */}
      <Box data-ignore-editor-clicks="true">
        <ClauseStep
          color={color}
          items={expressions}
          renderName={renderExpressionName}
          readOnly={readOnly}
          onOpen={handleOpen}
          onReorder={handleReorderExpression}
          onRemove={handleRemove}
        />
      </Box>
      {editor && footerContainer
        ? createPortal(editor, footerContainer)
        : editor}
    </>
  );
};
