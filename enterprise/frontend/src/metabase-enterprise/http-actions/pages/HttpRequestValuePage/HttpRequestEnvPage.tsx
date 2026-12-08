import { useMemo } from "react";
import { t } from "ttag";
import * as Yup from "yup";

import { skipToken } from "metabase/api";
import { LoadingAndErrorWrapper } from "metabase/common/components/LoadingAndErrorWrapper";
import { FormTextInput } from "metabase/forms";
import { useParams, useSearchParams } from "metabase/router";
import { Center } from "metabase/ui";
import * as Urls from "metabase/urls";
import * as Errors from "metabase/utils/errors";
import {
  useCreateHttpRequestEnvMutation,
  useDeleteHttpRequestEnvMutation,
  useGetHttpRequestEnvQuery,
  useUpdateHttpRequestEnvMutation,
} from "metabase-enterprise/api";
import type { StoredHttpRequestEnv } from "metabase-types/api";

import { getHttpRequestNameSchema } from "../../utils";

import {
  type HttpRequestValueForm,
  HttpRequestValuePage,
} from "./HttpRequestValuePage";

/** The page of the variable at `variables/:id`, on the tab of the optional `:tab` segment. */
export function HttpRequestEnvPage() {
  const params = useParams<{ id: string; tab?: string }>();
  const envId = Urls.extractEntityId(params.id);
  const {
    currentData: env,
    isFetching,
    error,
  } = useGetHttpRequestEnvQuery(envId ?? skipToken);

  if (env === undefined) {
    return (
      <Center h="100%">
        <LoadingAndErrorWrapper
          loading={isFetching}
          error={envId === undefined ? t`Variable not found.` : error}
        />
      </Center>
    );
  }
  return <EnvPage key={env.id} env={env} tab={params.tab} />;
}

/** The page that creates a variable, named after the `name` search parameter when there is one. */
export function NewHttpRequestEnvPage() {
  const [searchParams] = useSearchParams();
  return (
    <EnvPage
      env={undefined}
      initialName={searchParams.get("name") ?? ""}
      tab={undefined}
    />
  );
}

const getValidationSchema = () =>
  Yup.object({
    name: getHttpRequestNameSchema(),
    value: Yup.string().required(Errors.required),
  });

type HttpRequestEnvValues = Yup.InferType<
  ReturnType<typeof getValidationSchema>
>;

const getValues = (
  env: StoredHttpRequestEnv | undefined,
  initialName = "",
): HttpRequestEnvValues => ({
  name: env?.name ?? initialName,
  value: env?.value ?? "",
});

type EnvPageProps = {
  env: StoredHttpRequestEnv | undefined;
  initialName?: string;
  tab: string | undefined;
};

/** The page of a variable of this instance, which requests read as `{{env.name}}`, or of a new one. */
function EnvPage({ env, initialName, tab }: EnvPageProps) {
  const [createEnv] = useCreateHttpRequestEnvMutation();
  const [updateEnv] = useUpdateHttpRequestEnvMutation();
  const [deleteEnv] = useDeleteHttpRequestEnvMutation();
  const validationSchema = useMemo(getValidationSchema, []);
  const form: HttpRequestValueForm<HttpRequestEnvValues, StoredHttpRequestEnv> =
    {
      initialValues: getValues(env, initialName),
      validationSchema,
      submit: ({ name, value }) =>
        env === undefined
          ? createEnv({ name, value }).unwrap()
          : updateEnv({ id: env.id, name, value }).unwrap(),
      getValues: (saved) => getValues(saved),
    };

  return (
    <HttpRequestValuePage
      kind="env"
      stored={env}
      tabSegment={tab}
      form={form}
      onDelete={(stored) => deleteEnv(stored.id).unwrap()}
    >
      <FormTextInput
        name="value"
        label={t`Value`}
        description={t`Admins can read it, and a request can send it to any host, so keep credentials in secrets.`}
      />
    </HttpRequestValuePage>
  );
}
