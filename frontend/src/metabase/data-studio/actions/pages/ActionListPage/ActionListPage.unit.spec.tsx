import userEvent from "@testing-library/user-event";

import { setupEnterpriseOnlyPlugin } from "__support__/enterprise";
import {
  setupActionProvidersEndpoint,
  setupActionsEndpoints,
  setupCollectionByIdEndpoint,
  setupCollectionItemsEndpoint,
  setupCollectionPermissionsGraphEndpoint,
  setupCollectionsEndpoints,
  setupDatabasesEndpoints,
  setupGroupsEndpoint,
} from "__support__/server-mocks";
import { mockSettings } from "__support__/settings";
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
  DataActionListItem,
  Database,
  EnterpriseSettings,
} from "metabase-types/api";
import {
  createMockActionProvider,
  createMockCollection,
  createMockDatabase,
  createMockHttpRequestAction,
  createMockQueryAction,
  createMockTokenFeatures,
  createMockUser,
} from "metabase-types/api/mocks";

import { ActionListPage } from "./ActionListPage";

type SetupOpts = {
  databases?: Database[];
  actions?: DataActionListItem[];
  isAdmin?: boolean;
  remoteSyncType?: EnterpriseSettings["remote-sync-type"];
  hasDataAppsFeature?: boolean;
};

// as the list answers it without the Data apps feature: no definition
const { http_action: _definition, ...LOCKED_HTTP_ACTION } =
  createMockHttpRequestAction({
    id: 21,
    name: "requestDiscount",
    collection_id: null,
  });

const ACTIONS_DATABASE = createMockDatabase({
  native_permissions: "write",
  settings: { "database-enable-actions": true },
});

function setup({
  databases = [ACTIONS_DATABASE],
  actions = [],
  isAdmin = true,
  remoteSyncType,
  hasDataAppsFeature = false,
}: SetupOpts) {
  setupDatabasesEndpoints(databases);
  setupActionsEndpoints(actions);
  setupActionProvidersEndpoint([createMockActionProvider()]);
  setupCollectionsEndpoints({
    collections: [
      createMockCollection({
        id: "root",
        name: "Root",
        namespace: "data-actions",
      }),
    ],
  });

  const state = createMockState({
    settings: mockSettings({
      "remote-sync-type": remoteSyncType,
      "remote-sync-enabled": remoteSyncType != null,
      "token-features": createMockTokenFeatures({
        remote_sync: remoteSyncType != null,
        "data-apps": hasDataAppsFeature,
      }),
    }),
    currentUser: createMockUser({ is_superuser: isAdmin }),
  });
  if (remoteSyncType != null) {
    setupEnterpriseOnlyPlugin("remote_sync");
  }
  if (hasDataAppsFeature) {
    setupEnterpriseOnlyPlugin("data-apps");
  }

  return renderWithProviders(
    <Route path="/data-studio/actions" element={<ActionListPage />} />,
    {
      withRouter: true,
      initialRoute: "/data-studio/actions",
      storeInitialState: state,
    },
  );
}

