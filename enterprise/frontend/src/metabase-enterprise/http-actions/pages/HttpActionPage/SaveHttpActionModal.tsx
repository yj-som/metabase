import { t } from "ttag";

import { ActionFolderField } from "metabase/data-studio/actions/components/ActionFolderField";
import {
  Form,
  FormErrorMessage,
  FormProvider,
  FormSubmitButton,
} from "metabase/forms";
import { Box, Button, Group, Modal, Stack } from "metabase/ui";
import type { CollectionId } from "metabase-types/api";

type SaveHttpActionValues = {
  collection_id: CollectionId | null;
};

const INITIAL_VALUES: SaveHttpActionValues = { collection_id: null };

type SaveHttpActionModalProps = {
  /** Creates the action in the folder, `null` for the Data actions root. */
  onSave: (collectionId: CollectionId | null) => Promise<void>;
  onClose: () => void;
};

/** Asks for the folder of a new HTTP action, which decides who can run it. */
export function SaveHttpActionModal({
  onSave,
  onClose,
}: SaveHttpActionModalProps) {
  return (
    <Modal title={t`Save your action`} opened onClose={onClose}>
      <FormProvider
        initialValues={INITIAL_VALUES}
        onSubmit={({ collection_id }) => onSave(collection_id)}
      >
        <Form>
          <Stack gap="xl" mt="sm">
            <ActionFolderField name="collection_id" />
            <Group>
              <Box flex={1}>
                <FormErrorMessage />
              </Box>
              <Button onClick={onClose}>{t`Back`}</Button>
              <FormSubmitButton label={t`Save`} variant="filled" />
            </Group>
          </Stack>
        </Form>
      </FormProvider>
    </Modal>
  );
}
