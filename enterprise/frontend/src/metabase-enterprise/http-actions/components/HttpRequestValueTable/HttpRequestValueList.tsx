import { useMemo, useState } from "react";

import { Link } from "metabase/common/components/Link";
import { PageContainer } from "metabase/common/data-studio/components/PageContainer";
import { usePageTitle } from "metabase/hooks/use-page-title";
import { Button, Icon, type TreeTableColumnDef } from "metabase/ui";

import { DataActionsHeader } from "../DataActionsTabs";
import { HttpListTable } from "../HttpListTable";

import { HttpRequestValueDeleteModal } from "./HttpRequestValueDeleteModal";
import { getActionsColumn, getRowUrl } from "./columns";
import {
  type HttpRequestValueKind,
  type HttpRequestValueRow,
  type StoredHttpRequestValue,
  type UnsetHttpRequestValue,
  getHttpRequestValueCopy,
  getHttpRequestValueRows,
  getHttpRequestValueUrls,
} from "./utils";

type HttpRequestValueListProps<Stored extends StoredHttpRequestValue> = {
  kind: HttpRequestValueKind;
  items: (Stored | UnsetHttpRequestValue)[] | undefined;
  isLoading: boolean;
  error: unknown;
  /** Every column but the row actions, which follow them. */
  columns: TreeTableColumnDef<HttpRequestValueRow<Stored>>[];
  onDelete: (stored: Stored) => Promise<unknown>;
  /** What the menu item that sets a name that isn't set reads instead of Set value, for a name it gives a label. */
  getSetValueLabel?: (name: string) => string | undefined;
};

/**
 * The list page of the secrets or the variables: the stored ones and the names that actions use without them. A row
 * opens a stored value's page, or the page that sets a name, and its menu deletes a stored value. They're set per
 * instance and never synced, so they stay editable under a read-only remote sync: an action imported from git waits for
 * this instance's values.
 */
export function HttpRequestValueList<Stored extends StoredHttpRequestValue>({
  kind,
  items,
  isLoading,
  error,
  columns,
  onDelete,
  getSetValueLabel,
}: HttpRequestValueListProps<Stored>) {
  const copy = getHttpRequestValueCopy(kind);
  usePageTitle(copy.pageTitle);
  const [deleting, setDeleting] = useState<Stored>();
  const rows = useMemo(() => getHttpRequestValueRows(items ?? []), [items]);
  const allColumns = useMemo(
    () => [
      ...columns,
      getActionsColumn<Stored>(kind, setDeleting, getSetValueLabel),
    ],
    [kind, columns, getSetValueLabel],
  );

  return (
    <PageContainer data-testid={copy.testId} gap={0}>
      <DataActionsHeader />
      <HttpListTable
        rows={rows}
        columns={allColumns}
        isLoading={isLoading}
        error={error}
        emptyMessage={copy.emptyMessage}
        notFoundMessage={copy.notFoundMessage}
        toolbar={
          <Button
            component={Link}
            to={getHttpRequestValueUrls(kind).create()}
            leftSection={<Icon name="add" />}
          >
            {copy.newLabel}
          </Button>
        }
        getRowUrl={(row) => getRowUrl(kind, row)}
      />
      {deleting !== undefined && (
        <HttpRequestValueDeleteModal
          kind={kind}
          stored={deleting}
          onDelete={onDelete}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </PageContainer>
  );
}
