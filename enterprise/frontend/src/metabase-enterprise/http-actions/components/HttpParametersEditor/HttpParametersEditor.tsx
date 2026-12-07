import { useFormikContext } from "formik";
import { useMemo } from "react";
import { c, t } from "ttag";

import { Link } from "metabase/common/components/Link";
import { ListEmptyState } from "metabase/common/components/ListEmptyState";
import { Button, Card, Stack } from "metabase/ui";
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

type HttpParametersEditorProps = {
  /** The URL of the Definition tab, where the placeholders that add parameters are written. */
  definitionUrl: string;
};

/**
 * The parameters of the `http_action` of the form it's in, those its placeholders add included. Changing one writes
 * them all to the values, so an added one stays as it's changed.
 */
export function HttpParametersEditor({
  definitionUrl,
}: HttpParametersEditorProps) {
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
      description={c(
        "{0} is a link to the Definition tab that reads 'the request'",
      )
        .jt`What the app passes to the action, one per {{params.name}} placeholder in ${(
        <Link key="request" to={definitionUrl} variant="brand">
          {t`the request`}
        </Link>
      )}. A placeholder that names no parameter adds one.`}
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
            action={
              <Button component={Link} to={definitionUrl}>
                {t`Edit the request`}
              </Button>
            }
          />
        </Card>
      )}
    </FormSection>
  );
}
