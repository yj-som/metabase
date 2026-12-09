jest.unmock("@uiw/react-codemirror");

import { completionStatus } from "@codemirror/autocomplete";
import { forEachDiagnostic } from "@codemirror/lint";
import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

import { createMockMetadata } from "__support__/metadata";
import { setupDatabaseEndpoints } from "__support__/server-mocks";
import {
  createMockQueryBuilderState,
  createMockState,
} from "__support__/state";
import { createMockEntitiesState } from "__support__/store";
import {
  act,
  renderWithProviders,
  screen,
  waitFor,
  within,
} from "__support__/ui";
import { AggregationPicker } from "metabase/querying/common/components/AggregationPicker";
import { FilterPicker } from "metabase/querying/filters/components/FilterPicker";
import { AggregateStep } from "metabase/querying/notebook/components/AggregateStep";
import { ExpressionStep } from "metabase/querying/notebook/components/ExpressionStep/ExpressionStep";
import { createMockNotebookStep } from "metabase/querying/notebook/test-utils";
import type { NotebookStepDraftPreview } from "metabase/querying/notebook/types";
import { Modal } from "metabase/ui";
import * as Lib from "metabase-lib";
import {
  SAMPLE_PROVIDER,
  createMetadataProvider,
} from "metabase-lib/test-helpers";
import type { Database } from "metabase-types/api";
import {
  COMMON_DATABASE_FEATURES,
  createMockCard,
} from "metabase-types/api/mocks";
import {
  ORDERS_ID,
  createOrdersTable,
  createPeopleTable,
  createProductsTable,
  createReviewsTable,
  createSampleDatabase,
} from "metabase-types/api/mocks/presets";

import {
  getEditorValue,
  getEditorView,
  pressKey,
  typeText,
  waitForCompletions,
  waitForHelpTextExample,
  waitForValidationDebounce,
} from "./setup";

function createOrdersQuery() {
  return Lib.createTestQuery(SAMPLE_PROVIDER, {
    stages: [{ source: { type: "table", id: ORDERS_ID } }],
  });
}

type SetupOpts = {
  query?: Lib.Query;
  database?: Database;
};

function setupExpressionStep({
  query = createOrdersQuery(),
  database = createSampleDatabase(),
  onCloseHostModal,
}: SetupOpts & { onCloseHostModal?: () => void } = {}) {
  const step = createMockNotebookStep({ type: "expression", query });
  const updateQuery = jest
    .fn<Promise<void>, [Lib.Query]>()
    .mockResolvedValue(undefined);
  const draftPreview = {
    show: jest.fn<void, [Lib.Query]>(),
    clear: jest.fn<void, [Lib.Query | null | undefined]>(),
  } satisfies NotebookStepDraftPreview;
  setupDatabaseEndpoints(database);
  const expressionStep = (
    <ExpressionStep
      step={step}
      color="background_surface-brand-strong"
      stageIndex={step.stageIndex}
      query={step.query}
      updateQuery={updateQuery}
      isLastOpened={false}
      reportTimezone="UTC"
      draftPreview={draftPreview}
    />
  );
  renderWithProviders(
    onCloseHostModal ? (
      <Modal.Root opened onClose={onCloseHostModal}>
        <Modal.Overlay data-testid="modal-overlay" />
        <Modal.Content>
          <Modal.Body>{expressionStep}</Modal.Body>
        </Modal.Content>
      </Modal.Root>
    ) : (
      expressionStep
    ),
  );
  return { updateQuery, draftPreview };
}

function setupFilterPicker({
  query = createOrdersQuery(),
  database = createSampleDatabase(),
}: SetupOpts = {}) {
  setupDatabaseEndpoints(database);
  renderWithProviders(
    <FilterPicker query={query} stageIndex={0} onSelect={jest.fn()} />,
    {
      storeInitialState: createMockState({
        entities: createMockEntitiesState({ databases: [database] }),
      }),
    },
  );
}

function setupAggregationPicker({
  query = createOrdersQuery(),
  database = createSampleDatabase(),
}: SetupOpts = {}) {
  setupDatabaseEndpoints(database);
  renderWithProviders(
    <AggregationPicker
      query={query}
      stageIndex={0}
      operators={Lib.availableAggregationOperators(query, 0)}
      allowCustomExpressions
      onQueryChange={jest.fn()}
    />,
    {
      storeInitialState: createMockState({
        entities: createMockEntitiesState({ databases: [database] }),
      }),
    },
  );
}

