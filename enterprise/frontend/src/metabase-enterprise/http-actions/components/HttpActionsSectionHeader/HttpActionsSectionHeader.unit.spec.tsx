import { renderWithProviders, screen } from "__support__/ui";
import { Route } from "metabase/router";

import { HttpActionsSectionHeader } from "./HttpActionsSectionHeader";

describe("HttpActionsSectionHeader", () => {
  it.each([
    { tab: "Actions", href: "/data-studio/actions" },
    { tab: "Secrets", href: "/data-studio/actions/secrets" },
    { tab: "Variables", href: "/data-studio/actions/variables" },
    { tab: "Identity", href: "/data-studio/actions/identity" },
  ])(
    "selects the $tab tab at its URL with a trailing slash, and links it to $href",
    ({ tab, href }) => {
      renderWithProviders(
        <Route path="*" element={<HttpActionsSectionHeader />} />,
        { withRouter: true, initialRoute: `${href}/` },
      );

      expect(
        screen
          .getAllByRole("tab", { selected: true })
          .map((selected) => selected.getAttribute("aria-label")),
      ).toEqual([tab]);
      expect(screen.getByRole("tab", { name: tab })).toHaveAttribute(
        "href",
        href,
      );
    },
  );
});
