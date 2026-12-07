import { useCallback, useMemo } from "react";
import { t } from "ttag";

import { Ellipsified, Text, type TreeTableColumnDef } from "metabase/ui";
import {
  useDeleteHttpRequestEnvMutation,
  useListHttpRequestEnvsQuery,
} from "metabase-enterprise/api";
import { hasPremiumFeature } from "metabase-enterprise/settings";
import type { HttpRequestEnv, StoredHttpRequestEnv } from "metabase-types/api";

import { getStatusColumn } from "../../components/HttpListTable";
import { HttpRequestEnvModal } from "../../components/HttpRequestEnvModal";
import {
  HttpRequestValueList,
  type HttpRequestValueRow,
  HttpRequestValueStatusBadge,
  getNameColumn,
  getUsedByColumn,
} from "../../components/HttpRequestValueTable";
import { getUrlWithoutScheme } from "../../utils";

export function HttpRequestEnvListPage() {
  const { data, isLoading, error } = useListHttpRequestEnvsQuery();
  const [deleteEnv] = useDeleteHttpRequestEnvMutation();
  const defaultLabels = useMemo(() => getEnvDefaultLabels(data ?? []), [data]);
  const columns = useMemo(() => getColumns(defaultLabels), [defaultLabels]);
  const getSetValueLabel = useCallback(
    (name: string) =>
      defaultLabels.has(name) ? t`Override default value` : undefined,
    [defaultLabels],
  );

  return (
    <HttpRequestValueList
      kind="env"
      items={data}
      isLoading={isLoading}
      error={error}
      columns={columns}
      Modal={HttpRequestEnvModal}
      onDelete={(env) => deleteEnv(env.id).unwrap()}
      getSetValueLabel={getSetValueLabel}
    />
  );
}

/** The defaults that apply to each variable while it isn't set, as a label by name, for the ones that have them. */
function getEnvDefaultLabels(envs: HttpRequestEnv[]): Map<string, string> {
  return new Map(
    envs.flatMap(({ name, defaults }): [string, string][] =>
      defaults === undefined
        ? []
        : [[name, defaults.map(getUrlWithoutScheme).join(", ")]],
    ),
  );
}

function getColumns(
  defaultLabels: Map<string, string>,
): TreeTableColumnDef<HttpRequestValueRow<StoredHttpRequestEnv>>[] {
  return [
    getNameColumn("env"),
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
      ? [getUsedByColumn<StoredHttpRequestEnv>("env")]
      : []),
  ];
}
