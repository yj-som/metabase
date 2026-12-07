import { useFormikContext } from "formik";
import { useMemo } from "react";
import { t } from "ttag";

import { ListEmptyState } from "metabase/common/components/ListEmptyState";
import { Card, Stack } from "metabase/ui";
import type { HttpActionParameter } from "metabase-types/api";

import {
  type HttpRequestFormValues,
  getParameterItems,
} from "../../hooks/use-http-request-form";
import { ErrorList, FormSection } from "../HttpActionForm";
import type { HttpActionParameterFields } from "../HttpParameterInputs";

import { HttpParameterCard } from "./HttpParameterCard";
import { updateHttpActionParameter } from "./utils";

const PARAMETERS_KEY = "http_action.parameters";

/**
 * The parameters of the `http_action` of the form it's in, those its placeholders add included. Changing one writes
 * them all to the values, so an added one stays as it's changed.
 */
export function HttpParametersEditor() {
  const { values, setFieldValue } = useFormikContext<HttpRequestFormValues>();
  const items = useMemo(() => getParameterItems(values), [values]);
  const setParameters = (
    update: (parameters: HttpActionParameter[]) => HttpActionParameter[],
  ) =>
    setFieldValue(
      PARAMETERS_KEY,
      update(items.map(({ parameter }) => parameter)),
    );

  const handleChange = (
    index: number,
    changes: Partial<HttpActionParameterFields>,
  ) =>
    setParameters((parameters) =>
      parameters.map((parameter, i) =>
        i === index ? updateHttpActionParameter(parameter, changes) : parameter,
      ),
    );

  const handleRemove = (index: number) =>
    setParameters((parameters) => parameters.filter((_p, i) => i !== index));

  return (
    <FormSection
      label={t`Parameters`}
      description={t`What the app passes to the action, one per {{params.name}} placeholder in the request. A placeholder that names no parameter adds one.`}
    >
      <ErrorList prefix={PARAMETERS_KEY} withRows={false} />
      {items.length > 0 ? (
        <Stack gap="md">
          {items.map((item, index) => (
            <HttpParameterCard
              key={item.parameter.slug}
              item={item}
              errorKey={`${PARAMETERS_KEY}[${index}]`}
              onChange={(changes) => handleChange(index, changes)}
              onRemove={() => handleRemove(index)}
            />
          ))}
        </Stack>
      ) : (
        <Card p={0} shadow="none" withBorder>
          <ListEmptyState
            label={t`The request has no {{params.name}} placeholders.`}
          />
        </Card>
      )}
    </FormSection>
  );
}
