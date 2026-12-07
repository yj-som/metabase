import { t } from "ttag";

import { LoadingAndErrorWrapper } from "metabase/common/components/LoadingAndErrorWrapper";
import { useParams } from "metabase/router";
import { Center } from "metabase/ui";
import { useGetHttpActionQuery } from "metabase-enterprise/api";
import type { WritebackActionId } from "metabase-types/api";

import { useHttpActionUsages } from "../../hooks/use-http-action-usages";
import { getTemplateRef } from "../../utils";

import { HttpProviderActionPage } from "./HttpProviderActionPage";
import { HttpRequestActionPage } from "./HttpRequestActionPage";

type NewHttpActionPageParams = {
  providerId?: string;
  templateId?: string;
  tab?: string;
};

/**
 * The page of a new HTTP action: from a template at `new/template/:providerId/:templateId/:tab?`, or blank at
 * `new/http/:tab?`.
 */
export function NewHttpActionPage() {
  const { providerId, templateId, tab } = useParams<NewHttpActionPageParams>();

  if (providerId !== undefined && templateId !== undefined) {
    const templateRef = getTemplateRef(providerId, templateId);
    return (
      <HttpProviderActionPage
        key={templateRef}
        action={undefined}
        templateRef={templateRef}
        apps={[]}
        tabSegment={tab}
      />
    );
  }
  return (
    <HttpRequestActionPage action={undefined} apps={[]} tabSegment={tab} />
  );
}

type SavedHttpActionPageProps = {
  actionId: WritebackActionId;
  /** The URL's `:tab` segment. */
  tab: string | undefined;
};

/** The page of the saved HTTP action with `actionId`. */
export function SavedHttpActionPage({
  actionId,
  tab,
}: SavedHttpActionPageProps) {
  const {
    currentData: action,
    isFetching,
    error,
  } = useGetHttpActionQuery({ id: actionId });
  const usagesQuery = useHttpActionUsages();
  const isLoading =
    (action === undefined && isFetching) || usagesQuery.isLoading;
  const loadingError = error ?? usagesQuery.error;

  if (isLoading || loadingError !== undefined) {
    return (
      <Center h="100%">
        <LoadingAndErrorWrapper loading={isLoading} error={loadingError} />
      </Center>
    );
  }

  const apps =
    action !== undefined
      ? (usagesQuery.usages.get(action.entity_id) ?? [])
      : [];

  // the endpoint serves every type of action, and the id may name one that isn't an HTTP action
  switch (action?.type) {
    case "http_action":
      return (
        <HttpRequestActionPage
          key={action.id}
          action={action}
          apps={apps}
          tabSegment={tab}
        />
      );
    case "http_action_provider":
      return (
        <HttpProviderActionPage
          key={action.id}
          action={action}
          templateRef={action.http_action_provider.template}
          apps={apps}
          tabSegment={tab}
        />
      );
    default:
      return (
        <Center h="100%">
          <LoadingAndErrorWrapper error={t`HTTP action not found.`} />
        </Center>
      );
  }
}
