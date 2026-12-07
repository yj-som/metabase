import {
  renderHookWithProviders,
  renderWithProviders,
  screen,
} from "__support__/ui";
import type { HttpActionStatus } from "metabase-types/api";
import { createMockHttpRequestAction } from "metabase-types/api/mocks";

import { useHttpActionRowDecorator } from "./use-http-action-row-decorator";

function setup() {
  const { result } = renderHookWithProviders(
    () => useHttpActionRowDecorator(),
    {},
  );
  return result;
}

describe("useHttpActionRowDecorator", () => {
  it("shows an HTTP action unlocked", () => {
    const result = setup();

    expect(result.current(createMockHttpRequestAction()).isLocked).toBe(false);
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
});
