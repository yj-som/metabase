import type { HttpActionRowDecoration } from "metabase/plugins";
import type { HttpActionListItem } from "metabase-types/api";

import { HttpActionStatusBadge } from "../../components/HttpActionTable";
import { HTTP_ACTION_ICON_NAMES } from "../../utils";

/** How the Data actions tree shows an HTTP action: its type's icon, a badge when its status isn't OK, and no lock. */
export function useHttpActionRowDecorator(): (
  action: HttpActionListItem,
) => HttpActionRowDecoration {
  return decorateHttpActionRow;
}

function decorateHttpActionRow(
  action: HttpActionListItem,
): HttpActionRowDecoration {
  return {
    icon: HTTP_ACTION_ICON_NAMES[action.type],
    badge:
      action.status !== undefined && action.status.status !== "ok" ? (
        <HttpActionStatusBadge status={action.status} />
      ) : null,
    isLocked: false,
  };
}
