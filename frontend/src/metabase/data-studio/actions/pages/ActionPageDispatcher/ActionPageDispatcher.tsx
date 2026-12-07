import { NotFound } from "metabase/common/components/ErrorPages";
import { LoadingAndErrorWrapper } from "metabase/common/components/LoadingAndErrorWrapper";
import { PLUGIN_DATA_APPS } from "metabase/plugins";
import { useParams } from "metabase/router";
import { Center } from "metabase/ui";
import { isHttpAction } from "metabase-types/guards";

import { useRouteDataStudioAction } from "../../hooks/use-route-action";
import { ActionDefinitionPage } from "../ActionDefinitionPage";

/**
 * The page of the action at `:actionId`, with an optional `:tab`: an HTTP action's page, from the data apps plugin,
 * or a query or implicit action's definition, which has no such tab.
 */
export function ActionPageDispatcher() {
  const { tab } = useParams<{ tab?: string }>();
  const { action, isLoading, error } = useRouteDataStudioAction();
  const HttpActionPage = PLUGIN_DATA_APPS.HttpActionPage;

  if (
    isLoading ||
    (error !== undefined && error !== null) ||
    action === undefined
  ) {
    return (
      <Center h="100%">
        <LoadingAndErrorWrapper loading={isLoading} error={error} />
      </Center>
    );
  }
  if (isHttpAction(action)) {
    return HttpActionPage === null ? (
      <NotFound />
    ) : (
      <HttpActionPage key={action.id} actionId={action.id} tab={tab} />
    );
  }
  return tab === undefined ? <ActionDefinitionPage /> : <NotFound />;
}
