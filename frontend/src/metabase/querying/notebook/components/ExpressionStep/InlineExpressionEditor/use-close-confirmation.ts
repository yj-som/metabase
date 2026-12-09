import { useCallback, useState } from "react";

import { useCloseModal } from "../../../../components/expressions/Editor/CloseModal";

/**
 * Asks before a changed draft is lost: on Escape, on a switch to another custom column,
 * and on a click on another control of the page.
 */
export function useCloseConfirmation({
  isDirty,
  onCancel,
  onKeepEditing,
}: {
  isDirty: boolean;
  onCancel: () => void;
  onKeepEditing: () => void;
}) {
  const [pendingClose, setPendingClose] = useState<{ action: () => void }>();
  const { showModal, closeModal } = useCloseModal({
    allowPopoverExit: !isDirty,
  });

  const requestClose = useCallback(
    (action: () => void) => {
      if (isDirty) {
        setPendingClose({ action });
      } else {
        action();
      }
    },
    [isDirty],
  );

  const keepEditing = () => {
    closeModal();
    setPendingClose(undefined);
    onKeepEditing();
  };

  const discard = () => {
    closeModal();
    setPendingClose(undefined);
    (pendingClose?.action ?? onCancel)();
  };

  return {
    isConfirming: showModal || pendingClose != null,
    requestClose,
    keepEditing,
    discard,
  };
}
