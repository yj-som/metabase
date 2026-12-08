import { msgid, ngettext, t } from "ttag";

import {
  Ellipsified,
  FixedSizeIcon,
  Group,
  Menu,
  Stack,
  Text,
  type TreeTableColumnDef,
} from "metabase/ui";

import { getRowMenuColumn } from "../HttpListTable";

import { useHttpRequestValueUsages } from "./use-http-request-value-usages";
import {
  type HttpRequestValueKind,
  type HttpRequestValueRow,
  getHttpRequestValueCopy,
} from "./utils";

export type HttpRequestValueModalState<Stored> =
  | { type: "create"; name: string }
  | { type: "edit"; stored: Stored }
  | { type: "delete"; stored: Stored };

export function getNameColumn<Stored>(
  kind: HttpRequestValueKind,
): TreeTableColumnDef<HttpRequestValueRow<Stored>> {
  return {
    id: "name",
    accessorKey: "name",
    header: t`Name`,
    minWidth: 200,
    cell: ({ row }) => {
      const { name, caseClashName } = row.original;
      return (
        <Stack gap={0} miw={0}>
          <Ellipsified lh="1rem">{name}</Ellipsified>
          {kind === "env" && (
            <Text size="sm" c="text-secondary">
              {t`Use it as {{env.${name}}}`}
            </Text>
          )}
          {caseClashName !== undefined && (
            // one line, since rows have a fixed height; the tooltip shows the whole message
            <Group gap="xs" wrap="nowrap">
              <FixedSizeIcon name="warning" c="feedback-warning" size={12} />
              <Ellipsified fz="sm" lh="sm" c="text-secondary">
                {getHttpRequestValueCopy(kind).getCaseClashMessage(
                  name,
                  caseClashName,
                )}
              </Ellipsified>
            </Group>
          )}
        </Stack>
      );
    },
  };
}

/** How many actions use each row; a stored row's come from the dependency graph, so callers need its feature. */
export function getUsedByColumn<Stored extends { id: number }>(
  kind: HttpRequestValueKind,
): TreeTableColumnDef<HttpRequestValueRow<Stored>> {
  return {
    id: "used-by",
    header: t`Used by`,
    minWidth: 100,
    cell: ({ row }) => <UsedByCount kind={kind} row={row.original} />,
  };
}

function UsedByCount({
  kind,
  row,
}: {
  kind: HttpRequestValueKind;
  row: HttpRequestValueRow<{ id: number }>;
}) {
  const count = useHttpRequestValueUsages(kind, row)?.length;
  return count === undefined
    ? null
    : ngettext(msgid`${count} action`, `${count} actions`, count);
}

export function getActionsColumn<Stored>(
  onOpenModal: (modal: HttpRequestValueModalState<Stored>) => void,
): TreeTableColumnDef<HttpRequestValueRow<Stored>> {
  return getRowMenuColumn(({ name, stored, caseClashName }) => {
    if (stored !== undefined) {
      return (
        <>
          <Menu.Item
            leftSection={<FixedSizeIcon name="pencil" />}
            onClick={() => onOpenModal({ type: "edit", stored })}
          >
            {t`Edit`}
          </Menu.Item>
          <Menu.Item
            leftSection={<FixedSizeIcon name="trash" />}
            onClick={() => onOpenModal({ type: "delete", stored })}
          >
            {t`Delete`}
          </Menu.Item>
        </>
      );
    }
    // names are unique ignoring case, so one that clashes with a stored name can't be created
    return caseClashName === undefined ? (
      <Menu.Item
        leftSection={<FixedSizeIcon name="add" />}
        onClick={() => onOpenModal({ type: "create", name })}
      >
        {t`Set value`}
      </Menu.Item>
    ) : undefined;
  });
}
