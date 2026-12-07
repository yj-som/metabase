import { hasHttpActionPageTabErrors } from "./tabs";

describe("hasHttpActionPageTabErrors", () => {
  it.each([
    { key: "http_action.request", tab: "definition", other: "response" },
    { key: "http_action.request.url", tab: "definition", other: "response" },
    { key: "http_action.response", tab: "response", other: "definition" },
  ] as const)(
    "marks the $tab tab, and not the $other tab, for an error at $key",
    ({ key, tab, other }) => {
      const errors = { [key]: "Not valid." };

      expect(hasHttpActionPageTabErrors(tab, errors)).toBe(true);
      expect(hasHttpActionPageTabErrors(other, errors)).toBe(false);
    },
  );
});
