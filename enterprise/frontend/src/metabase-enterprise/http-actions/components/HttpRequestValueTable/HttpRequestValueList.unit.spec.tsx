import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

import {
  setupHttpRequestItemsEndpoints,
  setupListGraphNodeDependentsEndpoint,
} from "__support__/server-mocks";
import { mockRemoteSyncSettings } from "__support__/settings";
import { createMockState } from "__support__/state";
import {
  mockGetBoundingClientRect,
  renderWithProviders,
  screen,
  waitFor,
  within,
} from "__support__/ui";
import { reinitialize } from "metabase/plugins";
import { Outlet, Route } from "metabase/router";
import type {
  DependencyNode,
  HttpRequestSecret,
  HttpRequestVariable,
} from "metabase-types/api";
import {
  createMockActionDependencyNode,
  createMockActionDependencyNodeData,
  createMockHttpRequestSecret,
  createMockHttpRequestVariable,
  createMockTokenFeatures,
  createMockUser,
} from "metabase-types/api/mocks";

import { clickButton } from "../../pages/HttpActionPage/tests/setup";
import { getDataActionRoutes } from "../../routes";

const createActionNode = (id: number, name: string) =>
  createMockActionDependencyNode({
    id,
    data: createMockActionDependencyNodeData({ name }),
  });

const CRM_API_TOKEN = createMockHttpRequestSecret({
  id: 1,
  name: "crm_api_token",
  allowed_hosts: ["https://crm.acme.com"],
});

const CRM_API_TOKEN_DEPENDENTS = [
  createActionNode(1, "requestDiscount"),
  createActionNode(3, "lookupDeal"),
];

const SLACK_BOT_TOKEN = createMockHttpRequestSecret({
  id: 2,
  name: "slack_bot_token",
  allowed_hosts: [],
  set: false,
});

const CRM_BASE_URL = createMockHttpRequestVariable({
  id: 1,
  name: "crm_base_url",
  value: "https://crm.acme.com",
});

const CRM_BASE_URL_DEPENDENTS = [createActionNode(3, "lookupDeal")];

const ERP_URL = createMockHttpRequestVariable({
  id: 2,
  name: "erp_url",
  set: false,
});

type SetupOpts = {
  page?: "secrets" | "variables";
  secrets?: HttpRequestSecret[];
  variables?: HttpRequestVariable[];
  /** The actions that use the stored value with id 1 of the page's kind, as the dependency graph has them. */
  dependents?: DependencyNode[];
  hasDependencies?: boolean;
  isRemoteSyncReadOnly?: boolean;
};

/** Renders the Data actions routes of HTTP actions at the list of the page's kind, for an admin. */
function setup({
  page = "secrets",
  secrets = [CRM_API_TOKEN, SLACK_BOT_TOKEN],
  variables = [CRM_BASE_URL, ERP_URL],
  dependents = page === "secrets"
    ? CRM_API_TOKEN_DEPENDENTS
    : CRM_BASE_URL_DEPENDENTS,
  hasDependencies = true,
  isRemoteSyncReadOnly = false,
}: SetupOpts = {}) {
  const settings = mockRemoteSyncSettings(isRemoteSyncReadOnly, {
    "token-features": createMockTokenFeatures({
      dependencies: hasDependencies,
    }),
  });
  setupHttpRequestItemsEndpoints("secret", secrets);
  setupHttpRequestItemsEndpoints("variable", variables);
  setupListGraphNodeDependentsEndpoint(dependents, {
    id: ["1"],
    type: [page === "secrets" ? "http-action-secret" : "http-action-variable"],
    "dependent-types": ["action"],
  });
  const state = createMockState({
    currentUser: createMockUser({ is_superuser: true }),
    settings,
  });

  return renderWithProviders(
    <Route path="/data-studio/actions">{getDataActionRoutes(Outlet)}</Route>,
    {
      withRouter: true,
      initialRoute: `/data-studio/actions/${page}`,
      storeInitialState: state,
    },
  );
}

const findRow = (name: string) =>
  screen.findByRole("row", { name: new RegExp(name) });

async function openRowMenuItem(name: string, item: RegExp) {
  await clickButton(await findRow(name), `${name} options`);
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
}

const PAGES = [
  {
    page: "secrets",
    stored: CRM_API_TOKEN,
    usedBy: ["requestDiscount", "lookupDeal"],
    unset: SLACK_BOT_TOKEN,
    deleteRoute: "http-request-secret-1-delete",
  },
  {
    page: "variables",
    stored: CRM_BASE_URL,
    usedBy: ["lookupDeal"],
    unset: ERP_URL,
    deleteRoute: "http-request-variable-1-delete",
  },
] as const;

