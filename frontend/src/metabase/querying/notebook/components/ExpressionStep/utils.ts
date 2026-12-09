import { t } from "ttag";

import * as Lib from "metabase-lib";
import { getUniqueExpressionName } from "metabase-lib/v1/queries/utils/expression";

type ExpressionChange = {
  query: Lib.Query;
  stageIndex: number;
  /** The custom column that the expression replaces, or undefined to add one */
  editedClause: Lib.ExpressionClause | undefined;
  name: string;
  clause: Lib.ExpressionClause;
};

export function getUniqueClauseName(
  query: Lib.Query,
  stageIndex: number,
  clause: Lib.ExpressionClause | undefined,
  name: string,
) {
  // exclude the current clause so that it can be updated without renaming
  const queryWithoutCurrentClause =
    clause != null ? Lib.removeClause(query, stageIndex, clause) : query;
  return getUniqueExpressionName(queryWithoutCurrentClause, stageIndex, name);
}

export function getQueryWithExpression({
  query,
  stageIndex,
  editedClause,
  name,
  clause,
}: ExpressionChange) {
  const uniqueName = getUniqueClauseName(query, stageIndex, editedClause, name);
  const namedClause = Lib.withExpressionName(clause, uniqueName);
  if (editedClause != null) {
    return Lib.replaceClause(query, stageIndex, editedClause, namedClause);
  }
  return Lib.expression(query, stageIndex, uniqueName, namedClause);
}

/**
 * The step preview of the query with the expression. A draft can run before the user
 * names it, so a blank name falls back to the column's current name or a default one.
 */
export function getExpressionPreviewQuery(
  change: ExpressionChange & { fallbackName?: string },
) {
  const name = change.name.trim() || change.fallbackName || t`Custom column`;
  const query = getQueryWithExpression({ ...change, name });
  return Lib.previewQuery(query, change.stageIndex, "expressions", null);
}
