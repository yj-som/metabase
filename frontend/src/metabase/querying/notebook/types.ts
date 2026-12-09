import type { OmniPickerItem } from "metabase/common/components/Pickers";
import type { ColorName } from "metabase/ui/colors/types";
import type * as Lib from "metabase-lib";
import type Question from "metabase-lib/v1/Question";

import type { NotebookDataPickerProps } from "./components/NotebookDataPicker";

export type NotebookStepType =
  | "data"
  | "join"
  | "expression"
  | "filter"
  | "summarize"
  | "aggregate"
  | "breakout"
  | "sort"
  | "limit";

type RevertFn = (
  query: Lib.Query,
  stageIndex: number,
  index?: number,
) => Lib.Query;

export interface NotebookStep {
  id: string;
  type: NotebookStepType;
  clauseType: Lib.ClauseType;
  stageIndex: number;
  itemIndex: number | null;
  question: Question;
  query: Lib.Query;
  valid: boolean;
  active: boolean;
  visible: boolean;
  testID: string;
  revert: RevertFn | null;
  actions: NotebookStepAction[];
  next: NotebookStep | null;
  previous: NotebookStep | null;
  previewQuery?: Lib.Query | null;
  allowPopoverWhenReadOnly?: boolean;
}

export interface NotebookStepAction {
  type: NotebookStepType;
  action: (args: { openStep: (id: string) => void }) => void;
}

export type NotebookDataPickerOptions = Pick<
  NotebookDataPickerProps,
  "shouldDisableItem"
> & {
  getItemTooltip?: (item: OmniPickerItem) => string | undefined;
};

/** Lets a step show the preview of a draft that is not applied to the question. */
export interface NotebookStepDraftPreview {
  show: (previewQuery: Lib.Query) => void;
  /**
   * Stops showing the draft. After a draft is applied, pass its preview query, so an open
   * preview keeps showing it until the step has the applied query.
   */
  clear: (appliedPreviewQuery?: Lib.Query | null) => void;
}

export interface NotebookStepProps {
  step: NotebookStep;
  query: Lib.Query;
  stageIndex: number;
  color: ColorName;
  isLastOpened: boolean;
  reportTimezone: string;
  readOnly?: boolean;
  draftPreview?: NotebookStepDraftPreview;
  /** An element below the step row, for content such as an editor that spans the step's width */
  footerContainer?: HTMLElement | null;
  updateQuery: (query: Lib.Query) => Promise<void>;
}

export interface NotebookStepHeaderProps {
  step: NotebookStep;
  title: string;
  color: ColorName;
  canRevert: boolean;
  onRevert?: () => void;
}

export type OpenSteps = Record<NotebookStep["id"], boolean>;
