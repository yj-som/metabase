import { useCallback, useMemo, useState } from "react";
import { t } from "ttag";

import type * as Lib from "metabase-lib";

import {
  trackColumnCombineViaShortcut,
  trackColumnExtractViaShortcut,
} from "../../../analytics";
import { hasCombinations } from "../CombineColumns";
import type { Shortcut } from "../Editor/Shortcuts";
import { hasExtractions } from "../ExtractColumn";

type ShortcutView = "combine" | "extract";

type Options = {
  query: Lib.Query;
  stageIndex: number;
  expressionMode: Lib.ExpressionMode;
  availableColumns: Lib.ColumnMetadata[];
  onSubmit: (name: string, clause: Lib.ExpressionClause) => void;
};

/**
 * The Combine columns and Extract columns shortcuts of an empty custom column editor,
 * and the view that each shortcut opens.
 */
export function useExpressionShortcuts({
  query,
  stageIndex,
  expressionMode,
  availableColumns,
  onSubmit,
}: Options) {
  const [shortcutView, setShortcutView] = useState<ShortcutView | null>(null);

  const shortcuts = useMemo(
    () =>
      [
        expressionMode === "expression" &&
          hasCombinations(availableColumns) && {
            name: t`Combine columns`,
            icon: "combine",
            action: () => setShortcutView("combine"),
          },
        expressionMode === "expression" &&
          hasExtractions(query, availableColumns) && {
            name: t`Extract columns`,
            icon: "arrow_split",
            action: () => setShortcutView("extract"),
          },
      ].filter((x): x is Shortcut => Boolean(x)),
    [expressionMode, query, availableColumns],
  );

  const handleCombineColumnsSubmit = useCallback(
    (name: string, clause: Lib.ExpressionClause) => {
      trackColumnCombineViaShortcut(query);
      onSubmit(name, clause);
      setShortcutView(null);
    },
    [query, onSubmit],
  );

  const handleExtractColumnSubmit = useCallback(
    (
      clause: Lib.ExpressionClause,
      name: string,
      extraction: Lib.ColumnExtraction,
    ) => {
      trackColumnExtractViaShortcut(query, stageIndex, extraction);
      onSubmit(name, clause);
      setShortcutView(null);
    },
    [query, stageIndex, onSubmit],
  );

  const handleShortcutCancel = useCallback(() => setShortcutView(null), []);

  return {
    shortcuts,
    shortcutView,
    handleCombineColumnsSubmit,
    handleExtractColumnSubmit,
    handleShortcutCancel,
  };
}
