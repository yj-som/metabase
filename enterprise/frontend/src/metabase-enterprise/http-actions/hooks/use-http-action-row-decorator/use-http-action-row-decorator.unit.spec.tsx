import fetchMock from "fetch-mock";

import { setupActionProvidersEndpoint } from "__support__/server-mocks";
import { createMockState } from "__support__/state";
import {
  renderHookWithProviders,
  renderWithProviders,
  screen,
  waitFor,
} from "__support__/ui";
import type { HttpActionStatus } from "metabase-types/api";
import {
  createMockActionProvider,
  createMockHttpProviderAction,
  createMockHttpRequestAction,
  createMockUser,
} from "metabase-types/api/mocks";

import { useHttpActionRowDecorator } from "./use-http-action-row-decorator";

type SetupOpts = {
  isAdmin?: boolean;
};

function setup({ isAdmin = true }: SetupOpts = {}) {
  setupActionProvidersEndpoint([createMockActionProvider()]);
  const { result } = renderHookWithProviders(
    () => useHttpActionRowDecorator(),
    {
      storeInitialState: createMockState({
        currentUser: createMockUser({ is_superuser: isAdmin }),
      }),
    },
  );
  return result;
}

describe("useHttpActionRowDecorator", () => {
  it("shows an HTTP request action with the globe icon, unlocked", () => {
    const result = setup();

    expect(result.current(createMockHttpRequestAction())).toMatchObject({
      icon: "globe",
      isLocked: false,
    });
  });

  it("shows a template action with its provider's icon", async () => {
    const result = setup();

    await waitFor(() =>
      expect(result.current(createMockHttpProviderAction()).icon).toBe("slack"),
    );
  });

  it.each<{ status: HttpActionStatus["status"]; label: string }>([
    { status: "needs-setup", label: "Needs setup" },
    { status: "broken", label: "Broken" },
  ])("shows the $label badge", ({ status, label }) => {
    const result = setup();

    const { badge } = result.current(
      createMockHttpRequestAction({ status: { status, reasons: [] } }),
    );
    renderWithProviders(<>{badge}</>);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("shows no badge for an OK action", () => {
    const result = setup();

    expect(
      result.current(
        createMockHttpRequestAction({ status: { status: "ok", reasons: [] } }),
      ).badge,
    ).toBeNull();
  });

  it("doesn't read the templates for a non-admin, who can't", () => {
    setup({ isAdmin: false });

    expect(
      fetchMock.callHistory.called("path:/api/ee/http-action/template"),
    ).toBe(false);
  });
});
