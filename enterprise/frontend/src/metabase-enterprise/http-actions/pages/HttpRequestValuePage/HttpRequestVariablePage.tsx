import { useFormikContext } from "formik";
import { useCallback, useMemo } from "react";
import { t } from "ttag";
import * as Yup from "yup";

import { skipToken } from "metabase/api";
import { LoadingAndErrorWrapper } from "metabase/common/components/LoadingAndErrorWrapper";
import { FormTextInput } from "metabase/forms";
import { useParams, useSearchParams } from "metabase/router";
import { Center, Stack, Text } from "metabase/ui";
import * as Urls from "metabase/urls";
import * as Errors from "metabase/utils/errors";
import {
  useCreateHttpRequestVariableMutation,
  useDeleteHttpRequestVariableMutation,
  useGetHttpRequestVariableQuery,
  useListHttpRequestVariablesQuery,
  useUpdateHttpRequestVariableMutation,
} from "metabase-enterprise/api";
import type { StoredHttpRequestVariable } from "metabase-types/api";

import { getHttpRequestNameSchema, getVariableDefaultLabel } from "../../utils";

import {
  type HttpRequestValueForm,
  HttpRequestValuePage,
} from "./HttpRequestValuePage";

/** The page of the variable at `variables/:id`, on the tab of the optional `:tab` segment. */
export function HttpRequestVariablePage() {
  const params = useParams<{ id: string; tab?: string }>();
  const variableId = Urls.extractEntityId(params.id);
  const {
    currentData: variable,
    isFetching,
    error,
  } = useGetHttpRequestVariableQuery(variableId ?? skipToken);
  const getDefaults = useCallback(() => variable?.defaults, [variable]);

  if (variable === undefined) {
    return (
      <Center h="100%">
        <LoadingAndErrorWrapper
          loading={isFetching}
          error={variableId === undefined ? t`Variable not found.` : error}
        />
      </Center>
    );
  }
  return (
    <VariablePage
      key={variable.id}
      variable={variable}
      getDefaults={getDefaults}
      tab={params.tab}
    />
  );
}

/** The page that creates a variable, named after the `name` search parameter when there is one. */
export function NewHttpRequestVariablePage() {
  const [searchParams] = useSearchParams();
  const {
    data: variables,
    isLoading,
    error,
  } = useListHttpRequestVariablesQuery();
  const getDefaults = useCallback(
    (name: string) => variables?.find((item) => item.name === name)?.defaults,
    [variables],
  );

  if (variables === undefined) {
    return (
      <Center h="100%">
        <LoadingAndErrorWrapper loading={isLoading} error={error} />
      </Center>
    );
  }
  return (
    <VariablePage
      variable={undefined}
      initialName={searchParams.get("name") ?? ""}
      getDefaults={getDefaults}
      tab={undefined}
    />
  );
}

const getValidationSchema = () =>
  Yup.object({
    name: getHttpRequestNameSchema(),
    value: Yup.string().required(Errors.required),
  });

// an empty value goes back to the default
const getDefaultedValidationSchema = () =>
  getValidationSchema().shape({ value: Yup.string().default("") });

type HttpRequestVariableValues = Yup.InferType<
  ReturnType<typeof getValidationSchema>
>;

const getValues = (
  variable: StoredHttpRequestVariable | undefined,
  initialName = "",
): HttpRequestVariableValues => ({
  name: variable?.name ?? initialName,
  value: variable?.value ?? "",
});

type VariablePageProps = {
  variable: StoredHttpRequestVariable | undefined;
  initialName?: string;
  /** The defaults that the actions using a variable named `name` fall back to while it isn't set, if they have any. */
  getDefaults: (name: string) => string[] | undefined;
  tab: string | undefined;
};

/**
 * The page of a variable of this instance, which requests read as `{{variables.name}}`, or of a new one. An empty
 * value keeps a variable with a default unset: saving deletes it, so that its actions use the default again, and
 * creates nothing.
 */
function VariablePage({
  variable,
  initialName,
  getDefaults,
  tab,
}: VariablePageProps) {
  const [createVariable] = useCreateHttpRequestVariableMutation();
  const [updateVariable] = useUpdateHttpRequestVariableMutation();
  const [deleteVariable] = useDeleteHttpRequestVariableMutation();
  const validationSchema = useMemo(getValidationSchema, []);
  const defaultedValidationSchema = useMemo(getDefaultedValidationSchema, []);
  const getSchema = useCallback(
    ({ name }: HttpRequestVariableValues) =>
      getDefaults(name) === undefined
        ? validationSchema
        : defaultedValidationSchema,
    [getDefaults, validationSchema, defaultedValidationSchema],
  );
  const form: HttpRequestValueForm<
    HttpRequestVariableValues,
    StoredHttpRequestVariable
  > = {
    initialValues: getValues(variable, initialName),
    validationSchema: getSchema,
    submit: async ({ name, value }) => {
      const keepsDefault = value === "" && getDefaults(name) !== undefined;
      if (variable === undefined) {
        return keepsDefault
          ? undefined
          : createVariable({ name, value }).unwrap();
      }
      if (keepsDefault) {
        await deleteVariable(variable.id).unwrap();
        return undefined;
      }
      return updateVariable({ id: variable.id, name, value }).unwrap();
    },
    getValues: (saved) => getValues(saved),
  };

  return (
    <HttpRequestValuePage
      kind="variable"
      stored={variable}
      tabSegment={tab}
      form={form}
      onDelete={(stored) => deleteVariable(stored.id).unwrap()}
    >
      <VariableValueInput getDefaults={getDefaults} />
    </HttpRequestValuePage>
  );
}

function VariableValueInput({
  getDefaults,
}: Pick<VariablePageProps, "getDefaults">) {
  const { values } = useFormikContext<HttpRequestVariableValues>();
  const defaults = getDefaults(values.name);
  const defaultLabel =
    defaults !== undefined ? getVariableDefaultLabel({ defaults }) : undefined;

  return (
    <FormTextInput
      name="value"
      label={t`Value`}
      placeholder={defaults?.join(", ")}
      description={
        defaultLabel === undefined
          ? t`Admins can read it, and a request can send it to any host, so keep credentials in secrets.`
          : t`Admins can read it, and a request can send it to any host, so keep credentials in secrets. Leave it empty to use the default, ${defaultLabel}.`
      }
      // the same tree with and without the line, so typing doesn't remount the input
      inputContainer={(input) => (
        <Stack gap="xxs">
          {input}
          {defaultLabel !== undefined && values.value !== "" && (
            <Text size="sm" lh="sm">{t`Default: ${defaultLabel}`}</Text>
          )}
        </Stack>
      )}
    />
  );
}