function setupAggregateStep({
  query = createOrdersQuery(),
  database = createSampleDatabase(),
}: SetupOpts = {}) {
  const step = createMockNotebookStep({ type: "summarize", query });
  setupDatabaseEndpoints(database);
  renderWithProviders(
    <AggregateStep
      step={step}
      color="core-summarize"
      stageIndex={step.stageIndex}
      query={step.query}
      updateQuery={jest.fn()}
      isLastOpened={false}
      reportTimezone="UTC"
    />,
    {
      storeInitialState: createMockState({
        entities: createMockEntitiesState({ databases: [database] }),
        qb: createMockQueryBuilderState({ card: createMockCard() }),
      }),
    },
  );
}

/** Resolves with the editor content once it has the focus. */
async function findFocusedEditor() {
  await screen.findByTestId("custom-expression-query-editor");
  const content = await waitFor(() => getEditorView().contentDOM);
  await waitFor(() => expect(content).toHaveFocus());
  return content;
}

describe("ExpressionWidget > entry points > focus (metabase#54722)", () => {
  it("should focus the editor when adding a custom column", async () => {
    setupExpressionStep();

    await userEvent.click(screen.getByRole("img", { name: "add icon" }));

    expect(await findFocusedEditor()).toHaveAttribute("role", "textbox");
  });

  it("should focus the editor when opening a custom filter", async () => {
    setupFilterPicker();

    await userEvent.click(await screen.findByText("Custom Expression"));

    expect(await findFocusedEditor()).toHaveAttribute("role", "textbox");
  });

  it("should focus the editor when opening a custom aggregation", async () => {
    setupAggregationPicker();

    await userEvent.click(await screen.findByText("Custom Expression"));

    expect(await findFocusedEditor()).toHaveAttribute("role", "textbox");
  });
});

function getDiagnosticRanges() {
  const ranges: [number, number][] = [];
  forEachDiagnostic(getEditorView().state, (_diagnostic, from, to) =>
    ranges.push([from, to]),
  );
  return ranges;
}

describe("ExpressionWidget > entry points > custom column keys", () => {
  async function openCustomColumn() {
    const mocks = setupExpressionStep();
    await userEvent.click(screen.getByRole("img", { name: "add icon" }));
    await findFocusedEditor();
    return mocks;
  }

  it("should add a line on Enter", async () => {
    const { updateQuery, draftPreview } = await openCustomColumn();

    await typeText("1 +");
    expect(await pressKey("Enter")).toBe(false);
    await typeText("2");

    expect(getEditorValue()).toBe("1 +\n2");
    expect(draftPreview.show).not.toHaveBeenCalled();
    expect(updateQuery).not.toHaveBeenCalled();
  });

  it("should accept the selected completion on Enter without adding a line", async () => {
    await openCustomColumn();

    await typeText("conca");
    await waitForCompletions();
    await pressKey("Enter");

    expect(getEditorValue()).toBe("concat(value1, value2)");
  });

  it("should preview the formula on Mod+Enter without adding a line or applying it", async () => {
    const { updateQuery, draftPreview } = await openCustomColumn();

    await typeText("1 + 1");
    await pressKey("Enter", { modKey: true });

    expect(getEditorValue()).toBe("1 + 1");
    expect(draftPreview.show).toHaveBeenCalledTimes(1);
    expect(updateQuery).not.toHaveBeenCalled();
  });

  it("should mark the error range after a failed Run and clear it on the next edit", async () => {
    await openCustomColumn();

    await typeText("1 + [Missing]");
    await pressKey("Enter", { modKey: true });
    await waitFor(() => expect(getDiagnosticRanges()).toEqual([[4, 13]]));

    await typeText(" ");
    await waitFor(() => expect(getDiagnosticRanges()).toEqual([]));
  });

  it("should close the completion list on Escape before the editor", async () => {
    await openCustomColumn();

    await typeText("conca");
    await waitForCompletions();
    await pressKey("Escape");

    expect(completionStatus(getEditorView().state)).toBeNull();
    expect(
      screen.queryByRole("dialog", {
        name: "Keep editing your custom expression?",
      }),
    ).not.toBeInTheDocument();

    await pressKey("Escape");
    expect(
      await screen.findByRole("dialog", {
        name: "Keep editing your custom expression?",
      }),
    ).toBeInTheDocument();
  });
});

