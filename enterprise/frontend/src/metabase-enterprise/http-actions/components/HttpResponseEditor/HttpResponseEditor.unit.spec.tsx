import userEvent from "@testing-library/user-event";

import { screen, within } from "__support__/ui";
import type {
  ActionTestResult,
  HttpActionDefinition,
} from "metabase-types/api";
import { createMockActionTestResult } from "metabase-types/api/mocks";

import { toFormValues } from "../../hooks/use-http-request-form";
import type { FormErrors } from "../HttpActionForm";
import { renderFormFields } from "../HttpActionForm/tests/setup";

import { HttpResponseEditor } from "./HttpResponseEditor";

const LOOKUP_DEAL: HttpActionDefinition = {
  request: {
    method: "GET",
    url: "https://crm.acme.com/deals/{{params.deal_id}}",
  },
  response: { result: { id: "string" } },
};

type SetupOpts = {
  definition?: HttpActionDefinition;
  cacheTtlSeconds?: number;
  cacheRefusal?: string;
  testRun?: ActionTestResult;
  errors?: FormErrors;
};

function setup({
  definition = LOOKUP_DEAL,
  cacheTtlSeconds,
  cacheRefusal,
  testRun,
  errors = {},
}: SetupOpts = {}) {
  const cache =
    cacheTtlSeconds !== undefined
      ? { ttl_seconds: cacheTtlSeconds }
      : undefined;
  renderFormFields(
    <HttpResponseEditor
      testRun={testRun}
      isTestRunStale={false}
      action={undefined}
      cacheRefusal={cacheRefusal}
    />,
    {
      initialValues: toFormValues("lookupDeal", {
        ...definition,
        response: { ...definition.response, cache },
      }),
      errors,
    },
  );
}

function getCacheRegion() {
  return screen.getByRole("region", { name: "Cache" });
}

function getCacheInput() {
  return within(getCacheRegion()).getByRole("textbox", {
    name: "Reuse a successful result for",
  });
}

function withRequest(
  request: Partial<HttpActionDefinition["request"]>,
): HttpActionDefinition {
  return { ...LOOKUP_DEAL, request: { ...LOOKUP_DEAL.request, ...request } };
}

describe("HttpResponseEditor success statuses", () => {
  it("lists what the server refuses about one of the statuses under them", () => {
    setup({
      errors: {
        "http_action.response.success_status[0]": "should be at most 599",
      },
    });

    expect(
      within(
        screen.getByRole("region", { name: "Success statuses" }),
      ).getByText("should be at most 599"),
    ).toBeInTheDocument();
  });
});

describe("HttpResponseEditor cache", () => {
  it("is off by default", () => {
    setup();

    expect(getCacheInput()).toHaveValue("");
    expect(getCacheInput()).toHaveAttribute("placeholder", "Off");
    expect(getCacheInput()).toBeEnabled();
  });

  it("shows the seconds an action caches for", () => {
    setup({ cacheTtlSeconds: 300 });

    expect(getCacheInput()).toHaveValue("300");
  });

  it("says that a shared result tells a viewer someone read the same parameters, and how to keep results per user", () => {
    setup();

    expect(getCacheRegion()).toHaveTextContent(
      "a shared result tells a viewer that someone read the same parameters within that time",
    );
    expect(getCacheRegion()).toHaveTextContent(
      "send the user's identity or use {{user.id}}",
    );
  });

  it("disables the cache while the server's check says the request can't have one, with its reason", () => {
    const reason = "A PUT request writes, so it can't cache its result.";
    setup({ definition: withRequest({ method: "PUT" }), cacheRefusal: reason });

    expect(getCacheInput()).toBeDisabled();
    expect(within(getCacheRegion()).getByText(reason)).toBeInTheDocument();
  });

  it("leaves the cache enabled while the server refuses the draft, and shows its error at http_action.response.cache", () => {
    const message =
      "A GraphQL mutation or subscription writes, so it can't cache its result.";
    setup({
      definition: withRequest({
        method: "POST",
        body: { type: "graphql", query: "mutation { issueCreate { id } }" },
      }),
      errors: { "http_action.response.cache": message },
    });

    expect(getCacheInput()).toBeEnabled();
    expect(within(getCacheRegion()).getByText(message)).toBeInTheDocument();
  });

  it("keeps a cache that the request can't have editable, so it can be cleared", () => {
    setup({
      definition: withRequest({ method: "PUT" }),
      cacheTtlSeconds: 60,
      cacheRefusal: "A PUT request writes, so it can't cache its result.",
    });

    expect(getCacheInput()).toBeEnabled();
  });

  it.each([
    {
      request: "a POST with a JSON body",
      definition: withRequest({
        method: "POST",
        body: { type: "json", content: { id: "{{params.deal_id}}" } },
      }),
      warningCount: 1,
    },
    {
      request: "a GraphQL query",
      definition: withRequest({
        method: "POST",
        body: { type: "graphql", query: "{ mutationLog { id } }" },
      }),
      warningCount: 0,
    },
    { request: "a GET", definition: LOOKUP_DEAL, warningCount: 0 },
  ])(
    "warns $warningCount times that only a read should cache, for $request",
    ({ definition, warningCount }) => {
      setup({ definition, cacheTtlSeconds: 60 });

      expect(getCacheInput()).toBeEnabled();
      expect(
        within(getCacheRegion()).queryAllByText(
          "Only cache a request that reads, such as a GraphQL query.",
        ),
      ).toHaveLength(warningCount);
    },
  );

  it("notes an upstream Cache-Control after a test, which the setting overrides", () => {
    setup({
      cacheTtlSeconds: 60,
      testRun: createMockActionTestResult({
        response: {
          status: 200,
          headers: { "Cache-Control": "public, max-age=30" },
          body: "{}",
          truncated: false,
        },
      }),
    });

    expect(
      within(getCacheRegion()).getByText(
        "The last test response says Cache-Control: max-age=30. The setting here overrides it.",
      ),
    ).toBeInTheDocument();
  });
});

