import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";
import { useContext } from "react";

import {
  countRequests,
  getRouteRequestBodies,
  setupActionProvidersEndpoint,
  setupCollectionByIdEndpoint,
  setupCollectionsEndpoints,
  setupDataAppGroupPermissionWarningsEndpoint,
  setupDataAppGroupsEndpoint,
  setupDatabasesEndpoints,
  setupHttpRequestItemsEndpoints,
  setupListDataAppsEndpoint,
  setupResolveHttpActionEndpoint,
  setupSettingsEndpoints,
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
import { ROOT_COLLECTION } from "metabase/common/collections/constants";
import { getDataStudioActionRoutes } from "metabase/data-studio/actions/routes";
import { PLUGIN_DATA_APPS, PLUGIN_DEPENDENCIES } from "metabase/plugins";
import { Outlet, Route } from "metabase/router";
import type {
  ActionProvider,
  Collection,
  DataApp,
  HttpRequestSecret,
  HttpRequestVariable,
} from "metabase-types/api";
import {
  createMockCollection,
  createMockSettingDefinition,
  createMockTokenFeatures,
  createMockUser,
} from "metabase-types/api/mocks";

import { getDataActionRoutes } from "../../../routes";
import { SavedHttpActionPage } from "../HttpActionPage";

export type SetupHttpActionPageOpts = {
  initialRoute: string;
  providers: ActionProvider[];
  providersDelayMs?: number;
  /** What `POST /api/ee/http-action/resolve` answers; a page that resolves nothing needs none. */
  resolution?: Parameters<typeof setupResolveHttpActionEndpoint>[0];
  apps?: DataApp[];
  secrets?: HttpRequestSecret[];
  variables?: HttpRequestVariable[];
  isRemoteSyncReadOnly?: boolean;
  /** Turns the dependencies plugin on, with the stub of [[setupDependencyGraphStub]] as the graph. */
  hasDependencies?: boolean;
  /** The Data actions folders the actions are in, besides the root. */
  collections?: Collection[];
  /** How the JWT SSO secret, which signs the user's identity, is set. */
  jwtSecret?: "stored" | "env-var" | "unset";
  hasJwtFeature?: boolean;
};

function DependencyGraphPageStub() {
  const { baseUrl, defaultEntry } = useContext(
    PLUGIN_DEPENDENCIES.DependencyGraphPageContext,
  );
  return (
    <div data-testid="dependency-graph">
      {`The graph of ${defaultEntry?.type} ${defaultEntry?.id} at ${baseUrl}`}
    </div>
  );
}

/**
 * Turns the dependencies plugin on, with a stub of the graph page that says where the graph starts and the URL it
 * navigates under; `reinitialize` turns it off.
 */
export function setupDependencyGraphStub() {
  PLUGIN_DEPENDENCIES.isEnabled = true;
  PLUGIN_DEPENDENCIES.DependencyGraphPage = DependencyGraphPageStub;
}

/**
 * Renders the Data actions routes, with the HTTP action pages the data apps plugin adds, for an admin, with every
 * endpoint the action pages call but the actions' own.
 */
export function setupHttpActionPage({
  initialRoute,
  providers,
  providersDelayMs,
  resolution,
  apps = [],
  secrets = [],
  variables = [],
  isRemoteSyncReadOnly = false,
  hasDependencies = false,
  collections = [],
  jwtSecret = "stored",
  hasJwtFeature = true,
}: SetupHttpActionPageOpts) {
  mockGetBoundingClientRect({ width: 1000, height: 1000 });
  setupCollectionByIdEndpoint({
    collections: [createMockCollection(ROOT_COLLECTION), ...collections],
  });
  // the Data actions list, where leaving an action goes
  setupCollectionsEndpoints({ collections: [] });
  setupDatabasesEndpoints([]);
  setupActionProvidersEndpoint(providers, { delay: providersDelayMs });
  setupHttpRequestItemsEndpoints("secret", secrets);
  setupHttpRequestItemsEndpoints("variable", variables);
  if (resolution !== undefined) {
    setupResolveHttpActionEndpoint(resolution);
  }
  setupSettingsEndpoints([
    createMockSettingDefinition({
      key: "jwt-shared-secret",
      // /api/setting masks a stored secret, and answers null for one an environment variable sets
      value: jwtSecret === "stored" ? "**********cret" : null,
      is_env_setting: jwtSecret === "env-var",
      env_name: jwtSecret === "env-var" ? "MB_JWT_SHARED_SECRET" : undefined,
    }),
  ]);
  setupListDataAppsEndpoint(apps);
  apps.forEach(({ slug }) => {
    setupDataAppGroupsEndpoint(slug, []);
    setupDataAppGroupPermissionWarningsEndpoint(slug, []);
  });
  const state = createMockState({
    currentUser: createMockUser({ is_superuser: true }),
    settings: mockRemoteSyncSettings(isRemoteSyncReadOnly, {
      "token-features": createMockTokenFeatures({ sso_jwt: hasJwtFeature }),
    }),
  });

  if (hasDependencies) {
    setupDependencyGraphStub();
  }
  PLUGIN_DATA_APPS.getDataActionRoutes = getDataActionRoutes;
  PLUGIN_DATA_APPS.HttpActionPage = SavedHttpActionPage;

  const { router, store } = renderWithProviders(
    <Route path="/data-studio">{getDataStudioActionRoutes(Outlet)}</Route>,
    {
      withRouter: true,
      withUndos: true,
      initialRoute,
      storeInitialState: state,
    },
  );

  return { router, store };
}

/**
 * Clicks Save in `container`, and returns the body of the next request that the route named `routeName` answers.
 */
export async function saveAndGetBody(
  routeName: string,
  container: HTMLElement = document.body,
): Promise<unknown> {
  const count = fetchMock.callHistory.calls(routeName).length;
  await userEvent.click(
    within(container).getByRole("button", { name: "Save" }),
  );
  await waitFor(() =>
    expect(fetchMock.callHistory.calls(routeName)).toHaveLength(count + 1),
  );
  return getRouteRequestBodies(routeName)[count];
}

/**
 * Saves a new action: clicks Save, picks a folder with `pickFolder` when given, saves the dialog, and returns the
 * body of the create request.
 */
export async function createAndGetBody(
  pickFolder?: () => Promise<void>,
): Promise<unknown> {
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Save your action",
  });
  if (pickFolder !== undefined) {
    await userEvent.click(
      within(dialog).getByTestId("collection-picker-button"),
    );
    await pickFolder();
  }
  return saveAndGetBody("http-action-post", dialog);
}

/** Picks `option` in the select labeled `label` in `container`; the options open outside it. */
export async function pickOption(
  label: string,
  option: string,
  container: HTMLElement = document.body,
) {
  await userEvent.click(within(container).getByLabelText(label));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

export async function replaceText(element: HTMLElement, text: string) {
  await userEvent.clear(element);
  await userEvent.click(element);
  await userEvent.paste(text);
}

/** Clicks the one button in `container` with the accessible name `name`; fails when there is none or more than one. */
export async function clickButton(
  container: HTMLElement,
  name: string | RegExp,
) {
  await userEvent.click(within(container).getByRole("button", { name }));
}

/** The 400 answer of a server that refuses a request with `errors`, keyed by the field each is about. */
export function refusal(errors: Record<string, string>) {
  return { status: 400, body: { errors } };
}

/** The number of `POST /api/ee/http-action/resolve` requests so far. */
export function getResolveCount() {
  return countRequests("POST", "/api/ee/http-action/resolve");
}
