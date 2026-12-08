import { t } from "ttag";

import { skipToken } from "metabase/api";
import { useListNodeDependentsQuery } from "metabase-enterprise/api";
import { hasPremiumFeature } from "metabase-enterprise/settings";

import { ChangeConfirmModal } from "../ChangeConfirmModal";

import type { HttpRequestValueKind, StoredHttpRequestValue } from "./utils";

type HttpRequestValueDeleteModalProps<Stored extends StoredHttpRequestValue> = {
  kind: HttpRequestValueKind;
  stored: Stored;
  onDelete: (stored: Stored) => Promise<unknown>;
  /** Called once it's deleted, before `onClose`. */
  onDeleted?: () => void;
  onClose: () => void;
};

/**
 * Confirms deleting a stored secret or variable. It lists the actions that use it, its dependents in the dependency
 * graph, fetched as it opens so that they're current; without the dependencies feature it lists none.
 */
export function HttpRequestValueDeleteModal<
  Stored extends StoredHttpRequestValue,
>({
  kind,
  stored,
  onDelete,
  onDeleted,
  onClose,
}: HttpRequestValueDeleteModalProps<Stored>) {
  const { data: dependents } = useListNodeDependentsQuery(
    hasPremiumFeature("dependencies")
      ? {
          id: stored.id,
          type: `http-action-${kind}`,
          "dependent-types": ["action"],
        }
      : skipToken,
    { refetchOnMountOrArgChange: true },
  );
  const usages = dependents?.flatMap((node) =>
    node.type === "action" ? [{ id: node.id, name: node.data.name }] : [],
  );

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
      onSuccess={onDeleted}
      onClose={onClose}
    />
  );
}
