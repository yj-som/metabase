import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

import {
  getRouteRequestBodies,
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
import { Route } from "metabase/router";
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
import { HttpRequestSecretListPage } from "../../pages/HttpRequestSecretListPage";
import { HttpRequestVariableListPage } from "../../pages/HttpRequestVariableListPage";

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

const SLACK_BOT_TOKEN: HttpRequestSecret = {
  name: "slack_bot_token",
  set: false,
  used_by: [{ id: 2, name: "fileBugReport" }],
};

const CRM_BASE_URL = createMockHttpRequestVariable({
  id: 1,
  name: "crm_base_url",
  value: "https://crm.acme.com",
});

const CRM_BASE_URL_DEPENDENTS = [createActionNode(3, "lookupDeal")];

const ERP_URL: HttpRequestVariable = {
  name: "erp_url",
  set: false,
  used_by: [{ id: 5, name: "syncOrders" }],
};

const SECRET_VALUE = "s3cr3t-value";

type SetupOpts = {
  page?: "secrets" | "variables";
  secrets?: HttpRequestSecret[];
  variables?: HttpRequestVariable[];
  /** The actions that use the stored value with id 1 of the page's kind, as the dependency graph has them. */
  dependents?: DependencyNode[];
  hasDependencies?: boolean;
  isRemoteSyncReadOnly?: boolean;
};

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
    type: [
      page === "secrets" ? "http-action-secret" : "http-action-variable",
    ],
    "dependent-types": ["action"],
  });
  const state = createMockState({
    currentUser: createMockUser({ is_superuser: true }),
    settings,
  });

  renderWithProviders(
    <Route
      path="/"
      element={
        page === "secrets" ? (
          <HttpRequestSecretListPage />
        ) : (
          <HttpRequestVariableListPage />
        )
      }
    />,
    { withRouter: true, storeInitialState: state },
  );
}

const findRow = (name: string) =>
  screen.findByRole("row", { name: new RegExp(name) });

async function openRowMenuItem(name: string, item: RegExp) {
  await clickButton(await findRow(name), `${name} options`);
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
}

/** Opens a new secret with a name and an origin, and no value. */
async function openNewSecret() {
  await userEvent.click(await screen.findByRole("button", { name: /New/ }));
  const dialog = await screen.findByRole("dialog", { name: "Create secret" });
  await userEvent.type(within(dialog).getByLabelText("Name"), "erp_token");
  await userEvent.type(
    within(dialog).getByLabelText("Allowed origins"),
    "erp.acme.com",
  );
  return dialog;
}

async function getLastRequestBody(name: string) {
  await waitFor(() => expect(fetchMock.callHistory.called(name)).toBe(true));
  return getRouteRequestBodies(name).at(-1);
}