describe("ExpressionWidget > entry points > custom column in a modal", () => {
  async function openCustomColumnInModal() {
    const onCloseHostModal = jest.fn<void, []>();
    setupExpressionStep({ onCloseHostModal });
    await userEvent.click(screen.getByRole("img", { name: "add icon" }));
    await findFocusedEditor();
    return { onCloseHostModal };
  }

  it("should ask to discard a changed draft on Escape from the name field without closing the modal", async () => {
    const { onCloseHostModal } = await openCustomColumnInModal();

    await userEvent.type(screen.getByTestId("expression-name"), "A");
    await userEvent.keyboard("{Escape}");

    expect(
      await screen.findByRole("dialog", {
        name: "Keep editing your custom expression?",
      }),
    ).toBeInTheDocument();
    expect(onCloseHostModal).not.toHaveBeenCalled();
  });

  it("should close only the function browser on Escape from its search, the formula or the name field", async () => {
    const { onCloseHostModal } = await openCustomColumnInModal();
    const toggleFunctionBrowser = () =>
      userEvent.click(screen.getByRole("button", { name: "Function browser" }));
    const queryFunctionBrowser = () =>
      screen.queryByTestId("expression-editor-function-browser");

    await toggleFunctionBrowser();
    await userEvent.click(screen.getByPlaceholderText("Search functions…"));
    await userEvent.keyboard("{Escape}");
    expect(queryFunctionBrowser()).not.toBeInTheDocument();
    expect(getEditorView().contentDOM).toHaveFocus();

    await toggleFunctionBrowser();
    await userEvent.click(getEditorView().contentDOM);
    await userEvent.keyboard("{Escape}");
    expect(queryFunctionBrowser()).not.toBeInTheDocument();

    await toggleFunctionBrowser();
    await userEvent.click(screen.getByTestId("expression-name"));
    await userEvent.keyboard("{Escape}");
    expect(queryFunctionBrowser()).not.toBeInTheDocument();
    expect(screen.getByTestId("expression-editor")).toBeInTheDocument();
    expect(onCloseHostModal).not.toHaveBeenCalled();
  });

  it("should close only the discard confirmation on Escape from it", async () => {
    const { onCloseHostModal } = await openCustomColumnInModal();

    await userEvent.type(screen.getByTestId("expression-name"), "A");
    await userEvent.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", {
      name: "Keep editing your custom expression?",
    });
    act(() =>
      within(dialog).getByRole("button", { name: "Discard changes" }).focus(),
    );
    await userEvent.keyboard("{Escape}");

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Keep editing your custom expression?",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("expression-editor")).toBeInTheDocument();
    expect(onCloseHostModal).not.toHaveBeenCalled();
  });

  it("should keep the modal open on a backdrop click", async () => {
    const { onCloseHostModal } = await openCustomColumnInModal();

    await userEvent.type(screen.getByTestId("expression-name"), "A");
    await userEvent.click(screen.getByTestId("modal-overlay"));

    expect(onCloseHostModal).not.toHaveBeenCalled();
  });

  it("should keep the modal open on Escape from the combine columns view", async () => {
    const { onCloseHostModal } = await openCustomColumnInModal();

    await userEvent.click(screen.getByText("Combine columns"));
    await userEvent.keyboard("{Escape}");

    expect(screen.getByTestId("expression-editor")).toBeInTheDocument();
    expect(onCloseHostModal).not.toHaveBeenCalled();
  });

  it("should close only the column list on Escape from the combine columns picker", async () => {
    const { onCloseHostModal } = await openCustomColumnInModal();

    await userEvent.click(screen.getByText("Combine columns"));
    await userEvent.click(screen.getAllByTestId("column-input")[0]);
    const search = await screen.findByPlaceholderText("Find...");
    await userEvent.click(search);
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(search).not.toBeInTheDocument());
    expect(screen.getByTestId("expression-editor")).toBeInTheDocument();
    expect(onCloseHostModal).not.toHaveBeenCalled();
  });
});

describe("ExpressionWidget > entry points > aggregation picker search", () => {
  it("should insert the template of a function picked from the search, go back on Cancel and close on Escape", async () => {
    setupAggregateStep({
      database: createSampleDatabase({
        features: [...COMMON_DATABASE_FEATURES, "distinct-where"],
      }),
    });

    await userEvent.click(screen.getByText("Pick a function or metric"));
    await userEvent.type(screen.getByPlaceholderText("Find..."), "Distinc");
    expect(
      screen.getByRole("option", { name: "Number of distinct values of ..." }),
    ).toBeInTheDocument();
    await userEvent.click(await screen.findByText("DistinctIf"));

    await findFocusedEditor();
    expect(getEditorValue()).toBe("DistinctIf(column, condition)");

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByPlaceholderText("Find...")).toBeInTheDocument();
    expect(
      screen.queryByTestId("custom-expression-query-editor"),
    ).not.toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByPlaceholderText("Find...")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Pick a function or metric")).toBeInTheDocument();
  });
});