describe("HttpRequestValueList", () => {
  beforeEach(() => {
    mockGetBoundingClientRect({ width: 1000, height: 1000 });
  });

  afterEach(() => {
    reinitialize();
  });

  describe.each(PAGES)("the $page page", (kind) => {
    it("opens a stored value's page from its row", async () => {
      const { router } = setup({ page: kind.page });

      await userEvent.click(await findRow(kind.stored.name));

      expect(router?.location.pathname).toBe(
        `/data-studio/actions/${kind.page}/1`,
      );
      expect(await screen.findByLabelText("Name")).toHaveValue(
        kind.stored.name,
      );
    });

    it("offers only Delete in a stored value's menu", async () => {
      setup({ page: kind.page });

      await clickButton(
        await findRow(kind.stored.name),
        `${kind.stored.name} options`,
      );

      expect(screen.getAllByRole("menuitem")).toHaveLength(1);
      expect(
        screen.getByRole("menuitem", { name: /Delete/ }),
      ).toBeInTheDocument();
    });

    it("opens the page of a value that actions use and this instance hasn't set from its row, which has no menu", async () => {
      const { router } = setup({ page: kind.page });

      const row = await findRow(kind.unset.name);
      expect(within(row).getByText("Not set")).toBeInTheDocument();
      expect(
        within(row).queryByRole("button", {
          name: `${kind.unset.name} options`,
        }),
      ).not.toBeInTheDocument();
      await userEvent.click(row);

      expect(router?.location.pathname).toBe(
        `/data-studio/actions/${kind.page}/2`,
      );
      expect(await screen.findByLabelText("Name")).toHaveValue(kind.unset.name);
    });

    it("opens the page that creates a value from the row of a name that no stored value has", async () => {
      const name = "unstored_name";
      const { router } = setup({
        page: kind.page,
        secrets: [CRM_API_TOKEN, { name, set: false }],
        variables: [CRM_BASE_URL, { name, set: false }],
      });

      await userEvent.click(await findRow(name));

      expect(`${router?.location.pathname}${router?.location.search}`).toBe(
        `/data-studio/actions/${kind.page}/new?name=${name}`,
      );
      expect(await screen.findByLabelText("Name")).toHaveValue(name);
    });

    it("opens the page that creates a value from New", async () => {
      const { router } = setup({ page: kind.page });

      await userEvent.click(await screen.findByRole("link", { name: /New/ }));

      expect(router?.location.pathname).toBe(
        `/data-studio/actions/${kind.page}/new`,
      );
      expect(await screen.findByLabelText("Name")).toHaveValue("");
    });

    it("offers no page for a name that differs only in case from a set one", async () => {
      const name = kind.stored.name.toUpperCase();
      const { router } = setup({
        page: kind.page,
        secrets: [CRM_API_TOKEN, { name, set: false }],
        variables: [CRM_BASE_URL, { name, set: false }],
      });

      const row = await findRow(name);
      // names are unique ignoring case, so the backend refuses to create this one
      expect(
        within(row).queryByRole("button", { name: `${name} options` }),
      ).not.toBeInTheDocument();
      await userEvent.click(row);
      expect(router?.location.pathname).toBe(
        `/data-studio/actions/${kind.page}`,
      );
    });

    it("doesn't query the dependency graph for its rows", async () => {
      setup({ page: kind.page });

      await findRow(kind.stored.name);
      expect(
        fetchMock.callHistory.called(
          "path:/api/ee/dependencies/graph/dependents",
        ),
      ).toBe(false);
    });

    it("deletes a value after a confirmation that lists the actions that use it", async () => {
      setup({ page: kind.page });

      await openRowMenuItem(kind.stored.name, /Delete/);
      const dialog = await screen.findByRole("dialog", {
        name: `Delete ${kind.stored.name}?`,
      });
      for (const name of kind.usedBy) {
        expect(await within(dialog).findByText(name)).toBeInTheDocument();
      }

      await clickButton(dialog, "Delete");

      await waitFor(() =>
        expect(fetchMock.callHistory.called(kind.deleteRoute)).toBe(true),
      );
    });

    it("says nothing about the actions that use a value in the confirmation without the dependencies feature", async () => {
      setup({ page: kind.page, hasDependencies: false });

      await openRowMenuItem(kind.stored.name, /Delete/);
      const dialog = await screen.findByRole("dialog", {
        name: `Delete ${kind.stored.name}?`,
      });

      expect(
        within(dialog).getByText("This can't be undone."),
      ).toBeInTheDocument();
      kind.usedBy.forEach((name) =>
        expect(within(dialog).queryByText(name)).not.toBeInTheDocument(),
      );
      expect(
        fetchMock.callHistory.called(
          "path:/api/ee/dependencies/graph/dependents",
        ),
      ).toBe(false);
    });
  });

  describe("variables", () => {
    it("shows what a variable that isn't set falls back to, when every action that uses it has a default", async () => {
      setup({
        page: "variables",
        variables: [
          CRM_BASE_URL,
          {
            ...ERP_URL,
            defaults: ["https://erp.acme.com", "https://erp-eu.acme.com"],
          },
          { name: "billing_url", set: false },
        ],
      });

      expect(
        within(await findRow("erp_url")).getByText(
          "Default: erp.acme.com, erp-eu.acme.com",
        ),
      ).toBeInTheDocument();
      expect(
        within(await findRow("billing_url")).getByText("Not set"),
      ).toBeInTheDocument();
    });
  });

  describe("secrets", () => {
    it("keeps secrets editable under a read-only remote sync, since this instance sets them", async () => {
      setup({ isRemoteSyncReadOnly: true });

      const row = await findRow("crm_api_token");
      expect(screen.getByRole("link", { name: /New/ })).toBeInTheDocument();
      expect(
        within(row).getByRole("button", { name: "crm_api_token options" }),
      ).toBeEnabled();
    });
  });
});