const PAGES = [
  {
    page: "secrets",
    stored: CRM_API_TOKEN,
    usedByLabel: "2 actions",
    usedBy: [
      { name: "requestDiscount", href: "/data-studio/actions/1" },
      { name: "lookupDeal", href: "/data-studio/actions/3" },
    ],
    unset: SLACK_BOT_TOKEN,
    createDialog: "Create secret",
    fillCreate: async (dialog: HTMLElement) => {
      // saved as typed, spaces included
      await userEvent.type(within(dialog).getByLabelText("Value"), " xoxb-1 ");
      await userEvent.type(
        within(dialog).getByLabelText("Allowed origins"),
        "https://slack.com",
      );
    },
    createRoute: "http-request-secret-post",
    createBody: {
      name: "slack_bot_token",
      value: " xoxb-1 ",
      allowed_hosts: ["https://slack.com"],
    },
    deleteRoute: "http-request-secret-1-delete",
    editDialog: "Edit secret",
    editShown: { label: "Allowed origins", value: "https://crm.acme.com" },
    fillEdit: (dialog: HTMLElement) =>
      userEvent.type(within(dialog).getByLabelText("Name"), "_v2"),
    editRoute: "http-request-secret-1-put",
    // the value left empty keeps the stored one, since the origins don't change
    editBody: {
      name: "crm_api_token_v2",
      allowed_hosts: ["https://crm.acme.com"],
    },
  },
  {
    page: "variables",
    stored: CRM_BASE_URL,
    usedByLabel: "1 action",
    usedBy: [{ name: "lookupDeal", href: "/data-studio/actions/3" }],
    unset: ERP_URL,
    createDialog: "Create variable",
    fillCreate: async (dialog: HTMLElement) => {
      await userEvent.type(
        within(dialog).getByLabelText("Value"),
        "https://erp.acme.com",
      );
    },
    createRoute: "http-request-variable-post",
    createBody: { name: "erp_url", value: "https://erp.acme.com" },
    deleteRoute: "http-request-variable-1-delete",
    editDialog: "Edit variable",
    editShown: { label: "Value", value: "https://crm.acme.com" },
    fillEdit: async (dialog: HTMLElement) => {
      const value = within(dialog).getByLabelText("Value");
      await userEvent.clear(value);
      await userEvent.type(value, "https://crm.example.com");
    },
    editRoute: "http-request-variable-1-put",
    editBody: { name: "crm_base_url", value: "https://crm.example.com" },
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
    it("links to each action that uses a value on hovering its action count", async () => {
      setup({ page: kind.page });

      const row = await findRow(kind.stored.name);
      await userEvent.hover(await within(row).findByText(kind.usedByLabel));

      const list = await screen.findByRole("list", { name: "Used by" });
      kind.usedBy.forEach(({ name, href }) =>
        expect(within(list).getByRole("link", { name })).toHaveAttribute(
          "href",
          href,
        ),
      );
    });

    it("sets a name that actions use and this instance hasn't set from its row", async () => {
      setup({ page: kind.page });

      await openRowMenuItem(kind.unset.name, /Set value/);
      const dialog = await screen.findByRole("dialog", {
        name: kind.createDialog,
      });
      expect(within(dialog).getByLabelText("Name")).toHaveValue(
        kind.unset.name,
      );
      await kind.fillCreate(dialog);
      await clickButton(dialog, "Create");

      expect(await getLastRequestBody(kind.createRoute)).toEqual(
        kind.createBody,
      );
    });

    it("offers no Set value for a name that differs only in case from a set one", async () => {
      const name = kind.stored.name.toUpperCase();
      const used_by = [{ id: 4, name: "syncDeals" }];
      setup({
        page: kind.page,
        secrets: [CRM_API_TOKEN, { name, set: false, used_by }],
        variables: [CRM_BASE_URL, { name, set: false, used_by }],
      });

      const row = await findRow(name);
      // names are unique ignoring case, so the backend refuses to create this one
      expect(
        within(row).queryByRole("button", { name: `${name} options` }),
      ).not.toBeInTheDocument();
    });

    it("shows how many actions use a stored value from the dependency graph, and a name that isn't set from the list", async () => {
      setup({ page: kind.page });

      expect(
        await within(await findRow(kind.stored.name)).findByText(
          kind.usedByLabel,
        ),
      ).toBeInTheDocument();
      expect(
        within(await findRow(kind.unset.name)).getByText("1 action"),
      ).toBeInTheDocument();
    });

    it("has no Used by column without the dependencies feature", async () => {
      setup({ page: kind.page, hasDependencies: false });

      await findRow(kind.stored.name);
      expect(screen.queryByText("Used by")).not.toBeInTheDocument();
      expect(screen.queryByText("1 action")).not.toBeInTheDocument();
    });

    it("deletes a value after a confirmation that lists the actions that use it", async () => {
      setup({ page: kind.page });

      await openRowMenuItem(kind.stored.name, /Delete/);
      const dialog = await screen.findByRole("dialog", {
        name: `Delete ${kind.stored.name}?`,
      });
      for (const { name } of kind.usedBy) {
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
      kind.usedBy.forEach(({ name }) =>
        expect(within(dialog).queryByText(name)).not.toBeInTheDocument(),
      );
      expect(
        fetchMock.callHistory.called(
          "path:/api/ee/dependencies/graph/dependents",
        ),
      ).toBe(false);
    });

    it("edits a stored value from its row menu, showing what's stored, and saves what the form holds", async () => {
      setup({ page: kind.page });

      await openRowMenuItem(kind.stored.name, /Edit/);
      const dialog = await screen.findByRole("dialog", {
        name: kind.editDialog,
      });
      expect(within(dialog).getByLabelText(kind.editShown.label)).toHaveValue(
        kind.editShown.value,
      );
      await kind.fillEdit(dialog);
      await clickButton(dialog, "Save");

      expect(await getLastRequestBody(kind.editRoute)).toEqual(kind.editBody);
    });
  });

  describe("secrets", () => {
    it("asks for the value again when the allowed origins change", async () => {
      setup();

      await openRowMenuItem("crm_api_token", /Edit/);
      const dialog = await screen.findByRole("dialog", { name: "Edit secret" });
      await userEvent.type(
        within(dialog).getByLabelText("Allowed origins"),
        "{enter}https://api.acme.com",
      );

      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "Save" }),
        ).toBeDisabled(),
      );

      await userEvent.type(
        within(dialog).getByLabelText("Value"),
        SECRET_VALUE,
      );
      await clickButton(dialog, "Save");

      expect(await getLastRequestBody("http-request-secret-1-put")).toEqual({
        name: "crm_api_token",
        value: SECRET_VALUE,
        allowed_hosts: ["https://crm.acme.com", "https://api.acme.com"],
      });
    });

    it("doesn't ask for the value when the origins only change in case or order", async () => {
      setup({
        secrets: [
          {
            ...CRM_API_TOKEN,
            allowed_hosts: ["https://crm.acme.com", "https://api.acme.com"],
          },
        ],
      });

      await openRowMenuItem("crm_api_token", /Edit/);
      const dialog = await screen.findByRole("dialog", { name: "Edit secret" });
      const origins = within(dialog).getByLabelText("Allowed origins");
      await userEvent.clear(origins);
      await userEvent.type(
        origins,
        "https://API.acme.com{enter}https://crm.acme.com",
      );
      await clickButton(dialog, "Save");

      expect(await getLastRequestBody("http-request-secret-1-put")).toEqual({
        name: "crm_api_token",
        allowed_hosts: ["https://API.acme.com", "https://crm.acme.com"],
      });
    });

    it("never shows a secret's value after it's saved", async () => {
      setup();

      await openRowMenuItem("crm_api_token", /Edit/);
      let dialog = await screen.findByRole("dialog", { name: "Edit secret" });
      await userEvent.type(
        within(dialog).getByLabelText("Value"),
        SECRET_VALUE,
      );
      await clickButton(dialog, "Save");
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );

      expect(screen.queryByDisplayValue(SECRET_VALUE)).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(SECRET_VALUE);

      await openRowMenuItem("crm_api_token", /Edit/);
      dialog = await screen.findByRole("dialog", { name: "Edit secret" });
      const value = within(dialog).getByLabelText("Value");
      expect(value).toHaveValue("");
      expect(value).toHaveAttribute("type", "password");
    });

    it("refuses a value that is only whitespace", async () => {
      setup();

      const dialog = await openNewSecret();
      await userEvent.type(within(dialog).getByLabelText("Value"), "   ");

      expect(
        await within(dialog).findByRole("button", { name: "Create" }),
      ).toBeDisabled();
    });

    it("shows an origin the backend refuses on the origins field", async () => {
      const message = "The origins a secret may be sent to, at least one.";
      setup();
      fetchMock.modifyRoute("http-request-secret-post", {
        response: { status: 400, body: { errors: { allowed_hosts: message } } },
      });

      const dialog = await openNewSecret();
      await userEvent.type(
        within(dialog).getByLabelText("Value"),
        SECRET_VALUE,
      );
      await clickButton(dialog, "Create");

      expect(await within(dialog).findByText(message)).toBeInTheDocument();
      expect(within(dialog).getByLabelText("Allowed origins")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
    });

    it("shows the backend's refusal to change the origins without the value under the form, since it names no field", async () => {
      const message =
        "Changing the allowed hosts of a secret requires its value.";
      setup();
      fetchMock.modifyRoute("http-request-secret-1-put", {
        response: { status: 400, body: message },
      });

      await openRowMenuItem("crm_api_token", /Edit/);
      const dialog = await screen.findByRole("dialog", { name: "Edit secret" });
      await clickButton(dialog, "Save");

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        message,
      );
    });

    it("keeps secrets editable under a read-only remote sync, since this instance sets them", async () => {
      setup({ isRemoteSyncReadOnly: true });

      const row = await findRow("crm_api_token");
      expect(screen.getByRole("button", { name: /New/ })).toBeEnabled();
      expect(
        within(row).getByRole("button", { name: "crm_api_token options" }),
      ).toBeEnabled();
    });
  });

  describe("variables", () => {
    const SLACK_API_URL = createMockHttpRequestVariable({
      id: 2,
      name: "slack_api_url",
      value: "https://slack.example.com/api",
      defaults: ["https://slack.com/api"],
    });

    async function clearValueInEditDialog(name: string) {
      await openRowMenuItem(name, /Edit/);
      const dialog = await screen.findByRole("dialog", {
        name: "Edit variable",
      });
      await userEvent.clear(within(dialog).getByLabelText("Value"));
      return dialog;
    }

    it("shows what a variable that isn't set falls back to, when every action that uses it has a default", async () => {
      setup({
        page: "variables",
        variables: [
          CRM_BASE_URL,
          {
            ...ERP_URL,
            defaults: ["https://erp.acme.com", "https://erp-eu.acme.com"],
          },
          {
            name: "billing_url",
            set: false,
            used_by: [{ id: 6, name: "bill" }],
          },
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

    it("says in the edit dialog of a variable with a default that an empty value uses it", async () => {
      setup({ page: "variables", variables: [SLACK_API_URL] });

      await openRowMenuItem("slack_api_url", /Edit/);
      const dialog = await screen.findByRole("dialog", {
        name: "Edit variable",
      });

      expect(
        within(dialog).getByText(
          /Leave it empty to use the default, slack\.com\/api\./,
        ),
      ).toBeInTheDocument();
    });

    it("goes back to the default when the value of a variable with a default is cleared", async () => {
      setup({ page: "variables", variables: [SLACK_API_URL] });

      const dialog = await clearValueInEditDialog("slack_api_url");
      await clickButton(dialog, "Save");

      await waitFor(() =>
        expect(
          fetchMock.callHistory.called("http-request-variable-2-delete"),
        ).toBe(true),
      );
      expect(fetchMock.callHistory.called("http-request-variable-2-put")).toBe(
        false,
      );
    });

    it("keeps the value required for a variable without a default", async () => {
      setup({ page: "variables" });

      const dialog = await clearValueInEditDialog("crm_base_url");

      expect(
        within(dialog).getByRole("button", { name: "Save" }),
      ).toBeDisabled();
    });
  });
});
