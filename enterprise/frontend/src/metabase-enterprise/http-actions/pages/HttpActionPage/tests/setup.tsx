import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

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
import { PLUGIN_DATA_APPS } from "metabase/plugins";
import { Outlet, Route } from "metabase/router";
import type {
  ActionProvider,
  Collection,
  DataApp,
  DataAppGroup,
  DataAppGroupPermissionWarning,
  HttpRequestEnv,
  HttpRequestSecret,
} from "metabase-types/api";
import { createMockCollection, createMockUser } from "metabase-types/api/mocks";

import { getDataActionRoutes } from "../../../routes";
import { SavedHttpActionPage } from "../HttpActionPage";

export type SetupHttpActionPageOpts = {
  initialRoute: string;
  providers: ActionProvider[];
  providersDelayMs?: number;
  /** What `POST /api/ee/http-action/resolve` answers; a page that resolves nothing needs none. */
  resolution?: Parameters<typeof setupResolveHttpActionEndpoint>[0];
  apps?: DataApp[];
  /** Each app's groups, by slug; none by default. */
  appGroups?: Record<string, DataAppGroup[]>;
  /** Each app's permission warnings, by slug; none by default. */
  appWarnings?: Record<string, DataAppGroupPermissionWarning[]>;
  secrets?: HttpRequestSecret[];
  envs?: HttpRequestEnv[];
  isRemoteSyncReadOnly?: boolean;
  /** The Data actions folders the actions are in, besides the root. */
  collections?: Collection[];
};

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
  appGroups = {},
  appWarnings = {},
  secrets = [],
  envs = [],
  isRemoteSyncReadOnly = false,
  collections = [],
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
  setupHttpRequestItemsEndpoints("env", envs);
  if (resolution !== undefined) {
    setupResolveHttpActionEndpoint(resolution);
  }
  setupListDataAppsEndpoint(apps);
  apps.forEach(({ slug }) => {
    setupDataAppGroupsEndpoint(slug, appGroups[slug] ?? []);
    setupDataAppGroupPermissionWarningsEndpoint(slug, appWarnings[slug] ?? []);
  });
  const state = createMockState({
    currentUser: createMockUser({ is_superuser: true }),
    settings: mockRemoteSyncSettings(isRemoteSyncReadOnly),
  });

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

/** Clicks Save, and returns the body of the next request that the route named `routeName` answers. */
export async function saveAndGetBody(routeName: string): Promise<unknown> {
  const count = fetchMock.callHistory.calls(routeName).length;
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(fetchMock.callHistory.calls(routeName)).toHaveLength(count + 1),
  );
  return getRouteRequestBodies(routeName)[count];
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
