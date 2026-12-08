import type { ReactNode } from "react";
import { t } from "ttag";

import { useMetadataToasts } from "metabase/common/hooks";
import {
  Form,
  FormErrorMessage,
  FormProvider,
  FormSubmitButton,
  type ValidationSchema,
} from "metabase/forms";
import { Button, Modal, Stack } from "metabase/ui";

import { HttpRequestNameInput } from "./HttpRequestNameInput";
import { type HttpRequestValueKind, getHttpRequestValueCopy } from "./utils";

type HttpRequestValueModalProps<Values extends { name: string }> = {
  kind: HttpRequestValueKind;
  initialValues: Values;
  validationSchema: ValidationSchema<Values>;
  /** Creates the value. A rejection keeps the modal open with its error. */
  onSubmit: (values: Values) => Promise<unknown>;
  onClose: () => void;
  /** The fields under the name. */
  children: ReactNode;
};

/** Creates a secret or a variable: its name, the fields its kind adds, and a toast once it's created. */
export function HttpRequestValueModal<Values extends { name: string }>({
  kind,
  initialValues,
  validationSchema,
  onSubmit,
  onClose,
  children,
}: HttpRequestValueModalProps<Values>) {
  const copy = getHttpRequestValueCopy(kind);
  const { sendSuccessToast } = useMetadataToasts();

  const handleSubmit = async (values: Values) => {
    await onSubmit(values);
    sendSuccessToast(copy.created);
    onClose();
  };

  return (
    <Modal title={copy.createTitle} opened onClose={onClose}>
      <FormProvider
        initialValues={initialValues}
        validationSchema={validationSchema}
        onSubmit={handleSubmit}
      >
        <Form>
          <Stack gap="lg" mt="sm">
            <HttpRequestNameInput kind={kind} isNew />
            {children}
          </Stack>
          <Modal.Footer>
            <FormErrorMessage flex={1} />
            <Button onClick={onClose}>{t`Cancel`}</Button>
            <FormSubmitButton label={t`Create`} variant="filled" />
          </Modal.Footer>
        </Form>
      </FormProvider>
    </Modal>
  );
}
