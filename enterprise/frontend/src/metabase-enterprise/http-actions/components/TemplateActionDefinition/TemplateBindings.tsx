import { type ReactNode, useState } from "react";
import { c, t } from "ttag";
import _ from "underscore";

import { Link } from "metabase/common/components/Link";
import { Box, Button, Group, Select, Stack, Text } from "metabase/ui";
import * as Urls from "metabase/urls";
import {
  useListHttpRequestSecretsQuery,
  useListHttpRequestVariablesQuery,
} from "metabase-enterprise/api";
import type {
  ActionProvider,
  ActionProviderSecretSlot,
  ActionProviderVariableSlot,
  HttpRequestVariable,
} from "metabase-types/api";

import { SHORT_INPUT_WIDTH, getUrlWithoutScheme } from "../../utils";
import { ErrorList, FormSection, useHttpActionField } from "../HttpActionForm";
import { HttpRequestSecretModal } from "../HttpRequestSecretModal";
import { HttpRequestValueStatusBadge } from "../HttpRequestValueTable";

import { SECRETS_KEY, VARIABLES_KEY } from "./utils";

type TemplateBindingsProps = {
  provider: ActionProvider;
  /** The slots of `provider` that the template's request uses. */
  slots: {
    secrets: ActionProviderSecretSlot[];
    variables: ActionProviderVariableSlot[];
  };
};

/**
 * The secret and variable slots a template uses, a row each that binds it to a name of this instance. The variables come
 * first, since they hold the roots of the template's URLs and the secrets go to those.
 */
export function TemplateBindings({
  provider,
  slots: { secrets: secretSlots, variables: variableSlots },
}: TemplateBindingsProps) {
  return (
    <FormSection
      label={t`Connection`}
      description={c(
        "{0} is the name of a service, such as Linear. {1} is a link to the Secrets tab that reads 'the Secrets tab'. {2} is a link to the Variables tab that reads 'the Variables tab'.",
      )
        .jt`What the action needs to call ${provider.name}. The values are kept on this instance, on ${(
        <Link
          key="secrets"
          to={Urls.dataStudioHttpActionSecrets()}
          variant="brand"
        >
          {t`the Secrets tab`}
        </Link>
      )} and ${(
        <Link
          key="variables"
          to={Urls.dataStudioHttpActionVariables()}
          variant="brand"
        >
          {t`the Variables tab`}
        </Link>
      )}.`}
    >
      <Stack gap="md">
        {variableSlots.map((slot) => (
          <VariableBinding key={slot.slot} slot={slot} />
        ))}
        {secretSlots.map((slot) => (
          <SecretBinding key={slot.slot} slot={slot} />
        ))}
      </Stack>
      <ItemErrors
        prefix={VARIABLES_KEY}
        slugs={variableSlots.map(({ slot }) => slot)}
      />
      <ItemErrors
        prefix={SECRETS_KEY}
        slugs={secretSlots.map(({ slot }) => slot)}
      />
    </FormSection>
  );
}

type ItemErrorsProps = {
  /** Where the errors are. */
  prefix: string;
  /** The items' keys under `prefix`: a slot's name, or an entry's or a parameter's slug. */
  slugs: string[];
  /** Whether an item shows the errors under its key, and not only the one at it. */
  showsNestedErrors?: boolean;
};

/** The errors at `prefix` and under it that no item shows. */
function ItemErrors({
  prefix,
  slugs,
  showsNestedErrors = false,
}: ItemErrorsProps) {
  const itemKeys = slugs.map((slug) => `${prefix}.${slug}`);
  return (
    <ErrorList
      prefix={prefix}
      fieldKeys={showsNestedErrors ? [] : itemKeys}
      except={showsNestedErrors ? itemKeys : []}
    />
  );
}

type TemplateListSectionProps = ItemErrorsProps & {
  label: string;
  description: ReactNode;
  children: ReactNode;
};

/** A section of a template's items, followed by the errors no item shows. */
export function TemplateListSection({
  prefix,
  slugs,
  showsNestedErrors,
  children,
  ...sectionProps
}: TemplateListSectionProps) {
  return (
    <FormSection {...sectionProps}>
      <Stack gap="md">{children}</Stack>
      <ItemErrors
        prefix={prefix}
        slugs={slugs}
        showsNestedErrors={showsNestedErrors}
      />
    </FormSection>
  );
}

