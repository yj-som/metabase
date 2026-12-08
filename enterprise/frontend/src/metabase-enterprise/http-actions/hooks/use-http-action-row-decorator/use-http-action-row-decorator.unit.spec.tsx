import { renderHookWithProviders } from "__support__/ui";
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

  it("shows no badge for an OK action", () => {
    const result = setup();

    expect(
      result.current(
        createMockHttpRequestAction({ status: { status: "ok", reasons: [] } }),
      ).badge,
    ).toBeNull();
  });
});
