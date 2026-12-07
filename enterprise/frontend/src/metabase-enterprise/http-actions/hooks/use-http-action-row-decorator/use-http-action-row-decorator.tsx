import { useCallback } from "react";

import { skipToken } from "metabase/api";
import { getUserIsAdmin } from "metabase/current-user";
import type { HttpActionRowDecoration } from "metabase/plugins";
import { useSelector } from "metabase/redux";
import { useListActionProvidersQuery } from "metabase-enterprise/api";
import type { ActionProvider, HttpActionListItem } from "metabase-types/api";

import { HttpActionStatusBadge } from "../../components/HttpActionTable";
import { getHttpActionIconName } from "../../utils";

const NO_PROVIDERS: ActionProvider[] = [];

/**
 * How the Data actions tree shows an HTTP action: the globe for a request, its provider's icon for a template action,
 * a badge when its status isn't OK, and no lock.
 */
export function useHttpActionRowDecorator(): (
  action: HttpActionListItem,
) => HttpActionRowDecoration {
  const isAdmin = useSelector(getUserIsAdmin);
  // only superusers read the templates, and only their tree lists HTTP actions
  const { data: providers = NO_PROVIDERS } = useListActionProvidersQuery(
    isAdmin ? undefined : skipToken,
  );

  return useCallback(
    (action) => ({
      icon: getHttpActionIconName(
        providers,
        action.type === "http_action_provider"
          ? action.http_action_provider?.template
          : undefined,
      ),
      badge:
        action.status !== undefined && action.status.status !== "ok" ? (
          <HttpActionStatusBadge status={action.status} />
        ) : null,
      isLocked: false,
    }),
    [providers],
  );
}
