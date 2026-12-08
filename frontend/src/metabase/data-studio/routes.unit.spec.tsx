import fetchMock from "fetch-mock";

import { setupEnterpriseOnlyPlugin } from "__support__/enterprise";
import { lazyLoaders } from "__support__/lazy-routes";
import {
  setupActionProvidersEndpoint,
  setupHttpActionsEndpoints,
  setupHttpRequestItemsEndpoints,
  setupListDataAppsEndpoint,
  setupSettingsEndpoints,
  setupStatefulSettingsEndpoints,
  setupUserKeyValueEndpoints,
} from "__support__/server-mocks";
import { mockSettings } from "__support__/settings";
import { createMockState } from "__support__/state";
import { act, renderWithProviders, screen } from "__support__/ui";
import { delay } from "__support__/utils";
import { reinitialize } from "metabase/plugins";
import { Outlet, Route } from "metabase/router";
import * as Urls from "metabase/urls";
import { defer } from "metabase/utils/promise";
import {
  createMockHttpRequestEnv,
  createMockHttpRequestSecret,
  createMockTokenFeatures,
  createMockUser,
} from "metabase-types/api/mocks";

import {
  DataStudioIndexRedirect,
  getDataStudioLibraryRedirects,
  getDataStudioRoutes,
} from "./routes";

const Guard = () => null;
describe("data-studio routes", () => {
  it("resolves every page", async () => {
    const loaders = lazyLoaders(getDataStudioRoutes(Guard));

    // Includes the transform, data model, glossary, settings, snippet and
    // action routes, which this tree nests.
    expect(loaders).toHaveLength(54);

    for (const load of loaders) {
      expect((await load()).Component).toBeDefined();
    }
  });
});