describe("ActionListPage", () => {
  beforeEach(() => {
    mockGetBoundingClientRect({ width: 1000, height: 1000 });
  });

  afterEach(() => {
    reinitialize();
  });

  it("lists actions without a model at the top level, without a root row", async () => {
    setup({
      actions: [
        createMockQueryAction({
          id: 1,
          name: "Refund order",
          collection_id: null,
        }),
      ],
    });

    expect(await screen.findByText("Refund order")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("library-page")).queryByText("Data actions"),
    ).not.toBeInTheDocument();
  });

  it("shows an empty state without collection rows when there are no actions", async () => {
    setup({});

    const emptyState = await screen.findByTestId("empty-state-row");
    expect(
      within(emptyState).getByText("Queries that change data"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("collection-name")).not.toBeInTheDocument();
  });

  it("offers new actions and collections with native write on an actions-enabled database", async () => {
    setup({});

    await userEvent.click(await screen.findByRole("button", { name: /New/ }));

    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Table", "SQL query", "Collection"]);
  });

  it("opens a table picker to create an action from a table", async () => {
    setup({});
    const collection = createMockCollection({ id: 1 });
    setupCollectionByIdEndpoint({ collections: [collection] });
    setupCollectionItemsEndpoint({ collection, collectionItems: [] });

    await userEvent.click(await screen.findByRole("button", { name: /New/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Table/ }));

    expect(
      await screen.findByText("Pick a table for the action"),
    ).toBeInTheDocument();
  });

  it("does not offer non-admins to create anything", async () => {
    setup({ isAdmin: false });

    expect(
      await screen.findByText("Queries that change data"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /New/ }),
    ).not.toBeInTheDocument();
  });

  it("offers HTTP request and From a template… after the query items with the feature", async () => {
    setup({ hasDataAppsFeature: true });

    await userEvent.click(await screen.findByRole("button", { name: /New/ }));

    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Table",
      "SQL query",
      "HTTP request",
      "From a template…",
      "Collection",
    ]);
    expect(
      within(menu).getByRole("menuitem", { name: /HTTP request/ }),
    ).toHaveAttribute("href", "/data-studio/actions/new/http");
  });

  it("opens the template picked from the New menu", async () => {
    const { router } = setup({ hasDataAppsFeature: true });

    await userEvent.click(await screen.findByRole("button", { name: /New/ }));
    await userEvent.click(
      screen.getByRole("menuitem", { name: /From a template…/ }),
    );
    await userEvent.click(
      await within(screen.getByRole("dialog")).findByText("Post a message"),
    );

    await waitFor(() =>
      expect(router?.location.pathname).toBe(
        "/data-studio/actions/new/template/slack/post_message",
      ),
    );
  });

  it("doesn't offer HTTP actions without the feature", async () => {
    setup({});

    await userEvent.click(await screen.findByRole("button", { name: /New/ }));

    expect(
      screen.queryByRole("menuitem", { name: /HTTP request/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /From a template/ }),
    ).not.toBeInTheDocument();
  });

  it.each([
    { hasDataAppsFeature: false, items: ["Collection"] },
    {
      hasDataAppsFeature: true,
      items: ["HTTP request", "From a template…", "Collection"],
    },
  ])(
    "offers $items without an actions-enabled database when the feature is $hasDataAppsFeature",
    async ({ hasDataAppsFeature, items }) => {
      setup({
        databases: [
          createMockDatabase({
            native_permissions: "write",
            settings: { "database-enable-actions": false },
          }),
        ],
        hasDataAppsFeature,
      });

      await userEvent.click(await screen.findByRole("button", { name: /New/ }));

      expect(
        screen.getAllByRole("menuitem").map((item) => item.textContent),
      ).toEqual(items);
    },
  );

  it("shows the Actions, Secrets, Variables and Identity tabs with the feature, and no tabs without it", async () => {
    setup({ hasDataAppsFeature: true });

    expect(
      (await screen.findAllByRole("tab")).map((tab) => tab.textContent),
    ).toEqual(["Actions", "Secrets", "Variables", "Identity"]);
    expect(screen.getByRole("tab", { name: "Actions" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it.each([
    { hasDataAppsFeature: false, isAdmin: true },
    { hasDataAppsFeature: true, isAdmin: false },
  ])(
    "shows no tabs when the feature is $hasDataAppsFeature and the user is an admin: $isAdmin",
    async ({ hasDataAppsFeature, isAdmin }) => {
      setup({ hasDataAppsFeature, isAdmin });

      expect(
        await screen.findByText("Queries that change data"),
      ).toBeInTheDocument();
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    },
  );

  it("shows HTTP actions as locked rows without the feature, with no link and no checkbox", async () => {
    setup({ actions: [LOCKED_HTTP_ACTION] });

    const name = await screen.findByText("requestDiscount");
    const row = screen.getByRole("row", { name: /requestDiscount/ });
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
    expect(within(row).getByLabelText("lock icon")).toBeInTheDocument();
    expect(within(row).getByRole("checkbox")).toBeDisabled();

    await userEvent.hover(name);
    expect(
      await screen.findByText("Needs the Data apps feature"),
    ).toBeInTheDocument();
  });

  it("shows an HTTP action with its status badge, linking to its page, with the feature", async () => {
    setup({
      actions: [
        createMockHttpRequestAction({
          id: 21,
          name: "requestDiscount",
          collection_id: null,
          status: { status: "needs-setup", reasons: [] },
        }),
      ],
      hasDataAppsFeature: true,
    });

    const link = await screen.findByRole("link", { name: /requestDiscount/ });
    expect(link).toHaveAttribute("href", "/data-studio/actions/21");
    expect(within(link).getByText("Needs setup")).toBeInTheDocument();
    expect(within(link).getByLabelText("globe icon")).toBeInTheDocument();
  });

  it("offers only Collection without an actions-enabled database, and still links to the archive", async () => {
    setup({
      databases: [
        createMockDatabase({
          native_permissions: "write",
          settings: { "database-enable-actions": false },
        }),
      ],
    });

    expect(
      await screen.findByText("Queries that change data"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "New action" }),
    ).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Data action options" }),
    );
    expect(
      screen.getByRole("menuitem", { name: /View archived actions/ }),
    ).toBeInTheDocument();
  });

  it.each([undefined, "read-only"] as const)(
    "opens the permissions of the data actions root from the page menu with remote sync %s",
    async (remoteSyncType) => {
      setupGroupsEndpoint([]);
      setupCollectionPermissionsGraphEndpoint({ revision: 1, groups: {} });
      setup({ remoteSyncType });

      await userEvent.click(
        await screen.findByRole("button", { name: "Data action options" }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: /Change permissions/ }),
      );

      expect(
        await within(screen.getByRole("dialog")).findByRole("heading", {
          name: "Permissions for Root",
        }),
      ).toBeInTheDocument();
    },
  );

  it("does not offer non-admins to change the permissions of data actions", async () => {
    setup({ isAdmin: false });

    await userEvent.click(
      await screen.findByRole("button", { name: "Data action options" }),
    );

    expect(
      screen.getByRole("menuitem", { name: /View archived actions/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /Change permissions/ }),
    ).not.toBeInTheDocument();
  });
});
