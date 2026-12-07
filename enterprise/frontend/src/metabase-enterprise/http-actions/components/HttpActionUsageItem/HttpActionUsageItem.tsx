import { t } from "ttag";

import { getGroupNameLocalized } from "metabase/common/utils/groups";
import { EntityListItem } from "metabase/data-studio/common/components/EntityList";
import * as Urls from "metabase/urls";
import {
  useGetDataAppGroupPermissionWarningsQuery,
  useGetDataAppGroupsQuery,
} from "metabase-enterprise/api";
import type {
  BaseEntityId,
  DataApp,
  DataAppGroup,
  DataAppGroupPermissionWarning,
} from "metabase-types/api";

type HttpActionUsageItemProps = {
  app: DataApp;
  actionEntityId: BaseEntityId;
};

/** A data app that lists the action, with the app's groups that can run the action and those that can't. */
export function HttpActionUsageItem({
  app,
  actionEntityId,
}: HttpActionUsageItemProps) {
  const { data: groups } = useGetDataAppGroupsQuery(app.slug);
  const { data: warnings } = useGetDataAppGroupPermissionWarningsQuery(
    app.slug,
  );

  return (
    <EntityListItem
      name={app.name}
      icon="app"
      href={Urls.dataStudioDataApp(app.slug)}
      description={
        groups === undefined || warnings === undefined
          ? undefined
          : getGroupsDescription(groups, warnings, actionEntityId)
      }
    />
  );
}

function getGroupsDescription(
  groups: DataAppGroup[],
  warnings: DataAppGroupPermissionWarning[],
  actionEntityId: BaseEntityId,
): string {
  if (groups.length === 0) {
    return t`Only admins can open this app.`;
  }
  const deniedIds = new Set(
    warnings
      .filter(({ missing_actions }) =>
        missing_actions.some(({ entity_id }) => entity_id === actionEntityId),
      )
      .map(({ group_id }) => group_id),
  );
  const canRun = groups.filter(({ id }) => !deniedIds.has(id));
  const cannotRun = groups.filter(({ id }) => deniedIds.has(id));
  const names = (list: DataAppGroup[]) =>
    list.map((group) => getGroupNameLocalized(group)).join(", ");

  return [
    canRun.length > 0 ? t`Can run: ${names(canRun)}` : undefined,
    cannotRun.length > 0 ? t`Can't run: ${names(cannotRun)}` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}
