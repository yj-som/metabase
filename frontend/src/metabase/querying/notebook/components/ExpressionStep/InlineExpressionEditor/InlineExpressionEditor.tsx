import { type Ref, useImperativeHandle, useRef } from "react";

import { OverlayStackItem } from "metabase/ui";
import type * as Lib from "metabase-lib";

import {
  Editor,
  type EditorHandle,
} from "../../../../components/expressions/Editor";
import { CloseModal } from "../../../../components/expressions/Editor/CloseModal";
import { useExpressionShortcuts } from "../../../../components/expressions/ExpressionWidget/use-expression-shortcuts";
import { Layout } from "../../../../components/expressions/Layout";

import { InlineExpressionEditorFooter } from "./InlineExpressionEditorFooter";
import { InlineShortcutView } from "./InlineShortcutView";
import { useCloseConfirmation } from "./use-close-confirmation";
import { useEditorKeys } from "./use-editor-keys";
import { useInlineDraft } from "./use-inline-draft";
import { EDITOR_ID } from "./utils";

export type InlineExpressionEditorControl = {
  /** Runs `action` at once for an unchanged draft, or after the user agrees to discard it. */
  requestClose: (action: () => void) => void;
};

export type InlineExpressionEditorProps = {
  query: Lib.Query;
  stageIndex: number;
  expressionIndex: number | undefined;
  clause: Lib.ExpressionClause | undefined;
  name: string | undefined;
  availableColumns: Lib.ColumnMetadata[];
  reportTimezone?: string;
  controlRef: Ref<InlineExpressionEditorControl>;
  onRun: (name: string, clause: Lib.ExpressionClause) => void;
  onDone: (name: string, clause: Lib.ExpressionClause) => void;
  onCancel: () => void;
};

export function InlineExpressionEditor({
  query,
  stageIndex,
  expressionIndex,
  clause: initialClause,
  name: initialName = "",
  availableColumns,
  reportTimezone,
  controlRef,
  onRun,
  onDone,
  onCancel,
}: InlineExpressionEditorProps) {
  const editorRef = useRef<EditorHandle>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const draft = useInlineDraft({ initialName, initialClause, editorRef });
  const confirmation = useCloseConfirmation({
    isDirty: draft.isDirty,
    onCancel,
    onKeepEditing: () => editorRef.current?.focus(),
  });
  useImperativeHandle(
    controlRef,
    () => ({ requestClose: confirmation.requestClose }),
    [confirmation.requestClose],
  );

  const shortcuts = useExpressionShortcuts({
    query,
    stageIndex,
    expressionMode: "expression",
    availableColumns,
    onSubmit: draft.handleShortcutSubmit,
  });

  const handleRun = () => draft.submit(onRun);

  const handleDone = () => {
    if (draft.name.trim() !== "") {
      draft.submit(onDone);
    }
  };

  const keys = useEditorKeys({
    footerRef,
    onRun: handleRun,
    onCloseNestedView: () => editorRef.current?.closeFunctionBrowser() ?? false,
    onEscape: () => confirmation.requestClose(onCancel),
  });

  // The editor counts as an overlay, so a modal that hosts the notebook stays open on
  // Escape and on a backdrop click.
  const overlayItems = (
    <>
      <OverlayStackItem opened />
      {confirmation.isConfirming && (
        <CloseModal
          onKeepEditing={confirmation.keepEditing}
          onDiscardChanges={confirmation.discard}
        />
      )}
    </>
  );

  if (shortcuts.shortcutView != null) {
    return (
      <>
        <InlineShortcutView
          shortcutView={shortcuts.shortcutView}
          query={query}
          stageIndex={stageIndex}
          availableColumns={availableColumns}
          onCombineColumnsSubmit={shortcuts.handleCombineColumnsSubmit}
          onExtractColumnSubmit={shortcuts.handleExtractColumnSubmit}
          onCancel={shortcuts.handleShortcutCancel}
        />
        {overlayItems}
      </>
    );
  }

  return (
    <Layout
      isInline
      data-testid="expression-editor"
      data-ignore-editor-clicks="true"
      onKeyDownCapture={keys.handleKeyDownCapture}
      onKeyDown={keys.handleKeyDown}
    >
      <Editor
        id={EDITOR_ID}
        handleRef={editorRef}
        isInline
        expressionMode="expression"
        clause={draft.clause}
        initialClause={initialClause}
        error={draft.error}
        submittedError={draft.displayedError}
        query={query}
        stageIndex={stageIndex}
        expressionIndex={expressionIndex}
        availableColumns={availableColumns}
        reportTimezone={reportTimezone}
        shortcuts={shortcuts.shortcuts}
        onChange={draft.handleExpressionChange}
        onTextChange={draft.handleSourceChange}
      />
      <InlineExpressionEditorFooter
        ref={footerRef}
        name={draft.name}
        isReady={draft.isReady}
        onNameChange={draft.handleNameChange}
        onCancel={onCancel}
        onRun={handleRun}
        onDone={handleDone}
      />
      {overlayItems}
    </Layout>
  );
}
