import { useId } from "react";
import { msgid, ngettext, t } from "ttag";

import { Link } from "metabase/common/components/Link";
import {
  Button,
  Ellipsified,
  FixedSizeIcon,
  Group,
  HoverCard,
  Menu,
  Stack,
  Text,
  type TreeTableColumnDef,
} from "metabase/ui";
import * as Urls from "metabase/urls";

import { getRowMenuColumn } from "../HttpListTable";

import { useHttpRequestValueUsages } from "./use-http-request-value-usages";
import {
  type HttpRequestValueKind,
  type HttpRequestValueRow,
  getHttpRequestValueCopy,
} from "./utils";

const ACTIONS_COLUMN_WIDTH = 120;
// fits a longer label that a page gives the Set value button, such as "Override default value", in wider fonts too
const WIDE_ACTIONS_COLUMN_WIDTH = 176;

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

/** The actions that use each row; a stored row's come from the dependency graph, so callers need its feature. */
export function getUsedByColumn<Stored extends { id: number }>(
  kind: HttpRequestValueKind,
): TreeTableColumnDef<HttpRequestValueRow<Stored>> {
  return {
    id: "used-by",
    header: t`Used by`,
    minWidth: 100,
    cell: ({ row }) => <UsedByActions kind={kind} row={row.original} />,
  };
}

type UsedByActionsProps = {
  kind: HttpRequestValueKind;
  row: HttpRequestValueRow<{ id: number }>;
};

function UsedByActions({ kind, row }: UsedByActionsProps) {
  const titleId = useId();
  const usedBy = useHttpRequestValueUsages(kind, row);
  if (usedBy === undefined) {
    return null;
  }

  const count = usedBy.length;
  const label = ngettext(msgid`${count} action`, `${count} actions`, count);

  if (count === 0) {
    return label;
  }

  return (
    <HoverCard position="bottom-start">
      <HoverCard.Target>
        <Text component="span" td="underline">
          {label}
        </Text>
      </HoverCard.Target>
      <HoverCard.Dropdown>
        <Stack gap="sm" p="md">
          <Text id={titleId} fw="bold">
            {t`Used by`}
          </Text>
          <Stack component="ul" gap="sm" aria-labelledby={titleId}>
            {usedBy.map((action) => (
              <li key={action.id}>
                <Link to={Urls.dataStudioHttpAction(action.id)} variant="brand">
                  {action.name}
                </Link>
              </li>
            ))}
          </Stack>
        </Stack>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}

export function getActionsColumn<Stored>(
  onOpenModal: (modal: HttpRequestValueModalState<Stored>) => void,
  getSetValueLabel?: (name: string) => string | undefined,
): TreeTableColumnDef<HttpRequestValueRow<Stored>> {
  return getRowMenuColumn(
    ({ stored }) =>
      stored === undefined ? undefined : (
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
      ),
    {
      width:
        getSetValueLabel === undefined
          ? ACTIONS_COLUMN_WIDTH
          : WIDE_ACTIONS_COLUMN_WIDTH,
      // names are unique ignoring case, so one that clashes with a stored name can't be created
      renderWithoutMenu: ({ name, caseClashName }) =>
        caseClashName === undefined ? (
          <Button
            size="compact-sm"
            ml="auto"
            onClick={() => onOpenModal({ type: "create", name })}
          >
            {getSetValueLabel?.(name) ?? t`Set value`}
          </Button>
        ) : null,
    },
  );
}
