import { t } from "ttag";

import {
  Badge,
  Button,
  Group,
  Icon,
  Select,
  Switch,
  TagsInput,
  TextInput,
  Textarea,
} from "metabase/ui";
import { titleize } from "metabase/utils/formatting/strings";

import type { ParameterItem } from "../../hooks/use-http-request-form";
import { SHORT_INPUT_WIDTH } from "../../utils";
import { ErrorList, useFormErrors, useFormReadOnly } from "../HttpActionForm";
import {
  type HttpActionParameterFields,
  INLINE_INPUT_WRAPPER_ORDER,
  ParameterLimitInputs,
  ParameterValueField,
  getParameterLimits,
  getTextOrUndefined,
} from "../HttpParameterInputs";

import { ParameterCard } from "./ParameterCard";
import { getListItemTypeOptions, getParameterTypeOptions } from "./utils";

/** The fields that show their own errors; the card lists the parameter's other errors below them. */
const FIELDS_WITH_ERRORS = [
  "name",
  "description",
  "type",
  "values",
  "default",
  "min",
  "max",
  "max_length",
  "items.values",
  "items.min",
  "items.max",
  "items.max_length",
  "min_items",
  "max_items",
] as const;

type FieldWithError = (typeof FIELDS_WITH_ERRORS)[number];

type HttpParameterCardProps = {
  item: ParameterItem;
  /** The key of the parameter among the form's errors: `http_action.parameters[i]`. */
  errorKey: string;
  onChange: (changes: Partial<HttpActionParameterFields>) => void;
  onRemove: () => void;
};

export function HttpParameterCard({
  item: { parameter, isUsed },
  errorKey,
  onChange: update,
  onRemove,
}: HttpParameterCardProps) {
  const errors = useFormErrors();
  const readOnly = useFormReadOnly();
  const getFieldError = (field: FieldWithError) =>
    errors[`${errorKey}.${field}`];

  return (
    <ParameterCard
      parameter={parameter}
      status={
        !isUsed && (
          <Badge variant="light" color="warning">
            {t`Not used`}
          </Badge>
        )
      }
      action={
        !readOnly &&
        !isUsed && (
          <Button
            variant="subtle"
            size="compact-sm"
            color="negative"
            leftSection={<Icon name="trash" />}
            onClick={onRemove}
          >
            {t`Remove`}
          </Button>
        )
      }
    >
      <Group gap="md" align="flex-start">
        <TextInput
          w={SHORT_INPUT_WIDTH}
          inputWrapperOrder={INLINE_INPUT_WRAPPER_ORDER}
          label={t`Label`}
          description={t`What a form shows for it.`}
          error={getFieldError("name")}
          value={parameter.name ?? ""}
          placeholder={titleize(parameter.slug)}
          disabled={readOnly}
          onChange={(event) =>
            update({ name: getTextOrUndefined(event.target.value) })
          }
        />
        <Select
          w={SHORT_INPUT_WIDTH}
          inputWrapperOrder={INLINE_INPUT_WRAPPER_ORDER}
          label={t`Type`}
          error={getFieldError("type")}
          data={getParameterTypeOptions()}
          value={parameter.type}
          allowDeselect={false}
          disabled={readOnly}
          onChange={(type) => update({ type })}
        />
        {parameter.type === "enum" && (
          <TagsInput
            w={SHORT_INPUT_WIDTH}
            inputWrapperOrder={INLINE_INPUT_WRAPPER_ORDER}
            label={t`Values`}
            description={t`The values it can have.`}
            error={getFieldError("values")}
            value={parameter.values}
            disabled={readOnly}
            onChange={(values) => update({ values })}
          />
        )}
        {parameter.type === "list" && (
          <Select
            w={SHORT_INPUT_WIDTH}
            inputWrapperOrder={INLINE_INPUT_WRAPPER_ORDER}
            label={t`Item type`}
            data={getListItemTypeOptions()}
            value={parameter.items.type}
            allowDeselect={false}
            disabled={readOnly}
            onChange={(type) => update({ items: { type } })}
          />
        )}
        {parameter.type === "list" && parameter.items.type === "enum" && (
          <TagsInput
            w={SHORT_INPUT_WIDTH}
            inputWrapperOrder={INLINE_INPUT_WRAPPER_ORDER}
            label={t`Values`}
            description={t`The values each item can have.`}
            error={getFieldError("items.values")}
            value={parameter.items.values}
            disabled={readOnly}
            onChange={(values) => update({ items: { values } })}
          />
        )}
      </Group>
      <Textarea
        label={t`Description`}
        error={getFieldError("description")}
        value={parameter.description ?? ""}
        disabled={readOnly}
        onChange={(event) =>
          update({ description: getTextOrUndefined(event.target.value) })
        }
      />
      <Group gap="xl" align="flex-start">
        <Switch
          label={t`Required`}
          checked={parameter.required ?? false}
          disabled={readOnly}
          onChange={(event) =>
            update({ required: event.currentTarget.checked })
          }
        />
        <Switch
          label={t`Hidden`}
          description={t`The caller can't set it, so it always has its default.`}
          checked={parameter.hidden ?? false}
          disabled={readOnly}
          onChange={(event) => update({ hidden: event.currentTarget.checked })}
        />
      </Group>
      <Group gap="md" align="flex-start">
        <ParameterValueField
          parameter={parameter}
          value={parameter.default}
          label={t`Default`}
          placeholder={t`No default`}
          error={getFieldError("default")}
          readOnly={readOnly}
          isInline
          withEmptyListCheckbox={parameter.type === "list"}
          onChange={(value) => update({ default: value })}
        />
        {parameter.type === "list" && (
          <ParameterLimitInputs
            type={parameter.items.type}
            limits={getParameterLimits(parameter.items)}
            errorKey={`${errorKey}.items`}
            isInline
            onChange={(items) => update({ items })}
          />
        )}
        <ParameterLimitInputs
          type={parameter.type}
          limits={getParameterLimits(parameter)}
          errorKey={errorKey}
          isInline
          onChange={update}
        />
      </Group>
      <ErrorList
        prefix={errorKey}
        fieldKeys={FIELDS_WITH_ERRORS.map((field) => `${errorKey}.${field}`)}
      />
    </ParameterCard>
  );
}
