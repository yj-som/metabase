import { useCallback, useMemo } from "react";
import { t } from "ttag";

import { Ellipsified, Text, type TreeTableColumnDef } from "metabase/ui";
import {
  useDeleteHttpRequestVariableMutation,
  useListHttpRequestVariablesQuery,
} from "metabase-enterprise/api";
import { hasPremiumFeature } from "metabase-enterprise/settings";
import type {
  HttpRequestVariable,
  StoredHttpRequestVariable,
} from "metabase-types/api";

import { getStatusColumn } from "../../components/HttpListTable";
import {
  HttpRequestValueList,
  type HttpRequestValueRow,
  HttpRequestValueStatusBadge,
  getNameColumn,
  getUsedByColumn,
} from "../../components/HttpRequestValueTable";
import { HttpRequestVariableModal } from "../../components/HttpRequestVariableModal";
import { getUrlWithoutScheme } from "../../utils";

export function HttpRequestVariableListPage() {
  const { data, isLoading, error } = useListHttpRequestVariablesQuery();
  const [deleteVariable] = useDeleteHttpRequestVariableMutation();
  const defaultLabels = useMemo(
    () => getVariableDefaultLabels(data ?? []),
    [data],
  );
  const columns = useMemo(() => getColumns(defaultLabels), [defaultLabels]);
  const getSetValueLabel = useCallback(
    (name: string) =>
      defaultLabels.has(name) ? t`Override default value` : undefined,
    [defaultLabels],
  );

  return (
    <HttpRequestValueList
      kind="variable"
      items={data}
      isLoading={isLoading}
      error={error}
      columns={columns}
      Modal={HttpRequestVariableModal}
      onDelete={(variable) => deleteVariable(variable.id).unwrap()}
      getSetValueLabel={getSetValueLabel}
    />
  );
}

/** The defaults that apply to each variable while it isn't set, as a label by name, for the ones that have them. */
function getVariableDefaultLabels(
  variables: HttpRequestVariable[],
): Map<string, string> {
  return new Map(
    variables.flatMap(({ name, defaults }): [string, string][] =>
      defaults === undefined
        ? []
        : [[name, defaults.map(getUrlWithoutScheme).join(", ")]],
    ),
  );
}

function getColumns(
  defaultLabels: Map<string, string>,
): TreeTableColumnDef<HttpRequestValueRow<StoredHttpRequestVariable>>[] {
  return [
    getNameColumn("variable"),
    {
      id: "value",
      accessorFn: (row) => row.stored?.value ?? "",
      header: t`Value`,
      minWidth: 200,
      cell: ({ row: { original } }) => {
        const defaultLabel = defaultLabels.get(original.name);
        if (original.stored !== undefined) {
          return <Ellipsified>{original.stored.value}</Ellipsified>;
        }
        return defaultLabel === undefined ? null : (
          <Text c="text-secondary">{t`Default: ${defaultLabel}`}</Text>
        );
      },
    },
    getStatusColumn(
      ({ name, stored }) => (
        <HttpRequestValueStatusBadge
          isSet={stored !== undefined}
          defaultLabel={defaultLabels.has(name) ? t`Default in use` : undefined}
        />
      ),
      100,
    ),
    ...(hasPremiumFeature("dependencies")
      ? [getUsedByColumn<StoredHttpRequestVariable>("variable")]
      : []),
  ];
}
