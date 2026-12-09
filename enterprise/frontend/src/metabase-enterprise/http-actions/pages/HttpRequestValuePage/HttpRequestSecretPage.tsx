import { t } from "ttag";

import { skipToken } from "metabase/api";
import { LoadingAndErrorWrapper } from "metabase/common/components/LoadingAndErrorWrapper";
import { useParams, useSearchParams } from "metabase/router";
import { Center } from "metabase/ui";
import * as Urls from "metabase/urls";
import {
  useDeleteHttpRequestSecretMutation,
  useGetHttpRequestSecretQuery,
} from "metabase-enterprise/api";
import type { StoredHttpRequestSecret } from "metabase-types/api";

import {
  HttpRequestSecretFields,
  getStoredAllowedHosts,
  useHttpRequestSecretForm,
} from "../../components/HttpRequestSecretModal";

import { HttpRequestValuePage } from "./HttpRequestValuePage";

/** The page of the secret at `secrets/:id`, on the tab of the optional `:tab` segment. */
export function HttpRequestSecretPage() {
  const params = useParams<{ id: string; tab?: string }>();
  const secretId = Urls.extractEntityId(params.id);
  const {
    currentData: secret,
    isFetching,
    error,
  } = useGetHttpRequestSecretQuery(secretId ?? skipToken);

  if (secret === undefined) {
    return (
      <Center h="100%">
        <LoadingAndErrorWrapper
          loading={isFetching}
          error={secretId === undefined ? t`Secret not found.` : error}
        />
      </Center>
    );
  }
  return <SecretPage key={secret.id} secret={secret} tab={params.tab} />;
}

/** The page that creates a secret, named after the `name` search parameter when there is one. */
export function NewHttpRequestSecretPage() {
  const [searchParams] = useSearchParams();
  return (
    <SecretPage
      secret={undefined}
      initialName={searchParams.get("name") ?? ""}
      tab={undefined}
    />
  );
}

type SecretPageProps = {
  secret: StoredHttpRequestSecret | undefined;
  initialName?: string;
  tab: string | undefined;
};

function SecretPage({ secret, initialName, tab }: SecretPageProps) {
  const form = useHttpRequestSecretForm({ secret, initialName });
  const [deleteSecret] = useDeleteHttpRequestSecretMutation();

  return (
    <HttpRequestValuePage
      kind="secret"
      stored={secret}
      tabSegment={tab}
      form={form}
      onDelete={(stored) => deleteSecret(stored.id).unwrap()}
    >
      <HttpRequestSecretFields
        storedAllowedHosts={getStoredAllowedHosts(secret)}
      />
    </HttpRequestValuePage>
  );
}
