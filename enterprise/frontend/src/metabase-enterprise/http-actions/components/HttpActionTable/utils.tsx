import { match } from "ts-pattern";
import { c, t } from "ttag";

import {
  Ellipsified,
  type TreeNodeData,
  type TreeTableColumnDef,
} from "metabase/ui";
import type { ActionProvider, HttpAction } from "metabase-types/api";

import { findProviderTemplate, getUrlTemplateHost } from "../../utils";

type HttpActionLabels = {
  typeLabel: string;
  requestLabel: string;
};

export function getTypeAndRequestLabels(
  action: HttpAction,
  providers: ActionProvider[],
): HttpActionLabels {
  return match(action)
    .with({ type: "http_action" }, ({ http_action: { request } }) => ({
      typeLabel: t`HTTP request`,
      requestLabel: `${request.method} ${getUrlTemplateHost(request.url)}`,
    }))
    .with({ type: "http_action_provider" }, ({ http_action_provider }) => {
      const templateRef = http_action_provider.template;
      const found = findProviderTemplate(providers, templateRef);
      if (found === undefined) {
        return { typeLabel: templateRef, requestLabel: templateRef };
      }
      const { provider, template } = found;
      // The list doesn't resolve a template's request, so its name stands in for it.
      return {
        typeLabel: c(
          "{0} is a service such as GitHub, {1} the name of one of its HTTP request templates",
        ).t`${provider.name}: ${template.name}`,
        requestLabel: template.name,
      };
    })
    .exhaustive();
}

export function getNameColumn<
  TData extends TreeNodeData & { name: string },
>(): TreeTableColumnDef<TData> {
  return {
    id: "name",
    accessorKey: "name",
    header: t`Name`,
    minWidth: 160,
    cell: ({ row }) => <Ellipsified>{row.original.name}</Ellipsified>,
  };
}
