import { t } from "ttag";

import { Link } from "metabase/common/components/Link";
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

import {
  type HttpRequestValueKind,
  type HttpRequestValueRow,
  getHttpRequestValueCopy,
  getHttpRequestValueUrls,
} from "./utils";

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

/**
 * The page a row opens: a stored value's own, or the one that creates a value of a name that isn't set. A name that
 * clashes with a stored one has none, as names are unique ignoring case and it can't be created.
 */
export function getRowUrl<Stored extends { id: number }>(
  kind: HttpRequestValueKind,
  { name, stored, caseClashName }: HttpRequestValueRow<Stored>,
): string | undefined {
  const urls = getHttpRequestValueUrls(kind);
  if (stored !== undefined) {
    return urls.page(stored.id);
  }
  return caseClashName === undefined ? urls.create(name) : undefined;
}

export function getActionsColumn<Stored extends { id: number }>(
  kind: HttpRequestValueKind,
  onDelete: (stored: Stored) => void,
  getSetValueLabel?: (name: string) => string | undefined,
): TreeTableColumnDef<HttpRequestValueRow<Stored>> {
  return getRowMenuColumn((row) => {
    const { stored } = row;
    if (stored !== undefined) {
      return (
        <>
          <Menu.Item
            component={Link}
            to={getHttpRequestValueUrls(kind).page(stored.id)}
            leftSection={<FixedSizeIcon name="pencil" />}
          >
            {t`Edit`}
          </Menu.Item>
          <Menu.Item
            leftSection={<FixedSizeIcon name="trash" />}
            onClick={() => onDelete(stored)}
          >
            {t`Delete`}
          </Menu.Item>
        </>
      );
    }
    const url = getRowUrl(kind, row);
    return url === undefined ? undefined : (
      <Menu.Item
        component={Link}
        to={url}
        leftSection={<FixedSizeIcon name="add" />}
      >
        {getSetValueLabel?.(row.name) ?? t`Set value`}
      </Menu.Item>
    );
  });
}
