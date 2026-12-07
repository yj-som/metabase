import fetchMock from "fetch-mock";

import {
  setupActionEndpoints,
  setupHttpActionsEndpoints,
} from "__support__/server-mocks";
import { renderWithProviders, screen } from "__support__/ui";
import { PLUGIN_DATA_APPS, reinitialize } from "metabase/plugins";
import { Route } from "metabase/router";
import type { WritebackActionId } from "metabase-types/api";
import {
  createMockHttpRequestAction,
  createMockQueryAction,
} from "metabase-types/api/mocks";

import { ActionPageDispatcher } from "./ActionPageDispatcher";

jest.mock("../ActionDefinitionPage", () => ({
  ActionDefinitionPage: () => <div>The query action page</div>,
}));

type HttpActionPageProps = {
  actionId: WritebackActionId;
  tab: string | undefined;
};

function HttpActionPageStub({ actionId, tab }: HttpActionPageProps) {
  return (
    <div>
      The HTTP action page of {actionId} at {tab ?? "its definition"}
    </div>
  );
}

type SetupOpts = {
  initialRoute: string;
  hasHttpActionPage?: boolean;
};

function setup({ initialRoute, hasHttpActionPage = true }: SetupOpts) {
  if (hasHttpActionPage) {
    PLUGIN_DATA_APPS.HttpActionPage = HttpActionPageStub;
  }

  renderWithProviders(
    <Route path="/data-studio/actions">
      <Route path=":actionId" element={<ActionPageDispatcher />} />
      <Route path=":actionId/:tab" element={<ActionPageDispatcher />} />
    </Route>,
    { withRouter: true, initialRoute },
  );
}

describe("ActionPageDispatcher", () => {
  afterEach(() => {
    reinitialize();
  });

  it("opens an HTTP action's page at /data-studio/actions/:id", async () => {
    setupHttpActionsEndpoints([createMockHttpRequestAction({ id: 7 })]);
    setup({ initialRoute: "/data-studio/actions/7" });

    expect(
      await screen.findByText("The HTTP action page of 7 at its definition"),
    ).toBeInTheDocument();
  });

  it("opens a query action's page there", async () => {
    setupActionEndpoints(createMockQueryAction({ id: 8 }));
    setup({ initialRoute: "/data-studio/actions/8" });

    expect(
      await screen.findByText("The query action page"),
    ).toBeInTheDocument();
  });

  it("opens an HTTP action's Test tab at /data-studio/actions/:id/test", async () => {
    setupHttpActionsEndpoints([createMockHttpRequestAction({ id: 7 })]);
    setup({ initialRoute: "/data-studio/actions/7/test" });

    expect(
      await screen.findByText("The HTTP action page of 7 at test"),
    ).toBeInTheDocument();
  });

  it("shows the error for an HTTP action without the feature", async () => {
    fetchMock.get("path:/api/action/7", {
      status: 402,
      body: { message: "HTTP actions need the Data apps feature." },
    });
    setup({ initialRoute: "/data-studio/actions/7", hasHttpActionPage: false });

    expect(
      await screen.findByText("HTTP actions need the Data apps feature."),
    ).toBeInTheDocument();
  });

  it("doesn't open a query action's page at a tab it doesn't have", async () => {
    setupActionEndpoints(createMockQueryAction({ id: 8 }));
    setup({ initialRoute: "/data-studio/actions/8/test" });

    expect(
      await screen.findByText("The page you asked for couldn't be found."),
    ).toBeInTheDocument();
    expect(screen.queryByText("The query action page")).not.toBeInTheDocument();
  });
});
