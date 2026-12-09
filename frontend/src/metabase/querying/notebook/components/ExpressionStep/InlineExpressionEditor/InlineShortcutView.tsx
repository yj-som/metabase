import { Box } from "metabase/ui";
import type * as Lib from "metabase-lib";

import { CombineColumns } from "../../../../components/expressions/CombineColumns";
import { ExtractColumn } from "../../../../components/expressions/ExtractColumn";

type InlineShortcutViewProps = {
  shortcutView: "combine" | "extract";
  query: Lib.Query;
  stageIndex: number;
  availableColumns: Lib.ColumnMetadata[];
  onCombineColumnsSubmit: (name: string, clause: Lib.ExpressionClause) => void;
  onExtractColumnSubmit: (
    clause: Lib.ExpressionClause,
    name: string,
    extraction: Lib.ColumnExtraction,
  ) => void;
  onCancel: () => void;
};

export function InlineShortcutView({
  shortcutView,
  query,
  stageIndex,
  availableColumns,
  onCombineColumnsSubmit,
  onExtractColumnSubmit,
  onCancel,
}: InlineShortcutViewProps) {
  return (
    <Box data-testid="expression-editor" data-ignore-editor-clicks="true">
      {shortcutView === "combine" ? (
        <CombineColumns
          query={query}
          stageIndex={stageIndex}
          availableColumns={availableColumns}
          onCancel={onCancel}
          onSubmit={onCombineColumnsSubmit}
          withTitle
        />
      ) : (
        <ExtractColumn
          query={query}
          stageIndex={stageIndex}
          availableColumns={availableColumns}
          onCancel={onCancel}
          onSubmit={onExtractColumnSubmit}
        />
      )}
    </Box>
  );
}