function setupIndexRedirect({
  hasSeenGuide,
  isAdmin = false,
  transformsLoading,
}: {
  hasSeenGuide: boolean | Promise<boolean>;
  isAdmin?: boolean;
  transformsLoading?: Promise<void>;
}) {
  if (typeof hasSeenGuide === "boolean") {
    setupUserKeyValueEndpoints({
      namespace: "data_studio",
      key: "hasSeenGuide",
      value: hasSeenGuide,
    });
  } else {
    fetchMock.get(
      "path:/api/user-key-value/namespace/data_studio/key/hasSeenGuide",
      async () =>
        new Response(JSON.stringify(await hasSeenGuide), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
  }

  return renderWithProviders(
    <Route path="/">
      <Route path="data-studio">
        <Route index element={<DataStudioIndexRedirect />} />
        <Route path="guide" element={<div data-testid="guide-page" />} />
        <Route path="data" element={<div data-testid="data-index" />} />
        <Route path="library" element={<div data-testid="library-index" />} />
        {transformsLoading ? (
          <Route
            path="transforms"
            lazy={async () => {
              await transformsLoading;
              return {
                Component: () => <div data-testid="transforms-index" />,
              };
            }}
          />
        ) : (
          <Route
            path="transforms"
            element={<div data-testid="transforms-index" />}
          />
        )}
      </Route>
    </Route>,
    {
      withRouter: true,
      initialRoute: "/data-studio",
      storeInitialState: createMockState({
        currentUser: createMockUser({ is_superuser: isAdmin }),
      }),
    },
  );
}

describe("Data Studio index redirect", () => {
  it("sends first-time visitors to the guide without recording the visit itself", async () => {
    setupIndexRedirect({ hasSeenGuide: false, isAdmin: true });

    expect(await screen.findByTestId("guide-page")).toBeInTheDocument();
    expect(screen.queryByTestId("data-index")).not.toBeInTheDocument();
  });

  it("sends returning admins to their data index", async () => {
    setupIndexRedirect({ hasSeenGuide: true, isAdmin: true });

    expect(await screen.findByTestId("data-index")).toBeInTheDocument();
    expect(screen.queryByTestId("guide-page")).not.toBeInTheDocument();
  });

  it("sends returning non-admins to their computed index", async () => {
    setupIndexRedirect({ hasSeenGuide: true });

    expect(await screen.findByTestId("library-index")).toBeInTheDocument();
    expect(screen.queryByTestId("guide-page")).not.toBeInTheDocument();
  });

  it("lets a navigation the user already started finish", async () => {
    const hasSeenGuide = defer<boolean>();
    const transformsModule = defer<void>();
    const { router } = setupIndexRedirect({
      hasSeenGuide: hasSeenGuide.promise,
      isAdmin: true,
      transformsLoading: transformsModule.promise,
    });

    act(() => router?.navigate("/data-studio/transforms"));

    // The redirect resolves while the lazy route is still loading.
    hasSeenGuide.resolve(false);
    await delay(0);

    transformsModule.resolve();

    expect(await screen.findByTestId("transforms-index")).toBeInTheDocument();
    expect(screen.queryByTestId("guide-page")).not.toBeInTheDocument();
  });
});

type SetupDataStudioRouteOpts = {
  initialRoute: string;
  hasDataAppsPlugin?: boolean;
  hasDataAppsFeature?: boolean;
};

function setupDataStudioRoute({
  initialRoute,
  hasDataAppsPlugin = false,
  hasDataAppsFeature = false,
}: SetupDataStudioRouteOpts) {
  setupHttpActionsEndpoints([]);
  setupActionProvidersEndpoint([]);
  setupListDataAppsEndpoint([]);
  setupUserKeyValueEndpoints({
    namespace: "data_studio",
    key: "isNavbarOpened",
    value: true,
  });
  const settings = mockSettings({
    "has-user-setup": true,
    "token-features": createMockTokenFeatures({
      "data-apps": hasDataAppsFeature,
    }),
  });
  // the pages of the Secrets, Variables and Identity tabs, and of a secret and a variable
  setupHttpRequestItemsEndpoints("secret", [createMockHttpRequestSecret()]);
  setupHttpRequestItemsEndpoints("env", [createMockHttpRequestEnv()]);
  setupStatefulSettingsEndpoints(settings.values);
  setupSettingsEndpoints([]);
  if (hasDataAppsPlugin) {
    setupEnterpriseOnlyPlugin("data-apps");
  }

  renderWithProviders(<Route path="/">{getDataStudioRoutes(Outlet)}</Route>, {
    withRouter: true,
    initialRoute,
    storeInitialState: createMockState({
      currentUser: createMockUser({ is_superuser: true }),
      settings,
    }),
  });
}

describe("Data Studio data apps route", () => {
  it("shows the data apps upsell to admins without the data apps plugin", async () => {
    setupDataStudioRoute({ initialRoute: Urls.dataStudioDataApps() });

    expect(
      await screen.findByRole("heading", { name: "Build data apps" }),
    ).toBeInTheDocument();
  });
});

describe("Data Studio HTTP action routes under Data actions", () => {
  afterEach(() => {
    reinitialize();
  });

  const PAGES = [
    {
      route: "/data-studio/actions/secrets",
      testId: "http-action-secrets-page",
    },
    {
      route: "/data-studio/actions/variables",
      testId: "http-action-variables-page",
    },
    {
      route: "/data-studio/actions/identity",
      testId: "http-action-identity-page",
    },
    {
      route: "/data-studio/actions/secrets/1",
      testId: "http-request-value-page",
    },
    {
      route: "/data-studio/actions/secrets/new",
      testId: "http-request-value-page",
    },
    {
      route: "/data-studio/actions/variables/1",
      testId: "http-request-value-page",
    },
    {
      route: "/data-studio/actions/variables/new",
      testId: "http-request-value-page",
    },
  ];

  it.each(PAGES)(
    "resolves $route with the feature",
    async ({ route, testId }) => {
      setupDataStudioRoute({
        initialRoute: route,
        hasDataAppsPlugin: true,
        hasDataAppsFeature: true,
      });

      expect(await screen.findByTestId(testId)).toBeInTheDocument();
    },
  );

  it.each(PAGES)(
    "doesn't resolve $route without it",
    async ({ route, testId }) => {
      setupDataStudioRoute({ initialRoute: route, hasDataAppsPlugin: true });

      expect(await screen.findByText("Action not found.")).toBeInTheDocument();
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    },
  );

  it("no longer serves /data-studio/http-actions", async () => {
    setupDataStudioRoute({
      initialRoute: "/data-studio/http-actions",
      hasDataAppsPlugin: true,
      hasDataAppsFeature: true,
    });

    expect(
      await screen.findByText("The page you asked for couldn't be found."),
    ).toBeInTheDocument();
  });
});

describe("Data Studio library redirects", () => {
  it.each([
    ["/data-studio/library/snippets/5", "/data-studio/snippets/5"],
    ["/data-studio/library/actions/7/run", "/data-studio/actions/7/run"],
  ])("redirects %s to %s", async (initialRoute, expectedPathname) => {
    const { router } = renderWithProviders(
      <Route path="/">
        {getDataStudioLibraryRedirects()}
        <Route path="*" element={<div data-testid="target" />} />
      </Route>,
      { withRouter: true, initialRoute },
    );

    expect(await screen.findByTestId("target")).toBeInTheDocument();
    expect(router?.location.pathname).toBe(expectedPathname);
  });
});
