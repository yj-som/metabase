import { t } from "ttag";

import FormCollectionPicker from "metabase/common/collections/containers/FormCollectionPicker";
import { Alert, Icon } from "metabase/ui";

import {
  ACTION_COLLECTION_NAMESPACES,
  ACTION_COLLECTION_PICKER_OPTIONS,
} from "../../constants";

type ActionFolderFieldProps = {
  /** The form field that holds the folder's collection ID, `null` for the Data actions root. */
  name: string;
};

/** The Data actions folder of a new action in a form, and who can run the action there. */
export function ActionFolderField({ name }: ActionFolderFieldProps) {
  return (
    <>
      <FormCollectionPicker
        name={name}
        title={t`Folder`}
        style={{ marginBottom: 0 }}
        collectionPickerModalProps={{
          namespaces: ACTION_COLLECTION_NAMESPACES,
          options: ACTION_COLLECTION_PICKER_OPTIONS,
        }}
      />
      <Alert variant="light" icon={<Icon name="info" />}>
        {t`Anyone who can view this folder can run this action.`}
      </Alert>
    </>
  );
}
