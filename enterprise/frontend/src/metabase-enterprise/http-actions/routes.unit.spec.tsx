import { lazyLoaders } from "__support__/lazy-routes";

import { getDataActionRoutes } from "./routes";

describe("Data actions routes of HTTP actions", () => {
  it("resolves every page", async () => {
    const loaders = lazyLoaders(getDataActionRoutes(() => null));

    expect(loaders).toHaveLength(8);

    for (const load of loaders) {
      expect((await load()).Component).toBeDefined();
    }
  });
});