describe("HttpResponseEditor result fields", () => {
  it("says in plain text that the app gets an empty result until a field is added, which brings the column names", async () => {
    setup({ definition: { ...LOOKUP_DEAL, response: {} } });
    const result = screen.getByRole("region", { name: "Result" });
    const emptyMessage = "No result fields. The app gets an empty result.";

    expect(within(result).getByText(emptyMessage)).toBeInTheDocument();
    expect(
      within(result).queryByRole("img", { name: "Empty dashboard" }),
    ).not.toBeInTheDocument();
    expect(within(result).queryByText("Path")).not.toBeInTheDocument();

    await userEvent.click(
      within(result).getByRole("button", { name: /Add field/ }),
    );

    expect(within(result).queryByText(emptyMessage)).not.toBeInTheDocument();
    expect(within(result).getByText("Path")).toBeInTheDocument();
  });
});

describe("HttpResponseEditor result path picker", () => {
  it("shows only the first 10 items of a list", async () => {
    setup({
      testRun: createMockActionTestResult({
        response: {
          status: 200,
          headers: {},
          body: JSON.stringify({
            items: Array.from({ length: 50 }, (_, id) => ({ id })),
          }),
          truncated: false,
        },
      }),
    });

    await userEvent.click(
      within(screen.getByRole("region", { name: "Result" })).getByRole(
        "button",
        { name: "Pick from the last test response" },
      ),
    );

    expect(
      await screen.findByRole("button", { name: "items[9]" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "items[9].id" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "items[10]" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("and 40 more")).toBeInTheDocument();
  });

  it("opens on a deeply nested response and keeps the editor on screen", async () => {
    const depth = 1000;
    setup({
      testRun: createMockActionTestResult({
        response: {
          status: 200,
          headers: {},
          body: "[".repeat(depth) + "1" + "]".repeat(depth),
          truncated: false,
        },
      }),
    });

    await userEvent.click(
      within(screen.getByRole("region", { name: "Result" })).getByRole(
        "button",
        { name: "Pick from the last test response" },
      ),
    );

    expect(
      await screen.findByRole("button", { name: "[0]" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Result" })).toBeInTheDocument();
  });

  it("offers paths 20 levels deep, and shows what is deeper as a value", async () => {
    const depth = 25;
    setup({
      testRun: createMockActionTestResult({
        response: {
          status: 200,
          headers: {},
          body: "[".repeat(depth) + "1" + "]".repeat(depth),
          truncated: false,
        },
      }),
    });

    await userEvent.click(
      within(screen.getByRole("region", { name: "Result" })).getByRole(
        "button",
        { name: "Pick from the last test response" },
      ),
    );

    expect(
      await screen.findByRole("button", { name: "[0]".repeat(20) }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "[0]".repeat(21) }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("[[[[[1]]]]]")).toBeInTheDocument();
  });

  it("shows only the first 100 fields of an object", async () => {
    setup({
      testRun: createMockActionTestResult({
        response: {
          status: 200,
          headers: {},
          body: JSON.stringify(
            Object.fromEntries(
              Array.from({ length: 150 }, (_, index) => [`f${index}`, index]),
            ),
          ),
          truncated: false,
        },
      }),
    });

    await userEvent.click(
      within(screen.getByRole("region", { name: "Result" })).getByRole(
        "button",
        { name: "Pick from the last test response" },
      ),
    );

    expect(
      await screen.findByRole("button", { name: "f99" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "f100" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("and 50 more")).toBeInTheDocument();
  });
});
