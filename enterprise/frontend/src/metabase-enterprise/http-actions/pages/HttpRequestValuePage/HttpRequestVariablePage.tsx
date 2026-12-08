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
  useCreateHttpRequestVariableMutation,
  useDeleteHttpRequestVariableMutation,
  useGetHttpRequestVariableQuery,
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
    <VariablePage key={variable.id} variable={variable} tab={params.tab} />
  );
}

/** The page that creates a variable, named after the `name` search parameter when there is one. */
export function NewHttpRequestVariablePage() {
  const [searchParams] = useSearchParams();
  return (
    <VariablePage
      variable={undefined}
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
  tab: string | undefined;
};

/**
 * The page of a variable of this instance, which requests read as `{{variables.name}}`, or of a new one. Saving a
 * variable with a default with an empty value deletes it, so that its actions use the default again.
 */
function VariablePage({ variable, initialName, tab }: VariablePageProps) {
  const [createVariable] = useCreateHttpRequestVariableMutation();
  const [updateVariable] = useUpdateHttpRequestVariableMutation();
  const [deleteVariable] = useDeleteHttpRequestVariableMutation();
  const validationSchema = useMemo(getValidationSchema, []);
  const defaultedValidationSchema = useMemo(getDefaultedValidationSchema, []);
  const defaultLabel =
    variable !== undefined ? getVariableDefaultLabel(variable) : undefined;
  const form: HttpRequestValueForm<
    HttpRequestVariableValues,
    StoredHttpRequestVariable
  > = {
    initialValues: getValues(variable, initialName),
    validationSchema:
      defaultLabel === undefined ? validationSchema : defaultedValidationSchema,
    submit: async ({ name, value }) => {
      if (variable === undefined) {
        return createVariable({ name, value }).unwrap();
      }
      if (value === "" && defaultLabel !== undefined) {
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
      <FormTextInput
        name="value"
        label={t`Value`}
        description={
          defaultLabel === undefined
            ? t`Admins can read it, and a request can send it to any host, so keep credentials in secrets.`
            : t`Admins can read it, and a request can send it to any host, so keep credentials in secrets. Leave it empty to use the default, ${defaultLabel}.`
        }
      />
    </HttpRequestValuePage>
  );
}
