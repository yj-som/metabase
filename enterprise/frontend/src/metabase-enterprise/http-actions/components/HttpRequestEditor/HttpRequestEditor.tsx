import { useFormikContext } from "formik";
import { useMemo } from "react";
import { c, t } from "ttag";
import _ from "underscore";

import { Link } from "metabase/common/components/Link";
import { Group, Select, Stack } from "metabase/ui";
import * as Urls from "metabase/urls";
import {
  useListHttpRequestSecretsQuery,
  useListHttpRequestVariablesQuery,
} from "metabase-enterprise/api";
import type {
  HttpRequestMethod,
  HttpRequestSecret,
  HttpRequestVariable,
} from "metabase-types/api";

import {
  DEFAULT_TIMEOUT_MS,
  type HttpRequestFormValues,
  MAX_TIMEOUT_MS,
  getParameterItems,
  scanRequestPlaceholders,
  setMethod,
} from "../../hooks/use-http-request-form";
import { NUMBER_INPUT_WIDTH, getPlaceholderOptions } from "../../utils";
import {
  AddRowButton,
  ErrorList,
  FormSection,
  NumberField,
  useFormReadOnly,
} from "../HttpActionForm";
import { getSetNames } from "../HttpRequestValueTable";

import { DeclaredNamesSection } from "./DeclaredNamesSection";
import { HttpRequestBodyEditor } from "./HttpRequestBodyEditor";
import { EMPTY_ROW, HttpRequestEntryList } from "./HttpRequestEntryList";
import { IdentitySection } from "./IdentitySection";
import { PlaceholderField } from "./PlaceholderInput";

const REQUEST_KEY = "http_action.request";
const QUERY_KEY = `${REQUEST_KEY}.query`;
const HEADERS_KEY = `${REQUEST_KEY}.headers`;

const HTTP_REQUEST_METHODS: HttpRequestMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
];

type HttpRequestEditorProps = {
  /** What each variable falls back to while it isn't set, by name, such as a template's API root. */
  variableDefaults?: Readonly<Record<string, string>>;
};

/** The request of the `http_action` of the form it's in, with the secrets and variables it declares. */
export function HttpRequestEditor({
  variableDefaults,
}: HttpRequestEditorProps) {
  const { values, setFieldValue } = useFormikContext<HttpRequestFormValues>();
  const { request, secrets, variables } = values.http_action;
  const readOnly = useFormReadOnly();
  const { data: secretList } = useListHttpRequestSecretsQuery();
  const { data: variableList } = useListHttpRequestVariablesQuery();
  const usedNames = useMemo(() => scanRequestPlaceholders(request), [request]);
  const parameterSlugs = useMemo(
    () => getParameterItems(values).map(({ parameter }) => parameter.slug),
    [values],
  );
  const placeholderOptions = useMemo(
    () =>
      getPlaceholderOptions({
        params: parameterSlugs,
        secrets: _.uniq([...(secrets ?? []), ...getNames(secretList)]),
        variables: _.uniq([...(variables ?? []), ...getNames(variableList)]),
      }),
    [parameterSlugs, secrets, variables, secretList, variableList],
  );

  return (
    <Stack gap="2.5rem" data-testid="http-request-editor">
      <FormSection
        label={t`Request`}
        description={t`Sent from the server, not the browser. The scheme and host must be literal or come from a variable.`}
      >
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <Select
            w="8rem"
            data={HTTP_REQUEST_METHODS}
            value={request.method}
            disabled={readOnly}
            allowDeselect={false}
            aria-label={t`Method`}
            onChange={(method) =>
              setFieldValue(REQUEST_KEY, setMethod(request, method))
            }
          />
          <PlaceholderField
            name={`${REQUEST_KEY}.url`}
            flex={1}
            placeholder="https://crm.example.com/deals/{{params.deal_id}}"
            placeholderOptions={placeholderOptions}
            aria-label={t`URL`}
          />
        </Group>
        <ErrorList prefix={`${REQUEST_KEY}.method`} />
      </FormSection>
      <FormSection
        label={t`Query parameters`}
        actions={
          <AddRowButton
            name={QUERY_KEY}
            row={EMPTY_ROW}
            label={t`Add query parameter`}
          />
        }
      >
        <HttpRequestEntryList
          name={QUERY_KEY}
          nameLabel={t`Query parameter name`}
          valueLabel={t`Query parameter value`}
          namePlaceholder="page"
          valuePlaceholder="{{params.page}}"
          emptyMessage={t`No query parameters`}
          placeholderOptions={placeholderOptions}
        />
      </FormSection>
      <FormSection
        label={t`Headers`}
        actions={
          <AddRowButton
            name={HEADERS_KEY}
            row={EMPTY_ROW}
            label={t`Add header`}
          />
        }
      >
        <HttpRequestEntryList
          name={HEADERS_KEY}
          nameLabel={t`Header name`}
          valueLabel={t`Header value`}
          namePlaceholder="Authorization"
          valuePlaceholder="Bearer {{secrets.api_token}}"
          emptyMessage={t`No headers`}
          placeholderOptions={placeholderOptions}
        />
      </FormSection>
      <HttpRequestBodyEditor
        request={request}
        placeholderOptions={placeholderOptions}
      />
      <FormSection
        label={t`Timeout`}
        description={t`How long to wait for the response, in milliseconds: 10,000 by default, up to 30,000.`}
      >
        <NumberField
          name={`${REQUEST_KEY}.timeout_ms`}
          maw={NUMBER_INPUT_WIDTH}
          placeholder={String(DEFAULT_TIMEOUT_MS)}
          min={1}
          max={MAX_TIMEOUT_MS}
          clampBehavior="strict"
          allowDecimal={false}
          aria-label={t`Timeout`}
        />
      </FormSection>
      <IdentitySection
        name={`${REQUEST_KEY}.sign_identity`}
        isOn={request.sign_identity ?? false}
      />
      <DeclaredNamesSection
        name="http_action.secrets"
        label={t`Secrets`}
        description={c(
          "{0} is a link to the Secrets tab that reads 'the Secrets tab'",
        )
          .jt`The secrets the request uses, as {{secrets.name}}. Their values are set on this instance, on ${(
          <Link
            key="secrets"
            to={Urls.dataStudioHttpActionSecrets()}
            variant="brand"
          >
            {t`the Secrets tab`}
          </Link>
        )}.`}
        emptyMessage={t`No secrets`}
        usedNames={usedNames.secrets}
        setNames={getSetNames(secretList)}
      />
      <DeclaredNamesSection
        name="http_action.variables"
        label={t`Variables`}
        description={c(
          "{0} is a link to the Variables tab that reads 'the Variables tab'",
        )
          .jt`The variables the request uses, as {{variables.name}}. Their values are set on this instance, on ${(
          <Link
            key="variables"
            to={Urls.dataStudioHttpActionVariables()}
            variant="brand"
          >
            {t`the Variables tab`}
          </Link>
        )}.`}
        emptyMessage={t`No variables`}
        usedNames={usedNames.variables}
        setNames={getSetNames(variableList)}
        defaults={variableDefaults}
      />
    </Stack>
  );
}

function getNames(items: (HttpRequestSecret | HttpRequestVariable)[] = []) {
  return items.map(({ name }) => name);
}