function SecretBinding({ slot }: { slot: ActionProviderSecretSlot }) {
  const { data: secrets } = useListHttpRequestSecretsQuery();
  const binding = useBinding(SECRETS_KEY, slot);
  const [isCreating, setIsCreating] = useState(false);
  // undefined while the secrets load
  const isSet = secrets?.some(({ name, set }) => name === binding.name && set);

  return (
    <>
      <BindingSelect binding={binding} kind={t`Secret`} values={secrets}>
        {isSet !== undefined && <HttpRequestValueStatusBadge isSet={isSet} />}
        {!binding.readOnly && isSet === false && (
          <Button onClick={() => setIsCreating(true)}>
            {t`Create secret`}
          </Button>
        )}
      </BindingSelect>
      {isCreating && (
        <HttpRequestSecretModal
          initialName={binding.name}
          initialAllowedHosts={slot.allowed_hosts}
          onCreate={(secret) => binding.bind(secret.name)}
          onClose={() => setIsCreating(false)}
        />
      )}
    </>
  );
}

function VariableBinding({ slot }: { slot: ActionProviderVariableSlot }) {
  const { data: variables } = useListHttpRequestVariablesQuery();
  const binding = useBinding(VARIABLES_KEY, slot);

  return (
    <BindingSelect binding={binding} kind={t`Variable`} values={variables}>
      {variables !== undefined && (
        <VariableValueInUse
          slot={slot}
          variable={variables.find(({ name }) => name === binding.name)}
        />
      )}
    </BindingSelect>
  );
}

type Binding = ReturnType<typeof useBinding>;

/** The name `slot` reads, its own while the action binds it to none. */
function useBinding(
  prefix: string,
  slot: { slot: string; name: string; description: string },
) {
  const { value, setValue, error, readOnly } = useHttpActionField<string>(
    `${prefix}.${slot.slot}`,
    { keepBlank: true },
  );
  return {
    slot,
    name: value ?? slot.slot,
    error,
    readOnly,
    // a slot that reads its own name needs no binding
    bind: (name: string) => setValue(name === slot.slot ? undefined : name),
  };
}

type BindingSelectProps = {
  binding: Binding;
  /** What the slot reads, a secret or a variable, shown next to its name. */
  kind: string;
  /** This instance's secrets or variables; undefined while they load. */
  values: { name: string }[] | undefined;
  /** What shows next to the input, such as whether the picked name is set. */
  children: ReactNode;
};

/** Picks what a slot reads among this instance's secrets or variables, `values`, and the slot's own name. */
function BindingSelect({
  binding: { slot, name, error, readOnly, bind },
  kind,
  values = [],
  children,
}: BindingSelectProps) {
  return (
    <Select
      label={
        <>
          {slot.name}{" "}
          <Text component="span" c="text-secondary" fw="normal">
            {kind}
          </Text>
        </>
      }
      description={slot.description}
      data={_.uniq([slot.slot, name, ...values.map((value) => value.name)])}
      value={name}
      error={error}
      disabled={readOnly}
      allowDeselect={false}
      searchable
      // caps the input only, so that a long description takes the row's width
      inputContainer={(input) => (
        <Group gap="sm" wrap="nowrap">
          <Box w={SHORT_INPUT_WIDTH}>{input}</Box>
          {children}
        </Group>
      )}
      onChange={(next) => next !== null && bind(next)}
    />
  );
}

type VariableValueInUseProps = {
  slot: ActionProviderVariableSlot;
  /** The variable the slot reads; undefined for a name this instance doesn't know. */
  variable: HttpRequestVariable | undefined;
};

/**
 * Whether this instance sets the variable a slot reads, and the value it sends: the variable's, else the slot's
 * default, which applies whatever the binding. A value is shown without its scheme, as an API root reads most clearly.
 */
function VariableValueInUse({ slot, variable }: VariableValueInUseProps) {
  const value = variable?.set ? variable.value : slot.default;
  return (
    <HttpRequestValueStatusBadge
      isSet={variable?.set ?? false}
      defaultLabel={slot.default !== undefined ? t`Default in use` : undefined}
      value={value !== undefined ? getUrlWithoutScheme(value) : undefined}
    />
  );
}
