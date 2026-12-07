import { type ComponentType, useMemo, useState } from "react";
import { t } from "ttag";

import { PageContainer } from "metabase/common/data-studio/components/PageContainer";
import { usePageTitle } from "metabase/hooks/use-page-title";
import { Button, Icon, type TreeTableColumnDef } from "metabase/ui";

import { ChangeConfirmModal } from "../ChangeConfirmModal";
import { DataActionsHeader } from "../DataActionsTabs";
import { HttpListTable } from "../HttpListTable";

import { type HttpRequestValueModalState, getActionsColumn } from "./columns";
import { useHttpRequestValueUsages } from "./use-http-request-value-usages";
import {
  type HttpRequestValueKind,
  type HttpRequestValueRow,
  type StoredHttpRequestValue,
  type UnsetHttpRequestValue,
  getHttpRequestValueCopy,
  getHttpRequestValueRows,
} from "./utils";

type HttpRequestValueListProps<Stored extends StoredHttpRequestValue> = {
  kind: HttpRequestValueKind;
  items: (Stored | UnsetHttpRequestValue)[] | undefined;
  isLoading: boolean;
  error: unknown;
  /** Every column but the row actions, which follow them. */
  columns: TreeTableColumnDef<HttpRequestValueRow<Stored>>[];
  /** The modal that edits `stored`, or creates a value named `initialName` without it. */
  Modal: ComponentType<{
    stored?: Stored;
    initialName?: string;
    onClose: () => void;
  }>;
  onDelete: (stored: Stored) => Promise<unknown>;
  /**
   * What the button that sets a name that isn't set reads instead of Set value, for a name it gives a label; the row
   * actions widen for it.
   */
  getSetValueLabel?: (name: string) => string | undefined;
};

/**
 * The list page of the secrets or the variables: the stored ones and the names that actions use without them, which it
 * creates, edits and deletes. They're set per instance and never synced, so they stay editable under a read-only remote
 * sync: an action imported from git waits for this instance's values.
 */
export function HttpRequestValueList<Stored extends StoredHttpRequestValue>({
  kind,
  items,
  isLoading,
  error,
  columns,
  Modal,
  onDelete,
  getSetValueLabel,
}: HttpRequestValueListProps<Stored>) {
  const copy = getHttpRequestValueCopy(kind);
  usePageTitle(copy.pageTitle);
  const [modal, setModal] = useState<HttpRequestValueModalState<Stored>>();
  const rows = useMemo(() => getHttpRequestValueRows(items ?? []), [items]);
  const allColumns = useMemo(
    () => [...columns, getActionsColumn(setModal, getSetValueLabel)],
    [columns, getSetValueLabel],
  );
  const closeModal = () => setModal(undefined);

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
            leftSection={<Icon name="add" />}
            onClick={() => setModal({ type: "create", name: "" })}
          >
            {copy.newLabel}
          </Button>
        }
      />
      {modal?.type === "create" && (
        <Modal initialName={modal.name} onClose={closeModal} />
      )}
      {modal?.type === "edit" && (
        <Modal stored={modal.stored} onClose={closeModal} />
      )}
      {modal?.type === "delete" && (
        <HttpRequestValueDeleteModal
          kind={kind}
          stored={modal.stored}
          onDelete={onDelete}
          onClose={closeModal}
        />
      )}
    </PageContainer>
  );
}

type HttpRequestValueDeleteModalProps<Stored extends StoredHttpRequestValue> = {
  kind: HttpRequestValueKind;
  stored: Stored;
  onDelete: (stored: Stored) => Promise<unknown>;
  onClose: () => void;
};

function HttpRequestValueDeleteModal<Stored extends StoredHttpRequestValue>({
  kind,
  stored,
  onDelete,
  onClose,
}: HttpRequestValueDeleteModalProps<Stored>) {
  const usages = useHttpRequestValueUsages(kind, { stored });

  return (
    <ChangeConfirmModal
      title={t`Delete ${stored.name}?`}
      affected={
        usages === undefined
          ? undefined
          : {
              label: t`These actions use it and will see it as not set:`,
              items: usages,
            }
      }
      message={
        usages === undefined || usages.length > 0
          ? t`This can't be undone.`
          : t`No action uses it. This can't be undone.`
      }
      confirmButtonText={t`Delete`}
      successMessage={t`${stored.name} deleted`}
      onConfirm={() => onDelete(stored)}
      onClose={onClose}
    />
  );
}
