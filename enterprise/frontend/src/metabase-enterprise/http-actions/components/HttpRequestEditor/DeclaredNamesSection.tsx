import type { ReactNode } from "react";
import { t } from "ttag";

import { ActionIcon, Badge, Flex, Group, Icon, Text } from "metabase/ui";

import { getDeclaredNames } from "../../hooks/use-http-request-form";
import { getUrlWithoutScheme } from "../../utils";
import { ErrorList, FormSection, useHttpActionField } from "../HttpActionForm";
import { HttpRequestValueStatusBadge } from "../HttpRequestValueTable";

type DeclaredNamesSectionProps = {
  /** The Formik path of the names the action declares, where their errors are too. */
  name: string;
  label: string;
  description: ReactNode;
  emptyMessage: string;
  /** The names its placeholders use. */
  usedNames: string[];
  /** The names that have a value on this instance; undefined while they load. */
  setNames: ReadonlySet<string> | undefined;
  /** What a name falls back to while it isn't set, by name. */
  defaults?: Readonly<Record<string, string>>;
};

export function DeclaredNamesSection({
  name: fieldName,
  label,
  description,
  emptyMessage,
  usedNames,
  setNames,
  defaults,
}: DeclaredNamesSectionProps) {
  const {
    value: names = [],
    setValue: onChange,
    readOnly,
  } = useHttpActionField<string[]>(fieldName);
  const declaredNames = getDeclaredNames(names, usedNames);

  return (
    <FormSection label={label} description={description}>
      {declaredNames.length > 0 ? (
        <Flex component="ul" gap="sm" wrap="wrap" aria-label={label}>
          {declaredNames.map((name) => (
            <DeclaredNameChip
              key={name}
              name={name}
              isSet={setNames?.has(name)}
              defaultValue={defaults?.[name]}
              isUsed={usedNames.includes(name)}
              readOnly={readOnly}
              onRemove={() => onChange(names.filter((other) => other !== name))}
            />
          ))}
        </Flex>
      ) : (
        <Text c="text-secondary">{emptyMessage}</Text>
      )}
      <ErrorList prefix={fieldName} />
    </FormSection>
  );
}

type DeclaredNameChipProps = {
  name: string;
  isSet: boolean | undefined;
  /** What the name falls back to while it isn't set. */
  defaultValue: string | undefined;
  isUsed: boolean;
  readOnly: boolean;
  onRemove: () => void;
};

function DeclaredNameChip({
  name,
  isSet,
  defaultValue,
  isUsed,
  readOnly,
  onRemove,
}: DeclaredNameChipProps) {
  return (
    <Group
      component="li"
      aria-label={name}
      gap="xs"
      wrap="nowrap"
      px="sm"
      py="xs"
      bd="1px solid var(--mb-color-border-neutral)"
      bdrs="xl"
    >
      <Text fw="bold">{name}</Text>
      {isSet !== undefined && (
        <HttpRequestValueStatusBadge
          isSet={isSet}
          defaultLabel={
            defaultValue !== undefined
              ? t`Default: ${getUrlWithoutScheme(defaultValue)}`
              : undefined
          }
        />
      )}
      {!isUsed && (
        <Badge variant="light" color="neutral">
          {t`Not used`}
        </Badge>
      )}
      {!readOnly && !isUsed && (
        <ActionIcon
          size="sm"
          variant="subtle"
          aria-label={t`Remove ${name}`}
          onClick={onRemove}
        >
          <Icon name="close" />
        </ActionIcon>
      )}
    </Group>
  );
}
