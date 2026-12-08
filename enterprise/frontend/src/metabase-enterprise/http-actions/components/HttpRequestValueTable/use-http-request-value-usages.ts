import { skipToken } from "metabase/api";
import { useListNodeDependentsQuery } from "metabase-enterprise/api";
import { hasPremiumFeature } from "metabase-enterprise/settings";
import type { HttpRequestUsage } from "metabase-types/api";

import type { HttpRequestValueKind, HttpRequestValueRow } from "./utils";

/**
 * The actions that use `row`: for a stored secret or variable, its dependents in the dependency graph, undefined while
 * they load and without the dependencies feature; for a name that isn't set, the ones the list has for it.
 */
export function useHttpRequestValueUsages(
  kind: HttpRequestValueKind,
  { stored, usedBy }: Partial<HttpRequestValueRow<{ id: number }>>,
): HttpRequestUsage[] | undefined {
  const type: `http-request-${HttpRequestValueKind}` = `http-request-${kind}`;
  const { data: dependents } = useListNodeDependentsQuery(
    stored !== undefined && hasPremiumFeature("dependencies")
      ? { id: stored.id, type, "dependent-types": ["action"] }
      : skipToken,
  );

  if (stored === undefined) {
    return usedBy;
  }
  return dependents?.flatMap((node) =>
    node.type === "action" ? [{ id: node.id, name: node.data.name }] : [],
  );
}
