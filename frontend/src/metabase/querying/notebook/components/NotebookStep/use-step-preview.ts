import { useCallback, useEffect, useMemo, useState } from "react";

import * as Lib from "metabase-lib";

import type { NotebookStepDraftPreview } from "../../types";

type DraftPreview = {
  query: Lib.Query;
  isApplied: boolean;
  hasOpenedPreview: boolean;
};

/**
 * The open state and the query of a step's preview.
 *
 * A draft preview replaces the step's own preview query. From then on, the open
 * preview follows each change of its query, without a Refresh button.
 */
export function useStepPreview(stepPreviewQuery: Lib.Query | null | undefined) {
  const [isOpen, setIsOpen] = useState(false);
  const [isFollowingQuery, setIsFollowingQuery] = useState(false);
  const [draft, setDraft] = useState<DraftPreview | null>(null);

  const open = useCallback(() => setIsOpen(true), []);

  const close = useCallback(() => {
    setIsOpen(false);
    setIsFollowingQuery(false);
    setDraft(null);
  }, []);

  const show = useCallback(
    (query: Lib.Query) => {
      setDraft((draft) => ({
        query,
        isApplied: false,
        hasOpenedPreview: draft?.hasOpenedPreview ?? !isOpen,
      }));
      setIsOpen(true);
      setIsFollowingQuery(true);
    },
    [isOpen],
  );

  const clear = useCallback(
    (appliedPreviewQuery?: Lib.Query | null) => {
      if (appliedPreviewQuery && isOpen) {
        setDraft({
          query: appliedPreviewQuery,
          isApplied: true,
          hasOpenedPreview: false,
        });
        setIsFollowingQuery(true);
      } else if (draft?.hasOpenedPreview) {
        close();
      } else {
        setDraft(null);
      }
    },
    [isOpen, draft, close],
  );

  useEffect(() => {
    const hasStepCaughtUp =
      draft?.isApplied &&
      stepPreviewQuery != null &&
      Lib.areQueriesEqual(
        Lib.toJsQuery(draft.query),
        Lib.toJsQuery(stepPreviewQuery),
      );
    if (hasStepCaughtUp) {
      setDraft(null);
    }
  }, [draft, stepPreviewQuery]);

  const draftPreview = useMemo<NotebookStepDraftPreview>(
    () => ({ show, clear }),
    [show, clear],
  );

  return {
    isOpen,
    isFollowingQuery,
    query: draft?.query ?? stepPreviewQuery ?? null,
    draftPreview,
    open,
    close,
  };
}