describe("ExpressionWidget > entry points > metrics (metabase#55300)", () => {
  function createOrdersQueryWithMetric() {
    const metric = createMockCard({
      id: 1,
      name: "Count",
      type: "metric",
      description: "A metric",
      table_id: ORDERS_ID,
      dataset_query: Lib.createTestJsQuery(SAMPLE_PROVIDER, {
        stages: [
          {
            source: { type: "table", id: ORDERS_ID },
            aggregations: [{ type: "operator", operator: "count", args: [] }],
          },
        ],
      }),
    });
    const database = createSampleDatabase({
      tables: [
        createOrdersTable({ metrics: [metric] }),
        createPeopleTable(),
        createProductsTable(),
        createReviewsTable(),
      ],
    });
    const provider = createMetadataProvider({
      databaseId: database.id,
      metadata: createMockMetadata({
        databases: [database],
        questions: [metric],
      }),
    });
    const query = Lib.createTestQuery(provider, {
      stages: [{ source: { type: "table", id: ORDERS_ID } }],
    });
    return { query, database };
  }

  it("should tell a metric from an aggregation without arguments", async () => {
    const { query, database } = createOrdersQueryWithMetric();
    setupAggregationPicker({ query, database });

    await userEvent.click(await screen.findByText("Custom Expression"));
    await findFocusedEditor();

    await typeText("Count + Count()");
    await waitForValidationDebounce();

    await pressKey("ArrowLeft", { times: 5 });
    expect(
      await screen.findByTestId("expression-helper-popover-structure"),
    ).toHaveTextContent("Count()");
    await waitForHelpTextExample();

    await pressKey("Home");
    await waitForValidationDebounce();
    expect(
      screen.queryByTestId("expression-helper-popover-structure"),
    ).not.toBeInTheDocument();

    await userEvent.click(
      await screen.findByRole("button", { name: "Auto-format" }),
    );
    await waitFor(() => expect(getEditorValue()).toBe("[Count] + Count()"));
  });
});

describe("ExpressionWidget > entry points > offset", () => {
  // the sample database of the e2e tests supports offset(); without the
  // feature, no mode offers it and the negative assertions would prove nothing
  function createOffsetSetup() {
    const database = createSampleDatabase({
      features: [...COMMON_DATABASE_FEATURES, "window-functions/offset"],
    });
    const provider = createMetadataProvider({
      databaseId: database.id,
      metadata: createMockMetadata({ databases: [database] }),
    });
    const query = Lib.createTestQuery(provider, {
      stages: [{ source: { type: "table", id: ORDERS_ID } }],
    });
    return { query, database };
  }

  /**
   * Types a fragment of `Offset` that also matches other functions and
   * columns, and resolves with the labels of the completion list it opens.
   */
  async function typeOffsetFragment() {
    await findFocusedEditor();
    // the editor offers the functions that the database supports
    await act(() => fetchMock.callHistory.flush(true));
    await typeText("set");
    return waitForCompletions();
  }

  async function replaceFormula(formula: string) {
    await pressKey("Backspace", { times: getEditorValue().length });
    await typeText(formula);
    await pressKey("Tab");
    await waitForValidationDebounce();
  }

  it("should not suggest or accept offset() in a custom filter", async () => {
    setupFilterPicker(createOffsetSetup());
    await userEvent.click(await screen.findByText("Custom Expression"));

    const labels = await typeOffsetFragment();
    expect(labels).toContain("isEmpty");
    expect(labels).not.toContain("Offset");

    await replaceFormula("Offset([Total], -1) > 0");
    expect(
      await screen.findByText("OFFSET is not supported in custom filters"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByTestId("custom-expression-query-editor"),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Custom Expression")).toBeInTheDocument();
  });

  it("should not suggest or accept offset() in a custom column", async () => {
    setupExpressionStep(createOffsetSetup());
    await userEvent.click(screen.getByRole("img", { name: "add icon" }));

    const labels = await typeOffsetFragment();
    expect(labels).toContain("isEmpty");
    expect(labels).not.toContain("Offset");

    await replaceFormula("Offset([Total], -1)");
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(
      await screen.findByText("OFFSET is not supported in custom columns"),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByTestId("custom-expression-query-editor"),
      ).not.toBeInTheDocument(),
    );
  });

  it("should suggest and accept offset() in a custom aggregation once it has a name", async () => {
    setupAggregationPicker(createOffsetSetup());
    await userEvent.click(await screen.findByText("Custom Expression"));

    const labels = await typeOffsetFragment();
    expect(labels).toContain("isEmpty");
    expect(labels).toContain("Offset");

    await replaceFormula("Offset(Sum([Total]), -1)");
    const doneButton = screen.getByRole("button", { name: "Done" });
    expect(doneButton).toBeDisabled();
    expect(
      screen.queryByText(/OFFSET is not supported/),
    ).not.toBeInTheDocument();

    await userEvent.type(
      screen.getByTestId("expression-name"),
      "My expression",
    );
    expect(doneButton).toBeEnabled();
  });
});
