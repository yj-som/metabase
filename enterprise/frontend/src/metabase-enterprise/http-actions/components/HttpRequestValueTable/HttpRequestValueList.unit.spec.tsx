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
  HttpRequestEnv,
  HttpRequestSecret,
} from "metabase-types/api";
import {
  createMockActionDependencyNode,
  createMockActionDependencyNodeData,
  createMockHttpRequestEnv,
  createMockHttpRequestSecret,
  createMockTokenFeatures,
  createMockUser,
  createMockUserInfo,
} from "metabase-types/api/mocks";

import { clickButton } from "../../pages/HttpActionPage/tests/setup";
import { HttpRequestEnvListPage } from "../../pages/HttpRequestEnvListPage";
import { HttpRequestSecretListPage } from "../../pages/HttpRequestSecretListPage";

const createActionNode = (id: number, name: string) =>
  createMockActionDependencyNode({
    id,
    data: createMockActionDependencyNodeData({ name }),
  });

const CRM_API_TOKEN = createMockHttpRequestSecret({
  id: 1,
  name: "crm_api_token",
  allowed_hosts: ["https://crm.acme.com"],
  creator: createMockUserInfo({ common_name: "Ann Admin" }),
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

const CRM_BASE_URL = createMockHttpRequestEnv({
  id: 1,
  name: "crm_base_url",
  value: "https://crm.acme.com",
});

const CRM_BASE_URL_DEPENDENTS = [createActionNode(3, "lookupDeal")];

// the actions' template supplies a default, which applies while the variable isn't set
const SLACK_API_URL: HttpRequestEnv = {
  name: "slack_api_url",
  set: false,
  used_by: [
    { id: 2, name: "postUpdate" },
    { id: 6, name: "replyInThread" },
  ],
  defaults: ["https://slack.com/api"],
};

// an HTTP request that reads the variable itself has no default to fall back to, so the name has none
const SHARED_API_URL: HttpRequestEnv = {
  name: "shared_api_url",
  set: false,
  used_by: [
    { id: 7, name: "postDigest" },
    { id: 8, name: "lookupChannel" },
  ],
};

const ERP_URL: HttpRequestEnv = {
  name: "erp_url",
  set: false,
  used_by: [{ id: 5, name: "syncOrders" }],
};

const SECRET_VALUE = "s3cr3t-value";

type SetupOpts = {
  page?: "secrets" | "variables";
  secrets?: HttpRequestSecret[];
  envs?: HttpRequestEnv[];
  /** The actions that use the stored value with id 1 of the page's kind, as the dependency graph has them. */
  dependents?: DependencyNode[];
  hasDependencies?: boolean;
  isRemoteSyncReadOnly?: boolean;
};

function setup({
  page = "secrets",
  secrets = [CRM_API_TOKEN, SLACK_BOT_TOKEN],
  envs = [CRM_BASE_URL, SLACK_API_URL, SHARED_API_URL, ERP_URL],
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
  setupHttpRequestItemsEndpoints("env", envs);
  setupListGraphNodeDependentsEndpoint(dependents, {
    id: ["1"],
    type: [page === "secrets" ? "http-action-secret" : "http-action-env"],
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
          <HttpRequestEnvListPage />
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
  await userEvent.click(
    await screen.findByRole("button", { name: /New secret/ }),
  );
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
    columns: ["Name", "Allowed origins", "Status", "Used by", "Created by"],
    storedCells: ["https://crm.acme.com", "Set", "2 actions", "Ann Admin"],
    usedByLabel: "2 actions",
    usedBy: [
      { name: "requestDiscount", href: "/data-studio/http-actions/1" },
      { name: "lookupDeal", href: "/data-studio/http-actions/3" },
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
    caseClashMessage:
      "A secret named crm_api_token is set, but names must match exactly, case included. Rename that secret to CRM_API_TOKEN, or change the actions that use CRM_API_TOKEN to use crm_api_token.",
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
    columns: ["Name", "Value", "Status", "Used by"],
    storedCells: [
      "https://crm.acme.com",
      "Use it as {{env.crm_base_url}}",
      "Set",
      "1 action",
    ],
    usedByLabel: "1 action",
    usedBy: [{ name: "lookupDeal", href: "/data-studio/http-actions/3" }],
    unset: ERP_URL,
    createDialog: "Create variable",
    fillCreate: async (dialog: HTMLElement) => {
      await userEvent.type(
        within(dialog).getByLabelText("Value"),
        "https://erp.acme.com",
      );
    },
    createRoute: "http-request-env-post",
    createBody: { name: "erp_url", value: "https://erp.acme.com" },
    caseClashMessage:
      "A variable named crm_base_url is set, but names must match exactly, case included. Rename that variable to CRM_BASE_URL, or change the actions that use CRM_BASE_URL to use crm_base_url.",
    deleteRoute: "http-request-env-1-delete",
    editDialog: "Edit variable",
    editShown: { label: "Value", value: "https://crm.acme.com" },
    fillEdit: async (dialog: HTMLElement) => {
      const value = within(dialog).getByLabelText("Value");
      await userEvent.clear(value);
      await userEvent.type(value, "https://crm.example.com");
    },
    editRoute: "http-request-env-1-put",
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
    it("shows each stored value's columns", async () => {
      setup({ page: kind.page });

      const row = await findRow(kind.stored.name);
      expect(
        screen
          .getAllByRole("columnheader")
          .map((header) => header.textContent)
          .filter(Boolean),
      ).toEqual(kind.columns);
      for (const text of kind.storedCells) {
        expect(await within(row).findByText(text)).toBeInTheDocument();
      }
    });

    it("has no Used by column without the dependencies feature", async () => {
      setup({ page: kind.page, hasDependencies: false });

      await findRow(kind.stored.name);
      expect(
        screen
          .getAllByRole("columnheader")
          .map((header) => header.textContent)
          .filter(Boolean),
      ).toEqual(kind.columns.filter((column) => column !== "Used by"));
      expect(screen.queryByText("1 action")).not.toBeInTheDocument();
    });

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

    it("lists a name that actions use and this instance hasn't set as Not set, with Set value", async () => {
      setup({ page: kind.page });

      const row = await findRow(kind.unset.name);
      expect(within(row).getByText("Not set")).toBeInTheDocument();
      expect(within(row).getByText("1 action")).toBeInTheDocument();

      await clickButton(row, "Set value");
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

    it("hints that names are matched exactly when a set value's name differs only in case, and offers no Set value", async () => {
      const name = kind.stored.name.toUpperCase();
      const used_by = [{ id: 4, name: "syncDeals" }];
      setup({
        page: kind.page,
        secrets: [CRM_API_TOKEN, { name, set: false, used_by }],
        envs: [CRM_BASE_URL, { name, set: false, used_by }],
      });

      const row = await findRow(name);
      expect(within(row).getByText(kind.caseClashMessage)).toBeInTheDocument();
      // names are unique ignoring case, so the backend refuses to create this one
      expect(
        within(row).queryByRole("button", { name: "Set value" }),
      ).not.toBeInTheDocument();
    });

    it("deletes a value after a confirmation that lists the actions that use it", async () => {
      setup({ page: kind.page });

      await openRowMenuItem(kind.stored.name, /Delete/);
      const dialog = await screen.findByRole("dialog", {
        name: `Delete ${kind.stored.name}?`,
      });
      expect(
        await within(dialog).findByText(
          "These actions use it and will see it as not set:",
        ),
      ).toBeInTheDocument();
      kind.usedBy.forEach(({ name }) =>
        expect(within(dialog).getByText(name)).toBeInTheDocument(),
      );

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
    it("asks for the value again when the allowed origins change, and says why", async () => {
      setup();

      await openRowMenuItem("crm_api_token", /Edit/);
      const dialog = await screen.findByRole("dialog", { name: "Edit secret" });
      await userEvent.type(
        within(dialog).getByLabelText("Allowed origins"),
        "{enter}https://api.acme.com",
      );

      expect(
        await within(dialog).findByText(
          "Changing the allowed origins needs the value again, so that nobody who doesn't know it can send it to another origin.",
        ),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: "Save" }),
      ).toBeDisabled();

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
      expect(value).toHaveAttribute(
        "placeholder",
        "Leave empty to keep the current value",
      );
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
      expect(screen.queryByText("Managed in git")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /New secret/ })).toBeEnabled();
      expect(
        within(row).getByRole("button", { name: "crm_api_token options" }),
      ).toBeEnabled();
    });

    it("doesn't show the identity setup, which has its own tab", async () => {
      setup();

      await findRow("crm_api_token");
      expect(
        screen.queryByRole("region", { name: "Identity" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText("Origins that receive the identity"),
      ).not.toBeInTheDocument();
    });
  });

  describe("variables", () => {
    it("shows whether each variable is set, falls back to the default every action using it has, or isn't set", async () => {
      setup({ page: "variables" });

      const setRow = await findRow("crm_base_url");
      expect(within(setRow).getByText("Set")).toBeInTheDocument();

      const defaultRow = await findRow("slack_api_url");
      expect(
        within(defaultRow).getByText("Default in use"),
      ).toBeInTheDocument();
      expect(
        within(defaultRow).getByText("Default: slack.com/api"),
      ).toBeInTheDocument();
      expect(within(defaultRow).queryByText("Not set")).not.toBeInTheDocument();

      // an action that uses it has no default to fall back to
      const partialRow = await findRow("shared_api_url");
      expect(within(partialRow).getByText("Not set")).toBeInTheDocument();
      expect(within(partialRow).queryByText(/Default/)).not.toBeInTheDocument();

      expect(
        within(await findRow("erp_url")).getAllByText("Not set"),
      ).toHaveLength(1);
    });

    it("offers Override default value in place of Set value for a variable whose default is in use", async () => {
      setup({ page: "variables" });

      const unsetRow = await findRow("erp_url");
      expect(
        within(unsetRow).getByRole("button", { name: "Set value" }),
      ).toBeInTheDocument();

      const defaultRow = await findRow("slack_api_url");
      expect(
        within(defaultRow).queryByRole("button", { name: "Set value" }),
      ).not.toBeInTheDocument();
      await clickButton(defaultRow, "Override default value");
      const dialog = await screen.findByRole("dialog", {
        name: "Create variable",
      });
      expect(within(dialog).getByLabelText("Name")).toHaveValue(
        "slack_api_url",
      );
    });
  });
});
