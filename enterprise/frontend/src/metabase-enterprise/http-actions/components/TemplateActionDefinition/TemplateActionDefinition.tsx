import { t } from "ttag";

import { Card, Group, Icon, Stack, Text } from "metabase/ui";
import { useListHttpRequestVariablesQuery } from "metabase-enterprise/api";
import type {
  ActionProvider,
  ActionProviderTemplate,
  HttpProviderAction,
} from "metabase-types/api";

import {
  getEffectiveFailureWhen,
  getProviderIconName,
  getTemplateSlots,
} from "../../utils";
import {
  ErrorList,
  FormSection,
  type HttpActionFormResolution,
  useFormReadOnly,
} from "../HttpActionForm";
import { FormParameterValueField } from "../HttpParameterInputs";
import { FailureConditionSummary } from "../HttpResponseEditor";

import { ResolvedRequestSection } from "./ResolvedRequestSection";
import { TemplateActionDetachSection } from "./TemplateActionDetach";
import { TemplateBindings, TemplateListSection } from "./TemplateBindings";
import { TemplateCacheSection } from "./TemplateCacheSection";
import { TemplateParameterOverrides } from "./TemplateParameterOverrides";
import {
  CACHE_KEY,
  CONFIG_KEY,
  PARAMETERS_KEY,
  SECRETS_KEY,
  TEMPLATE_KEY,
  VARIABLES_KEY,
} from "./utils";

type TemplateActionDefinitionProps = {
  provider: ActionProvider;
  template: ActionProviderTemplate;
  /** The saved action; undefined for a new one. */
  action: HttpProviderAction | undefined;
  resolution: HttpActionFormResolution;
  isDirty: boolean;
};

/**
 * The definition of an action of type `http_action_provider`, in the form of its values: its template, config,
 * bindings and narrowing, and the request they resolve to.
 */
export function TemplateActionDefinition({
  provider,
  template,
  action,
  resolution,
  isDirty,
}: TemplateActionDefinitionProps) {
  const readOnly = useFormReadOnly();
  const failureWhen = getEffectiveFailureWhen(
    template.request.body?.type,
    template.response.failure_when,
  );
  const templateCache = template.response.cache;
  const config = template.config ?? [];
  const parameters = template.parameters ?? [];
  const slots = getTemplateSlots(provider, template);
  const hasBindings = slots.secrets.length + slots.variables.length > 0;
  const isDetachable = action !== undefined && !readOnly;
  // a section with nothing in it isn't shown, so the resolved request lists its errors
  const placedErrorKeys = [
    "name",
    TEMPLATE_KEY,
    ...(config.length > 0 ? [CONFIG_KEY] : []),
    ...(hasBindings ? [SECRETS_KEY, VARIABLES_KEY] : []),
    ...(parameters.length > 0 ? [PARAMETERS_KEY] : []),
    ...(templateCache !== undefined ? [CACHE_KEY] : []),
  ];

  return (
    <Stack gap="2.5rem" data-testid="template-action-definition">
      <FormSection
        label={t`Template`}
        description={t`A template that this instance ships defines the request, the parameters and the response.`}
      >
        <TemplateCard provider={provider} template={template} />
        <ErrorList prefix={TEMPLATE_KEY} />
      </FormSection>
      {config.length > 0 && <TemplateConfigSection entries={config} />}
      {hasBindings && <TemplateBindings provider={provider} slots={slots} />}
      {parameters.length > 0 && (
        <TemplateParameterOverrides parameters={parameters} />
      )}
      <ResolvedRequestSection
        resolution={resolution}
        placedErrorKeys={placedErrorKeys}
        isDetachable={isDetachable}
      />
      {failureWhen.length > 0 && (
        <FormSection
          label={t`Failure when`}
          description={t`From the template, which the action can't change. A success status still fails when one of these matches.`}
        >
          <FailureConditionSummary conditions={failureWhen} />
        </FormSection>
      )}
      {templateCache !== undefined && (
        <TemplateCacheSection templateCache={templateCache} action={action} />
      )}
      {isDetachable && (
        <TemplateActionDetachSection
          action={action}
          resolution={resolution}
          isDirty={isDirty}
        />
      )}
    </Stack>
  );
}

type TemplateCardProps = {
  provider: ActionProvider;
  template: ActionProviderTemplate;
};

/** A template's provider, name and description. */
export function TemplateCard({ provider, template }: TemplateCardProps) {
  return (
    <Card withBorder>
      <Group gap="md" wrap="nowrap" align="flex-start">
        <Icon name={getProviderIconName(provider)} size={24} />
        <Stack gap="xs">
          <Text c="text-secondary">{provider.name}</Text>
          <Text fw="bold">{template.name}</Text>
          <Text>{template.description}</Text>
        </Stack>
      </Group>
    </Card>
  );
}

type TemplateConfigSectionProps = {
  entries: NonNullable<ActionProviderTemplate["config"]>;
};

function TemplateConfigSection({ entries }: TemplateConfigSectionProps) {
  const { data: variables } = useListHttpRequestVariablesQuery();
  const placeholderOptions = (variables ?? []).map(
    ({ name }) => `variables.${name}`,
  );

  return (
    <TemplateListSection
      label={t`Settings`}
      description={t`The action always uses these values; the app that runs it can't change them. Text can include a variable, written as {{variables.name}}. Numbers and dates can't.`}
      prefix={CONFIG_KEY}
      slugs={entries.map(({ slug }) => slug)}
    >
      {entries.map((entry) => (
        <FormParameterValueField
          key={entry.slug}
          name={`${CONFIG_KEY}.${entry.slug}`}
          parameter={entry}
          label={entry.name}
          description={entry.description ?? undefined}
          placeholder={
            entry.default !== undefined ? String(entry.default) : undefined
          }
          required={entry.required}
          placeholderOptions={placeholderOptions}
        />
      ))}
    </TemplateListSection>
  );
}
