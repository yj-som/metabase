import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

import {
  getRouteRequestBodies,
  parseRequestBody,
  setupCreateHttpActionEndpoint,
  setupHttpActionsEndpoints,
  setupPropertiesEndpoints,
  setupRemoteSyncSettingsEndpoint,
  setupTestActionEndpoint,
} from "__support__/server-mocks";
import { act, screen, waitFor, within } from "__support__/ui";
import { delay } from "__support__/utils";
import type { CollectionPickerModalProps } from "metabase/common/components/Pickers/CollectionPicker/CollectionPickerModal";
import { reinitialize } from "metabase/plugins";
import { settingsApi } from "metabase/settings";
import { defer } from "metabase/utils/promise";
import { remoteSyncApi } from "metabase-enterprise/api";
import type {
  HttpActionDefinition,
  HttpActionDraft,
  HttpActionParameter,
  HttpRequestAction,
} from "metabase-types/api";
import {
  createMockActionProvider,
  createMockActionTestResponse,
  createMockActionTestResult,
  createMockCollection,
  createMockDataApp,
  createMockHttpRequestAction,
  createMockHttpRequestSecret,
  createMockSettings,
  createMockTokenFeatures,
  createMockUpdateRemoteSyncSettingsResponse,
} from "metabase-types/api/mocks";

import {
  type SetupHttpActionPageOpts,
  clickButton,
  createAndGetBody,
  getResolveCount,
  pickOption,
  refusal,
  replaceText,
  saveAndGetBody,
  setupHttpActionPage,
} from "./tests/setup";

// the picker is tested on its own; here it only has to pick a folder
jest.mock("metabase/common/components/Pickers/CollectionPicker", () => ({
  CollectionPickerModal: ({ onChange }: CollectionPickerModalProps) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          id: 12,
          name: "Discounts",
          model: "collection",
          can_write: true,
        })
      }
    >
      Pick the Discounts folder
    </button>
  ),
}));

const REQUEST_DISCOUNT = createMockHttpRequestAction({
  id: 1,
  name: "requestDiscount",
  http_action: {
    parameters: [
      { slug: "deal_id", type: "integer", required: true },
      { slug: "legacy", type: "string" },
    ],
    secrets: ["crm_api_token"],
    variables: ["crm_base_url"],
    request: {
      method: "POST",
      url: "{{variables.crm_base_url}}/deals/{{params.deal_id}}",
      headers: { Authorization: "Bearer {{secrets.crm_api_token}}" },
      body: { type: "json", content: { source: "metabase" } },
    },
    response: {
      result: { request_id: { path: "data.id", type: "string" } },
    },
  },
});

const WITH_INTEGER_DEFAULT = createMockHttpRequestAction({
  ...REQUEST_DISCOUNT,
  http_action: {
    ...REQUEST_DISCOUNT.http_action,
    parameters: [{ slug: "deal_id", type: "integer", default: 5 }],
  },
});

const WITH_LIST_PARAMETERS = createMockHttpRequestAction({
  ...REQUEST_DISCOUNT,
  http_action: {
    parameters: [
      {
        slug: "deal_ids",
        name: "Deals",
        type: "list",
        items: { type: "integer" },
      },
      {
        slug: "tiers",
        name: "Tiers",
        type: "list",
        items: { type: "enum", values: ["gold", "silver"] },
      },
    ],
    request: {
      method: "POST",
      url: "https://crm.acme.com/deals",
      body: {
        type: "json",
        content: { ids: "{{params.deal_ids}}", tiers: "{{params.tiers}}" },
      },
    },
  },
});

const TEAM_QUERY = "query Team($id: String!) {\n  team(id: $id) { name }\n}";

const TEAM_NAME = createMockHttpRequestAction({
  id: REQUEST_DISCOUNT.id,
  name: "teamName",
  http_action: {
    request: {
      method: "POST",
      url: "https://api.linear.app/graphql",
      body: {
        type: "graphql",
        query: TEAM_QUERY,
        variables: { id: "{{params.team_id}}" },
      },
    },
    response: {
      result: { name: { path: "data.team.name", type: "string" } },
    },
  },
});

const WITH_FAILURE_WHEN = createMockHttpRequestAction({
  ...REQUEST_DISCOUNT,
  http_action: {
    ...REQUEST_DISCOUNT.http_action,
    response: {
      ...REQUEST_DISCOUNT.http_action.response,
      failure_when: [{ path: "ok", equals: false }],
    },
  },
});

// a key with a dot, which a picked path quotes
const TEST_RESPONSE_BODY = {
  data: { id: "r_1", n: 1, items: [{ "sku.code": "A1" }] },
};

const TEST_RUN = createMockActionTestResult({
  response: createMockActionTestResponse({ body: TEST_RESPONSE_BODY }),
});

const SALES_APP = createMockDataApp({
  id: 1,
  slug: "sales",
  name: "Sales",
  allowed_actions: [REQUEST_DISCOUNT.entity_id],
});

const SUPPORT_APP = createMockDataApp({
  id: 2,
  slug: "support",
  name: "Support",
  allowed_actions: [],
});

type SetupOpts = Partial<SetupHttpActionPageOpts> & {
  action?: HttpRequestAction;
};

const RESOLVED = {
  http_action: { request: { method: "POST", url: "https://x.test" } },
  variable_defaults: {},
} as const;

function setup({
  action = REQUEST_DISCOUNT,
  initialRoute = `/data-studio/actions/${action.id}`,
  apps = [SALES_APP, SUPPORT_APP],
  providers = [createMockActionProvider()],
  resolution = () => RESOLVED,
  ...opts
}: SetupOpts = {}) {
  setupHttpActionsEndpoints([action]);
  return setupHttpActionPage({
    initialRoute,
    apps,
    providers,
    resolution,
    ...opts,
  });
}

/** A resolve that refuses, as the server does, what `getErrors` finds wrong in a parameter at `key`. */
function refuseParameters(
  getErrors: (parameter: HttpActionParameter, key: string) => object,
) {
  return (draft: HttpActionDraft) => {
    const parameters =
      draft.type === "http_action" ? (draft.http_action.parameters ?? []) : [];
    const errors = Object.assign(
      {},
      ...parameters.map((parameter, index) =>
        getErrors(parameter, `http_action.parameters[${index}]`),
      ),
    );
    return Object.keys(errors).length > 0 ? refusal(errors) : RESOLVED;
  };
}

const PUT_ROUTE = `http-action-${REQUEST_DISCOUNT.id}-put`;

function getLastTestBody(): unknown {
  return getRouteRequestBodies("action-test").at(-1);
}

function getTextInputs() {
  const inputs = screen.getAllByRole("textbox");
  expect(inputs.length).toBeGreaterThan(0);
  return inputs;
}

/** Opens the Parameters tab, and returns the card of the parameter labeled `label`. */
async function openParameterCard(label: string) {
  await userEvent.click(await screen.findByRole("tab", { name: "Parameters" }));
  return screen.getByRole("region", { name: label });
}

async function sendTest() {
  await userEvent.type(
    await screen.findByRole("textbox", { name: /Deal/ }),
    "5",
  );
  await userEvent.click(screen.getByRole("button", { name: /Send/ }));
}

/** Opens the Response tab of `action`, and returns its Failure when section. */
async function setupFailureWhen(action: HttpRequestAction) {
  setup({
    action,
    initialRoute: `/data-studio/actions/${action.id}/response`,
  });
  return screen.findByRole("region", { name: "Failure when" });
}

async function openPicker() {
  await clickButton(
    screen.getByRole("region", { name: "Result" }),
    "Pick from the last test response",
  );
}

// it shares the entity id that SALES_APP lists
const CACHED_TEAM_NAME = createMockHttpRequestAction({
  ...TEAM_NAME,
  entity_id: REQUEST_DISCOUNT.entity_id,
  http_action: {
    ...TEAM_NAME.http_action,
    response: {
      ...TEAM_NAME.http_action.response,
      cache: { ttl_seconds: 300 },
    },
  },
});

async function findCacheInput() {
  return within(await screen.findByRole("region", { name: "Cache" })).getByRole(
    "textbox",
    { name: "Reuse a successful result for" },
  );
}

describe("HttpActionPage", () => {
  afterEach(() => {
    reinitialize();
  });

  describe("definition", () => {
    it("sets the body type by the method, and disables it for GET only", async () => {
      setup({ initialRoute: "/data-studio/actions/new/http" });

      await screen.findByLabelText("Body type");
      await pickOption("Method", "GET");
      expect(screen.getByLabelText("Body type")).toHaveValue("None");
      expect(screen.getByLabelText("Body type")).toBeDisabled();

      await pickOption("Method", "DELETE");
      expect(screen.getByLabelText("Body type")).toBeEnabled();
    });

    it("links the Secrets and Variables tabs, where their values are set", async () => {
      setup();

      const secrets = await screen.findByRole("region", { name: "Secrets" });
      expect(
        within(secrets).getByRole("link", { name: "the Secrets tab" }),
      ).toHaveAttribute("href", "/data-studio/actions/secrets");
      expect(
        within(screen.getByRole("region", { name: "Variables" })).getByRole(
          "link",
          { name: "the Variables tab" },
        ),
      ).toHaveAttribute("href", "/data-studio/actions/variables");
    });

    it("completes placeholders in the URL, and the first suggested one on Enter", async () => {
      setup();

      const url = await screen.findByLabelText("URL");
      await replaceText(url, "https://crm.acme.com/{{par");
      await userEvent.click(
        await screen.findByRole("option", { name: "params.deal_id" }),
      );
      expect(url).toHaveValue("https://crm.acme.com/{{params.deal_id}}");

      const header = within(
        screen.getByRole("region", { name: "Headers" }),
      ).getByLabelText("Header value");
      await userEvent.clear(header);
      // `{{` types one brace
      await userEvent.type(header, "Key {{{{req{enter}");
      expect(header).toHaveValue("Key {{request.id}}");
    });

    it("declares a secret of the instance that a header starts using, after those the action declares, with no Remove", async () => {
      setup({
        secrets: [
          createMockHttpRequestSecret(),
          createMockHttpRequestSecret({ id: 2, name: "other_token" }),
        ],
      });

      const header = within(
        await screen.findByRole("region", { name: "Headers" }),
      ).getByLabelText("Header value");
      await userEvent.clear(header);
      // `{{` types one brace
      await userEvent.type(header, "Bearer {{{{secrets.oth");
      await userEvent.click(
        await screen.findByRole("option", { name: "secrets.other_token" }),
      );
      expect(header).toHaveValue("Bearer {{secrets.other_token}}");

      const secrets = screen.getByRole("region", { name: "Secrets" });
      expect(
        within(secrets).getByRole("listitem", { name: "other_token" }),
      ).toBeInTheDocument();
      expect(
        within(secrets).queryByRole("button", { name: "Remove other_token" }),
      ).not.toBeInTheDocument();
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: REQUEST_DISCOUNT.name,
        http_action: {
          ...REQUEST_DISCOUNT.http_action,
          secrets: ["crm_api_token", "other_token"],
          request: {
            ...REQUEST_DISCOUNT.http_action.request,
            headers: { Authorization: "Bearer {{secrets.other_token}}" },
          },
        },
      });
    });

    it("shows a declared secret the request doesn't use with a Remove that drops it from the save, and none for one it uses", async () => {
      setup({
        action: createMockHttpRequestAction({
          ...REQUEST_DISCOUNT,
          http_action: {
            ...REQUEST_DISCOUNT.http_action,
            secrets: ["crm_api_token", "old_token"],
          },
        }),
      });

      const secrets = await screen.findByRole("region", { name: "Secrets" });
      const usedSecret = within(secrets).getByRole("listitem", {
        name: "crm_api_token",
      });
      const unusedSecret = within(secrets).getByRole("listitem", {
        name: "old_token",
      });
      expect(
        within(usedSecret).queryByRole("button", {
          name: "Remove crm_api_token",
        }),
      ).not.toBeInTheDocument();

      await clickButton(unusedSecret, "Remove old_token");
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: REQUEST_DISCOUNT.name,
        http_action: REQUEST_DISCOUNT.http_action,
      });
    });

    it("shows a refused save's error about a declared secret next to the secrets", async () => {
      const message =
        "must start with a letter and hold only letters, digits and underscores";
      setup();
      fetchMock.modifyRoute(PUT_ROUTE, {
        response: refusal({ "http_action.secrets[1]": message }),
      });

      await replaceText(
        within(
          await screen.findByRole("region", { name: "Headers" }),
        ).getByLabelText("Header value"),
        "Bearer {{secrets.1token}}",
      );
      await userEvent.click(screen.getByRole("button", { name: "Save" }));

      expect(
        await within(
          screen.getByRole("region", { name: "Secrets" }),
        ).findByText(message),
      ).toBeInTheDocument();
    });

    it("shows a refused save's error about the name while the name is the one it sent, without blocking a save, until a cancel", async () => {
      const message = "An HTTP action named takenName already exists.";
      setup();
      fetchMock.modifyRoute(PUT_ROUTE, {
        response: refusal({ name: message }),
      });

      const name = await screen.findByPlaceholderText("Name");
      await replaceText(name, "takenName");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

      await replaceText(name, "freeName");
      expect(screen.queryByText(message)).not.toBeInTheDocument();
      await replaceText(name, "takenName");
      expect(screen.getByText(message)).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await replaceText(name, "takenName");
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it.each([
      {
        key: "http_action.request",
        message: "Only a template uses {{config.*}} placeholders.",
      },
      {
        key: "http_action.response",
        message: "The response isn't valid.",
      },
    ])(
      "shows an error at $key above the tabs, and doesn't test the draft",
      async ({ key, message }) => {
        setup({ resolution: () => refusal({ [key]: message }) });

        await replaceText(
          await screen.findByLabelText("URL"),
          "https://crm.acme.com/deals",
        );

        expect(await screen.findByText(message)).toBeInTheDocument();
        await userEvent.click(screen.getByRole("tab", { name: "Test" }));
        await userEvent.type(
          await screen.findByRole("textbox", { name: /Deal/ }),
          "5",
        );
        expect(screen.getByRole("button", { name: /Send/ })).toBeDisabled();
      },
    );

    it("sends the definition the action opens with to the server once, and then an edited one, but not one with only a new name", async () => {
      const url = "https://crm.acme.com/v2/deals/{{params.deal_id}}";
      setup();

      await replaceText(
        await screen.findByPlaceholderText("Name"),
        "requestDiscountV2",
      );
      expect(await screen.findByRole("button", { name: "Save" })).toBeEnabled();
      // longer than the pause in edits the editor waits for before it resolves a draft
      await delay(500);
      expect(getResolveCount()).toBe(1);

      await replaceText(screen.getByLabelText("URL"), url);
      await waitFor(() =>
        expect(getRouteRequestBodies("action-resolve")).toEqual([
          {
            action: {
              type: "http_action",
              http_action: REQUEST_DISCOUNT.http_action,
            },
          },
          {
            action: {
              type: "http_action",
              http_action: {
                ...REQUEST_DISCOUNT.http_action,
                request: { ...REQUEST_DISCOUNT.http_action.request, url },
              },
            },
          },
        ]),
      );
    });

    it("saves the whole definition, with what the edit doesn't change written back as it's stored", async () => {
      const action = createMockHttpRequestAction({
        id: REQUEST_DISCOUNT.id,
        http_action: {
          parameters: [{ slug: "deal_id", type: "integer", required: false }],
          request: {
            method: "POST",
            url: "https://crm.acme.com/deals/{{params.deal_id}}",
            headers: { "X-Note": "\\{{as text}}" },
            query: {},
            body: { type: "none" },
            sign_identity: false,
          },
          response: { result: { id: { type: "string" } } },
        },
      });
      setup({ action });

      await screen.findByLabelText("Method");
      await pickOption("Method", "PATCH");
      await replaceText(
        screen.getByLabelText("URL"),
        "https://crm.acme.com/v2/deals/{{params.deal_id}}",
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: action.name,
        http_action: {
          ...action.http_action,
          request: {
            ...action.http_action.request,
            method: "PATCH",
            url: "https://crm.acme.com/v2/deals/{{params.deal_id}}",
          },
        },
      });
      expect(
        screen.queryByRole("button", { name: "Save" }),
      ).not.toBeInTheDocument();
    });

    it("offers GraphQL and saves its query and variables", async () => {
      setup();

      await screen.findByLabelText("Body type");
      await pickOption("Body type", "GraphQL");
      await replaceText(
        await screen.findByLabelText("GraphQL query"),
        TEAM_QUERY,
      );
      await replaceText(
        screen.getByLabelText("GraphQL variables"),
        '{"id": "{{params.deal_id}}"}',
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: REQUEST_DISCOUNT.name,
        http_action: {
          ...REQUEST_DISCOUNT.http_action,
          request: {
            ...REQUEST_DISCOUNT.http_action.request,
            body: {
              type: "graphql",
              query: TEAM_QUERY,
              variables: { id: "{{params.deal_id}}" },
            },
          },
        },
      });
    });

    it("shows next to the query what the server refuses, until a check of a later edit passes, and adds no parameter for a placeholder there", async () => {
      const query = 'query { issue(id: "{{params.issue_id}}") { title } }';
      const message =
        "The query is sent as written, so it can't hold {{params.issue_id}}. Pass values as $name through variables.";
      const refused = refusal({ "http_action.request.body.query": message });
      setup({
        action: TEAM_NAME,
        resolution: (draft) =>
          draft.type === "http_action" &&
          draft.http_action.request.body?.type === "graphql" &&
          draft.http_action.request.body.query === query
            ? refused
            : RESOLVED,
      });

      await replaceText(await screen.findByLabelText("GraphQL query"), query);
      expect(
        await within(screen.getByRole("region", { name: "Body" })).findByText(
          message,
        ),
      ).toBeInTheDocument();
      expect(getRouteRequestBodies("action-resolve").at(-1)).toMatchObject({
        action: {
          type: "http_action",
          http_action: { request: { body: { type: "graphql", query } } },
        },
      });
      await userEvent.click(screen.getByRole("tab", { name: "Parameters" }));
      expect(
        within(screen.getByRole("region", { name: "Parameters" }))
          .getAllByRole("region")
          .map((card) => card.getAttribute("aria-label")),
      ).toEqual(["Team Id"]);
      await userEvent.click(screen.getByRole("tab", { name: "Definition" }));

      const body = await screen.findByRole("region", { name: "Body" });
      const answer = defer<typeof refused>();
      fetchMock.modifyRoute("action-resolve", {
        response: () => answer.promise,
      });
      await replaceText(
        screen.getByLabelText("URL"),
        "https://api.linear.app/v2/graphql",
      );
      await waitFor(() => expect(getResolveCount()).toBe(3));
      expect(within(body).getByText(message)).toBeInTheDocument();

      answer.resolve(refused);
      expect(await within(body).findByText(message)).toBeInTheDocument();

      fetchMock.modifyRoute("action-resolve", {
        response: () => ({
          http_action: TEAM_NAME.http_action,
          variable_defaults: {},
        }),
      });
      await replaceText(screen.getByLabelText("GraphQL query"), TEAM_QUERY);
      await waitFor(() =>
        expect(within(body).queryByText(message)).not.toBeInTheDocument(),
      );
      expect(getResolveCount()).toBe(4);
    });

    it("isn't dirty once a switch is turned back", async () => {
      setup();

      const identity = await screen.findByRole("switch", {
        name: /^Send the user's identity/,
      });
      await userEvent.click(identity);
      expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
      await userEvent.click(identity);

      expect(
        screen.queryByRole("button", { name: "Save" }),
      ).not.toBeInTheDocument();
    });

    it("can't send the identity until the JWT SSO secret is set, and links to its settings", async () => {
      setup({ jwtSecret: "unset" });

      const identity = await screen.findByRole("switch", {
        name: /^Send the user's identity/,
      });
      await waitFor(() => expect(identity).toBeDisabled());
      expect(
        screen.getByText(
          "Sending the user's identity requires the JWT SSO secret, which isn't set.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "JWT SSO settings" }),
      ).toHaveAttribute("href", "/admin/settings/authentication/jwt");
    });

    it("sends the identity when an environment variable sets the JWT SSO secret", async () => {
      const { store } = setup({ jwtSecret: "env-var" });

      const identity = await screen.findByRole("switch", {
        name: /^Send the user's identity/,
      });
      // the switch is enabled while the settings load, so a click before they arrive passes whatever they say
      await waitFor(() =>
        expect(
          settingsApi.endpoints.getAdminSettingsDetails.select()(
            store.getState(),
          ).isSuccess,
        ).toBe(true),
      );
      await userEvent.click(identity);

      expect(identity).toBeChecked();
      expect(
        screen.queryByText(
          "Sending the user's identity requires the JWT SSO secret, which isn't set.",
        ),
      ).not.toBeInTheDocument();
    });

    it("can't send the identity on a plan without JWT SSO", async () => {
      setup({ hasJwtFeature: false });

      const identity = await screen.findByRole("switch", {
        name: /^Send the user's identity/,
      });
      await waitFor(() => expect(identity).toBeDisabled());
      expect(
        screen.getByText(
          "Sending the user's identity requires JWT SSO, which isn't available on your plan.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "JWT SSO settings" }),
      ).not.toBeInTheDocument();
    });

    it("turns off the identity of an action that sends it without the JWT SSO secret, and not back on", async () => {
      const { http_action } = REQUEST_DISCOUNT;
      setup({
        action: {
          ...REQUEST_DISCOUNT,
          http_action: {
            ...http_action,
            request: { ...http_action.request, sign_identity: true },
          },
        },
        jwtSecret: "unset",
      });

      const identity = await screen.findByRole("switch", {
        name: /^Send the user's identity/,
      });
      expect(
        await screen.findByText(
          "Sending the user's identity requires the JWT SSO secret, which isn't set.",
        ),
      ).toBeInTheDocument();
      expect(identity).toBeChecked();
      expect(identity).toBeEnabled();

      await userEvent.click(identity);
      expect(identity).not.toBeChecked();
      expect(identity).toBeDisabled();
    });

    it("drops a field that is set, saved and then cleared, and writes back what the server stored", async () => {
      setup();
      // as a server that stores an empty query map the save didn't send
      fetchMock.modifyRoute(PUT_ROUTE, {
        response: (call) => {
          // the page saves the whole definition, as the test checks below
          const { http_action } = parseRequestBody(call) as HttpRequestAction;
          const request = { ...http_action.request, query: {} };
          return {
            ...REQUEST_DISCOUNT,
            http_action: { ...http_action, request },
          };
        },
      });
      const saveAndWait = async (httpAction: HttpActionDefinition) => {
        expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
          name: REQUEST_DISCOUNT.name,
          http_action: httpAction,
        });
        expect(
          screen.queryByRole("button", { name: "Save" }),
        ).not.toBeInTheDocument();
      };

      const identity = await screen.findByRole("switch", {
        name: /^Send the user's identity/,
      });
      const timeout = screen.getByRole("textbox", { name: "Timeout" });
      await userEvent.click(identity);
      await userEvent.type(timeout, "5000");
      await saveAndWait({
        ...REQUEST_DISCOUNT.http_action,
        request: {
          ...REQUEST_DISCOUNT.http_action.request,
          timeout_ms: 5000,
          sign_identity: true,
        },
      });

      // a blank value is compared with the values the page opened with, which didn't have these either
      await userEvent.click(identity);
      await userEvent.clear(timeout);
      await saveAndWait({
        ...REQUEST_DISCOUNT.http_action,
        request: { ...REQUEST_DISCOUNT.http_action.request, query: {} },
      });
    });

    it("creates an action and opens it", async () => {
      const { router } = setup({
        initialRoute: "/data-studio/actions/new/http",
      });
      setupCreateHttpActionEndpoint(
        createMockHttpRequestAction({ id: 7, name: "lookupDeal" }),
      );

      await userEvent.type(
        await screen.findByPlaceholderText("Name"),
        "lookupDeal",
      );
      await userEvent.type(
        screen.getByLabelText("URL"),
        "https://crm.acme.com",
      );

      expect(await createAndGetBody()).toEqual({
        name: "lookupDeal",
        collection_id: null,
        type: "http_action",
        http_action: {
          request: {
            method: "POST",
            url: "https://crm.acme.com",
          },
        },
      });
      await waitFor(() =>
        expect(router?.location.pathname).toBe("/data-studio/actions/7"),
      );
    });

    it("creates an action in the folder picked for it", async () => {
      setup({ initialRoute: "/data-studio/actions/new/http" });
      setupCreateHttpActionEndpoint(
        createMockHttpRequestAction({ id: 7, collection_id: 12 }),
      );

      await userEvent.type(
        await screen.findByPlaceholderText("Name"),
        "lookupDeal",
      );
      await userEvent.type(
        screen.getByLabelText("URL"),
        "https://crm.acme.com",
      );

      expect(
        await createAndGetBody(async () => {
          await userEvent.click(
            await screen.findByRole("button", {
              name: "Pick the Discounts folder",
            }),
          );
        }),
      ).toMatchObject({ name: "lookupDeal", collection_id: 12 });
    });

    it("keeps a new action unsaved, with its draft, when the folder dialog is closed", async () => {
      setup({ initialRoute: "/data-studio/actions/new/http" });
      setupCreateHttpActionEndpoint(createMockHttpRequestAction({ id: 7 }));

      await userEvent.type(
        await screen.findByPlaceholderText("Name"),
        "lookupDeal",
      );
      await userEvent.type(
        screen.getByLabelText("URL"),
        "https://crm.acme.com",
      );
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      await userEvent.click(
        within(
          await screen.findByRole("dialog", { name: "Save your action" }),
        ).getByRole("button", { name: "Back" }),
      );

      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(screen.getByLabelText("URL")).toHaveValue("https://crm.acme.com");
      expect(fetchMock.callHistory.calls("http-action-post")).toHaveLength(0);
    });

    it("keeps unsaved changes across tabs and asks before leaving them", async () => {
      const { router } = setup();

      await replaceText(
        await screen.findByLabelText("URL"),
        "https://crm.acme.com/deals",
      );
      await userEvent.click(screen.getByRole("tab", { name: "Response" }));
      await userEvent.click(screen.getByRole("tab", { name: "Definition" }));
      expect(screen.getByLabelText("URL")).toHaveValue(
        "https://crm.acme.com/deals",
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("link", { name: "Data actions" }));
      expect(
        await screen.findByText("Discard your changes?"),
      ).toBeInTheDocument();
      expect(router?.location.pathname).toBe("/data-studio/actions/1");
    });
  });

  describe("parameters", () => {
    it("links the request in the tab's description to the Definition tab, keeping unsaved changes", async () => {
      const { router } = setup();

      const legacy = await openParameterCard("Legacy");
      await userEvent.type(within(legacy).getByLabelText("Label"), "Old note");
      await userEvent.click(
        within(screen.getByRole("region", { name: "Parameters" })).getByRole(
          "link",
          { name: "the request" },
        ),
      );

      expect(await screen.findByLabelText("URL")).toBeInTheDocument();
      expect(router?.location.pathname).toBe("/data-studio/actions/1");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(
        within(await openParameterCard("Old note")).getByLabelText("Label"),
      ).toHaveValue("Old note");
    });

    it("offers to edit the request when it has no placeholders", async () => {
      const { router } = setup({
        initialRoute: "/data-studio/actions/new/http",
      });

      await userEvent.click(
        await screen.findByRole("tab", { name: "Parameters" }),
      );
      await userEvent.click(
        screen.getByRole("link", { name: "Edit the request" }),
      );

      expect(await screen.findByLabelText("URL")).toBeInTheDocument();
      expect(router?.location.pathname).toBe("/data-studio/actions/new/http");
    });

    it("shows every parameter as a card with its fields without a click, and saves an edit of the second one's label", async () => {
      setup();

      await userEvent.click(
        await screen.findByRole("tab", { name: "Parameters" }),
      );
      for (const name of ["Deal Id", "Legacy"]) {
        const card = screen.getByRole("region", { name });
        expect(within(card).getByLabelText("Label")).toBeInTheDocument();
        expect(within(card).getByLabelText("Type")).toBeInTheDocument();
        expect(
          within(card).getByRole("switch", { name: /^Required/ }),
        ).toBeInTheDocument();
      }
      await userEvent.type(
        within(screen.getByRole("region", { name: "Legacy" })).getByLabelText(
          "Label",
        ),
        "Old note",
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        "http_action.parameters",
        [
          { slug: "deal_id", type: "integer", required: true },
          { slug: "legacy", type: "string", name: "Old note" },
        ],
      );
    });

    it("shows an unused parameter's card with a Remove that drops it from the save, and none on a used one's", async () => {
      setup();

      const unused = await openParameterCard("Legacy");
      const used = screen.getByRole("region", { name: "Deal Id" });
      expect(
        within(used).queryByRole("button", { name: /Remove/ }),
      ).not.toBeInTheDocument();
      await clickButton(unused, /Remove/);

      expect(
        screen.queryByRole("region", { name: "Legacy" }),
      ).not.toBeInTheDocument();
      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        "http_action.parameters",
        [{ slug: "deal_id", type: "integer", required: true }],
      );
    });

    it("adds a parameter for each new placeholder", async () => {
      setup();

      await replaceText(
        await screen.findByLabelText("URL"),
        "{{variables.crm_base_url}}/deals/{{params.deal_id}}?note={{params.note}}",
      );
      await userEvent.click(screen.getByRole("tab", { name: "Parameters" }));

      const cards = within(
        screen.getByRole("region", { name: "Parameters" }),
      ).getAllByRole("region");
      expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
        "Deal Id",
        "Legacy",
        "Note",
      ]);

      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: {
          parameters: [
            { slug: "deal_id", type: "integer", required: true },
            { slug: "legacy", type: "string" },
            { slug: "note", type: "string", required: true },
          ],
        },
      });
    });

    it("edits a parameter in its card, and needs a default for a hidden one", async () => {
      setup({
        resolution: refuseParameters((parameter, key) =>
          parameter.hidden && parameter.default === undefined
            ? { [key]: "A hidden parameter needs a default." }
            : {},
        ),
      });

      const card = await openParameterCard("Deal Id");
      await userEvent.click(
        within(card).getByRole("switch", { name: /^Hidden/ }),
      );

      expect(
        await within(card).findByText("A hidden parameter needs a default."),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

      await userEvent.type(within(card).getByLabelText("Default"), "42");
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Save" })).toBeEnabled(),
      );
      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: {
          parameters: [
            {
              slug: "deal_id",
              type: "integer",
              required: true,
              hidden: true,
              default: 42,
            },
            { slug: "legacy", type: "string" },
          ],
        },
      });
    });

    it("asks for a number while a number field's text isn't one, without resolving the draft, puts back the stored one on Cancel, takes negative and decimal numbers, and saves a cleared one as none", async () => {
      setup({ action: WITH_INTEGER_DEFAULT });

      await openParameterCard("Deal Id");
      const getDefault = () => screen.getByLabelText("Default");
      const typeMinusOver = (input: HTMLElement) =>
        userEvent.type(input, "-", {
          initialSelectionStart: 0,
          initialSelectionEnd: 1,
        });
      expect(getDefault()).toHaveValue("5");
      await typeMinusOver(getDefault());

      expect(getDefault()).toHaveValue("-");
      expect(screen.getByText("Enter a number.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      // longer than the pause in edits the editor waits for before it resolves a draft; the one resolve is the
      // draft the action opens with
      await delay(500);
      expect(getResolveCount()).toBe(1);

      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(getDefault()).toHaveValue("5");
      expect(screen.queryByText("Enter a number.")).not.toBeInTheDocument();

      await typeMinusOver(getDefault());
      await userEvent.type(getDefault(), "5");
      expect(getDefault()).toHaveValue("-5");
      expect(screen.queryByText("Enter a number.")).not.toBeInTheDocument();

      await pickOption("Type", "Number");
      await userEvent.clear(getDefault());
      const typed: [string, string][] = [
        ["Default", "0.05"],
        ["Maximum", "2.50"],
      ];
      for (const [label, text] of typed) {
        await userEvent.click(screen.getByLabelText(label));
        for (const character of text) {
          await userEvent.keyboard(character);
          expect(screen.queryByText("Enter a number.")).not.toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
        }
        expect(screen.getByLabelText(label)).toHaveValue(text);
      }
      await userEvent.type(screen.getByLabelText("Minimum"), "-2");

      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: {
          parameters: [
            {
              slug: "deal_id",
              type: "number",
              default: 0.05,
              min: -2,
              max: 2.5,
            },
          ],
        },
      });
      await userEvent.clear(getDefault());
      const body = await saveAndGetBody(PUT_ROUTE);
      expect(body).toHaveProperty("http_action.parameters.0.max", 2.5);
      expect(body).not.toHaveProperty("http_action.parameters.0.default");
    });

    it("edits a list parameter: an item with a comma in it, the item type, the maximum items, and a default item that isn't a whole number", async () => {
      setup({
        resolution: refuseParameters((parameter, key) => {
          const index = Array.isArray(parameter.default)
            ? parameter.default.findIndex((item) => !Number.isInteger(item))
            : -1;
          return parameter.type === "list" &&
            parameter.items.type === "integer" &&
            index >= 0
            ? {
                [`${key}.default`]: `Item ${index + 1}: This value must be an integer.`,
              }
            : {};
        }),
      });
      const card = await openParameterCard("Legacy");
      const getDefault = () =>
        within(card).getByRole("textbox", { name: "Default" });
      await pickOption("Type", "List", card);
      await userEvent.type(getDefault(), "Acme, Inc.{enter}");
      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        ["http_action", "parameters", "1"],
        {
          slug: "legacy",
          type: "list",
          items: { type: "string" },
          default: ["Acme, Inc."],
        },
      );

      await pickOption("Item type", "Integer", card);
      const maximumItems = screen.getByLabelText("Maximum items");
      await userEvent.type(maximumItems, "5");
      await userEvent.type(getDefault(), "1{enter}1.5{enter}");
      expect(screen.getByText("1.5")).toBeInTheDocument();
      expect(
        await screen.findByText("Item 2: This value must be an integer."),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

      await userEvent.type(getDefault(), "{backspace}2{enter}");
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Save" })).toBeEnabled(),
      );
      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        ["http_action", "parameters", "1"],
        {
          slug: "legacy",
          type: "list",
          items: { type: "integer" },
          max_items: 5,
          default: [1, 2],
        },
      );
    });

    it("needs a value for enum items", async () => {
      const message = "should have at least 1 elements";
      setup({
        resolution: refuseParameters((parameter, key) =>
          parameter.type === "list" &&
          parameter.items.type === "enum" &&
          parameter.items.values.length === 0
            ? { [`${key}.items.values`]: message }
            : {},
        ),
      });

      const card = await openParameterCard("Legacy");
      await pickOption("Type", "List", card);
      await pickOption("Item type", "Enum", card);

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

      await userEvent.type(
        within(card).getByRole("textbox", { name: "Values" }),
        "gold{enter}",
      );
      await pickOption("Default", "gold", card);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Save" })).toBeEnabled(),
      );
      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        ["http_action", "parameters", "1"],
        {
          slug: "legacy",
          type: "list",
          items: { type: "enum", values: ["gold"] },
          default: ["gold"],
        },
      );

      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });

    it("lists in a parameter's card what a resolve refuses under one of its fields' keys, as one of an enum's values", async () => {
      const message = "should be a string";
      setup({
        resolution: refuseParameters((parameter, key) =>
          parameter.type === "enum" ? { [`${key}.values[0]`]: message } : {},
        ),
      });

      const card = await openParameterCard("Legacy");
      await pickOption("Type", "Enum", card);

      expect(await within(card).findByText(message)).toBeInTheDocument();
    });

    it("shows a stored empty-list default, and saves no default or an empty list as the checkbox and the typed items say", async () => {
      setup({
        action: createMockHttpRequestAction({
          ...WITH_LIST_PARAMETERS,
          http_action: {
            ...WITH_LIST_PARAMETERS.http_action,
            parameters: WITH_LIST_PARAMETERS.http_action.parameters?.map(
              (parameter) =>
                parameter.slug === "deal_ids" && parameter.type === "list"
                  ? { ...parameter, default: [] }
                  : parameter,
            ),
          },
        }),
      });

      const card = await openParameterCard("Deals");
      const defaultInput = within(card).getByRole("textbox", {
        name: "Default",
      });
      const getEmptyList = () =>
        within(card).getByRole("checkbox", {
          name: "Default to an empty list",
        });
      expect(getEmptyList()).toBeChecked();

      await userEvent.click(getEmptyList());
      expect(getEmptyList()).not.toBeChecked();

      await userEvent.type(defaultInput, "7{enter}");
      expect(
        within(card).queryByRole("checkbox", {
          name: "Default to an empty list",
        }),
      ).not.toBeInTheDocument();
      await userEvent.type(defaultInput, "{backspace}");
      expect(getEmptyList()).not.toBeChecked();
      const dealIds = {
        slug: "deal_ids",
        name: "Deals",
        type: "list",
        items: { type: "integer" },
      };
      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        ["http_action", "parameters", "0"],
        dealIds,
      );

      await userEvent.click(getEmptyList());
      expect(getEmptyList()).toBeChecked();
      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        ["http_action", "parameters", "0"],
        { ...dealIds, default: [] },
      );
    });
  });
  describe("response", () => {
    it("edits, adds and removes result fields as name, path and type", async () => {
      setup({ initialRoute: "/data-studio/actions/1/response" });

      const result = await screen.findByRole("region", { name: "Result" });
      expect(within(result).getByLabelText("Field name")).toHaveValue(
        "request_id",
      );
      expect(within(result).getByLabelText("Field path")).toHaveValue(
        "data.id",
      );
      expect(within(result).getByLabelText("Field type")).toHaveValue("String");

      await clickButton(result, /Add field/);
      const names = within(result).getAllByLabelText("Field name");
      await userEvent.type(names[1], "items");
      await userEvent.type(
        within(result).getAllByLabelText("Field path")[1],
        "data.items",
      );
      await userEvent.click(within(result).getAllByLabelText("Field type")[1]);
      await userEvent.click(
        await screen.findByRole("option", { name: "JSON" }),
      );
      await userEvent.click(
        within(result).getAllByRole("button", { name: "Remove" })[0],
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toHaveProperty(
        "http_action.response.result",
        { items: { path: "data.items", type: "json" } },
      );
    });

    it("edits failure_when rows as has a value, equals or is missing or null, and refuses an equals that isn't JSON", async () => {
      const failureWhen = await setupFailureWhen(WITH_FAILURE_WHEN);
      expect(within(failureWhen).getByLabelText("Condition path")).toHaveValue(
        "ok",
      );
      expect(within(failureWhen).getByLabelText("Condition type")).toHaveValue(
        "equals",
      );
      const value = within(failureWhen).getByLabelText("Condition value");
      expect(value).toHaveValue("false");
      await replaceText(value, "fals");
      expect(
        within(failureWhen).getByText(
          'Enter a JSON value, such as false, 0 or "failed".',
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      await replaceText(value, "false");

      await clickButton(failureWhen, /Add condition/);
      await clickButton(failureWhen, /Add condition/);
      const paths = within(failureWhen).getAllByLabelText("Condition path");
      await userEvent.type(paths[1], "error");
      await userEvent.type(paths[2], "data");
      const types = within(failureWhen).getAllByLabelText("Condition type");
      expect(types[1]).toHaveValue("has a value");
      await userEvent.click(types[2]);
      await userEvent.click(
        await screen.findByRole("option", { name: "is missing or null" }),
      );
      expect(
        within(failureWhen).getAllByLabelText("Condition value"),
      ).toHaveLength(1);

      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: {
          response: {
            failure_when: [
              { path: "ok", equals: false },
              { path: "error" },
              { path: "data", absent: true },
            ],
          },
        },
      });
    });

    it("shows errors as the GraphQL default, and goes back to it once the last row is removed", async () => {
      const failureWhen = await setupFailureWhen(TEAM_NAME);
      expect(
        within(failureWhen).queryByLabelText("Condition path"),
      ).not.toBeInTheDocument();

      const customize = () => clickButton(failureWhen, "Customize");
      await customize();
      expect(within(failureWhen).getByLabelText("Condition path")).toHaveValue(
        "errors",
      );
      expect(
        within(failureWhen).queryByText(/Accept partial data/),
      ).not.toBeInTheDocument();

      await clickButton(failureWhen, "Remove");
      expect(
        within(failureWhen).queryByLabelText("Condition path"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Save" }),
      ).not.toBeInTheDocument();

      await customize();
      await clickButton(failureWhen, /Add condition/);
      await userEvent.type(
        within(failureWhen).getAllByLabelText("Condition path")[1],
        "data",
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: {
          response: { failure_when: [{ path: "errors" }, { path: "data" }] },
        },
      });
    });

    it("shows a stored empty failure_when of a GraphQL action, puts the default back, and writes an empty one when No failure conditions is chosen", async () => {
      const failureWhen = await setupFailureWhen(
        createMockHttpRequestAction({
          ...TEAM_NAME,
          http_action: {
            ...TEAM_NAME.http_action,
            response: { ...TEAM_NAME.http_action.response, failure_when: [] },
          },
        }),
      );
      await clickButton(failureWhen, "Use the GraphQL default");
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: TEAM_NAME.name,
        http_action: TEAM_NAME.http_action,
      });

      await clickButton(failureWhen, "No failure conditions");
      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: { response: { failure_when: [] } },
      });
    });

    it("saves no failure_when once the last condition of an action without a GraphQL body is removed", async () => {
      const failureWhen = await setupFailureWhen(WITH_FAILURE_WHEN);
      await clickButton(failureWhen, "Remove");

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: REQUEST_DISCOUNT.name,
        http_action: REQUEST_DISCOUNT.http_action,
      });
    });

    it("Accept partial data writes data absent and adds an errors result field", async () => {
      const failureWhen = await setupFailureWhen(TEAM_NAME);
      await clickButton(failureWhen, "Accept partial data");

      expect(within(failureWhen).getByLabelText("Condition path")).toHaveValue(
        "data",
      );
      expect(within(failureWhen).getByLabelText("Condition type")).toHaveValue(
        "is missing or null",
      );
      const result = screen.getByRole("region", { name: "Result" });
      const names = within(result).getAllByLabelText("Field name");
      expect(names).toHaveLength(2);
      expect(names[1]).toHaveValue("errors");
      expect(within(result).getAllByLabelText("Field path")[1]).toHaveValue(
        "errors",
      );
      expect(within(result).getAllByLabelText("Field type")[1]).toHaveValue(
        "JSON",
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toMatchObject({
        http_action: {
          response: {
            failure_when: [{ path: "data", absent: true }],
            result: {
              name: { path: "data.team.name", type: "string" },
              errors: { path: "errors", type: "json" },
            },
          },
        },
      });
    });
  });

  describe("cache", () => {
    it("saves response.cache.ttl_seconds", async () => {
      setup({
        action: TEAM_NAME,
        initialRoute: "/data-studio/actions/1/response",
      });

      await userEvent.type(await findCacheInput(), "300");

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: TEAM_NAME.name,
        http_action: {
          ...TEAM_NAME.http_action,
          response: {
            ...TEAM_NAME.http_action.response,
            cache: { ttl_seconds: 300 },
          },
        },
      });
    });

    it("disables the cache with the reason the server's draft check gives, as for a GraphQL mutation, until the request reads again", async () => {
      const reason =
        "A GraphQL mutation or subscription writes, so it can't cache its result.";
      setup({
        action: TEAM_NAME,
        resolution: (draft) =>
          draft.type === "http_action" &&
          draft.http_action.request.body?.type === "graphql" &&
          draft.http_action.request.body.query.startsWith("mutation")
            ? { ...RESOLVED, cache_refusal: reason }
            : RESOLVED,
      });

      await replaceText(
        await screen.findByLabelText("GraphQL query"),
        "mutation { teamArchive { success } }",
      );
      await userEvent.click(screen.getByRole("tab", { name: "Response" }));

      const cache = await screen.findByRole("region", { name: "Cache" });
      expect(await within(cache).findByText(reason)).toBeInTheDocument();
      expect(await findCacheInput()).toBeDisabled();

      await userEvent.click(screen.getByRole("tab", { name: "Definition" }));
      await replaceText(
        await screen.findByLabelText("GraphQL query"),
        TEAM_QUERY,
      );
      await userEvent.click(screen.getByRole("tab", { name: "Response" }));

      const input = await findCacheInput();
      await waitFor(() => expect(input).toBeEnabled());
      expect(screen.queryByText(reason)).not.toBeInTheDocument();
    });

    it("disables the cache of a saved write action as it opens, with the reason the server's draft check gives", async () => {
      const reason = "A PUT request writes, so it can't cache its result.";
      const { request } = REQUEST_DISCOUNT.http_action;
      setup({
        action: createMockHttpRequestAction({
          ...REQUEST_DISCOUNT,
          http_action: {
            ...REQUEST_DISCOUNT.http_action,
            request: { ...request, method: "PUT" },
          },
        }),
        initialRoute: "/data-studio/actions/1/response",
        resolution: () => ({ ...RESOLVED, cache_refusal: reason }),
      });

      const cache = await screen.findByRole("region", { name: "Cache" });
      expect(await within(cache).findByText(reason)).toBeInTheDocument();
      expect(await findCacheInput()).toBeDisabled();
    });

    it("clears the cache after confirming", async () => {
      setup({
        action: CACHED_TEAM_NAME,
        initialRoute: "/data-studio/actions/1/response",
      });

      await userEvent.click(
        await screen.findByRole("button", { name: "Clear cache" }),
      );
      await clickButton(await screen.findByRole("dialog"), "Clear cache");

      await waitFor(() =>
        expect(
          fetchMock.callHistory.calls("http-action-1-cache-invalidate"),
        ).toHaveLength(1),
      );
    });

    it.each([
      {
        offers:
          "no Clear cache for an action whose saved version doesn't cache",
        action: TEAM_NAME,
        route: "1/response",
        clearButtonCount: 0,
      },
      {
        offers: "no Clear cache for a new action",
        action: undefined,
        route: "new/http/response",
        clearButtonCount: 0,
      },
      {
        offers: "Clear cache for an action whose saved version caches",
        action: CACHED_TEAM_NAME,
        route: "1/response",
        clearButtonCount: 1,
      },
    ])(
      "offers $offers, while seconds are typed",
      async ({ action, route, clearButtonCount }) => {
        setup({ action, initialRoute: `/data-studio/actions/${route}` });

        await userEvent.type(await findCacheInput(), "300");
        expect(
          screen.queryAllByRole("button", { name: "Clear cache" }),
        ).toHaveLength(clearButtonCount);
      },
    );

    it("lets an admin clear the cache under a read-only remote sync", async () => {
      setup({
        action: CACHED_TEAM_NAME,
        initialRoute: "/data-studio/actions/1/response",
        isRemoteSyncReadOnly: true,
      });

      expect(await findCacheInput()).toBeDisabled();
      expect(screen.getByRole("button", { name: "Clear cache" })).toBeEnabled();
    });

    it("warns before turning the cache off for an action an app lists, and saves only once the admin confirms", async () => {
      setup({
        action: CACHED_TEAM_NAME,
        initialRoute: "/data-studio/actions/1/response",
      });

      await userEvent.clear(await findCacheInput());
      await userEvent.click(screen.getByRole("button", { name: "Save" }));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Sales")).toBeInTheDocument();
      expect(within(dialog).queryByText("Support")).not.toBeInTheDocument();
      await clickButton(dialog, "Cancel");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(getRouteRequestBodies(PUT_ROUTE)).toEqual([]);

      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      await clickButton(await screen.findByRole("dialog"), "Turn off and save");

      await waitFor(() =>
        expect(getRouteRequestBodies(PUT_ROUTE)).toEqual([
          { name: TEAM_NAME.name, http_action: TEAM_NAME.http_action },
        ]),
      );
    });

    it("turns the cache off without a warning when no app lists the action", async () => {
      setup({
        action: CACHED_TEAM_NAME,
        initialRoute: "/data-studio/actions/1/response",
        apps: [SUPPORT_APP],
      });

      await userEvent.clear(await findCacheInput());

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: TEAM_NAME.name,
        http_action: TEAM_NAME.http_action,
      });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  describe("test", () => {
    it("sends the draft, unsaved edits included, as a draft of the saved action to the test endpoint", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup();
      const url = "https://crm.acme.com/v2/deals/{{params.deal_id}}";

      await replaceText(await screen.findByLabelText("URL"), url);
      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      await sendTest();

      await waitFor(() =>
        expect(getLastTestBody()).toEqual({
          action_id: REQUEST_DISCOUNT.id,
          action: {
            type: "http_action",
            http_action: {
              ...REQUEST_DISCOUNT.http_action,
              request: { ...REQUEST_DISCOUNT.http_action.request, url },
            },
          },
          parameters: { deal_id: 5 },
        }),
      );
      expect(fetchMock.callHistory.calls("action-test")).toHaveLength(1);
    });

    it("sends a new action that has no name yet", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup({ initialRoute: "/data-studio/actions/new/http" });

      await userEvent.type(
        await screen.findByLabelText("URL"),
        "https://crm.acme.com",
      );
      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      await userEvent.click(screen.getByRole("button", { name: /Send/ }));

      await waitFor(() =>
        expect(getLastTestBody()).toEqual({
          action: {
            type: "http_action",
            http_action: {
              request: { method: "POST", url: "https://crm.acme.com" },
            },
          },
          parameters: {},
        }),
      );
    });

    it("doesn't send a value that its parameter's type no longer takes", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup({ initialRoute: "/data-studio/actions/1/test" });

      await userEvent.type(
        await screen.findByRole("textbox", { name: "Legacy" }),
        "abc",
      );
      await pickOption("Type", "Integer", await openParameterCard("Legacy"));
      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      await sendTest();

      await waitFor(() =>
        expect(getLastTestBody()).toMatchObject({
          parameters: { deal_id: 5 },
        }),
      );
      expect(getLastTestBody()).not.toHaveProperty("parameters.legacy");
    });

    it("asks for a name on a row that has a value, and meanwhile doesn't save or send the draft, saying why", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup();

      const headers = await screen.findByRole("region", { name: "Headers" });
      await clickButton(headers, /Add header/);
      const values = within(headers).getAllByLabelText("Header value");
      await userEvent.type(values[values.length - 1], "abc");
      expect(
        within(headers).getAllByText("This row needs a name."),
      ).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      await userEvent.type(
        await screen.findByRole("textbox", { name: /Deal/ }),
        "5",
      );

      const panel = screen.getByTestId("http-action-test-panel");
      expect(
        within(panel).getByText("This row needs a name."),
      ).toBeInTheDocument();
      const send = within(panel).getByRole("button", { name: /Send/ });
      expect(send).toBeDisabled();
      await userEvent.click(send);
      expect(fetchMock.callHistory.calls("action-test")).toHaveLength(0);
    });

    it("fills a result field's path from a field picked in the last test response", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup({ initialRoute: "/data-studio/actions/1/response" });
      const pickLabel = "Pick from the last test response";

      await userEvent.click(
        await screen.findByRole("button", { name: pickLabel }),
      );

      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      await sendTest();
      await screen.findByRole("region", { name: "Raw response" });
      await userEvent.click(screen.getByRole("tab", { name: "Response" }));
      const result = screen.getByRole("region", { name: "Result" });
      await clickButton(result, pickLabel);
      await userEvent.click(
        await screen.findByRole("button", {
          name: "data.items[0]['sku.code']",
        }),
      );

      expect(within(result).getByLabelText("Field path")).toHaveValue(
        "data.items[0]['sku.code']",
      );
      expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
      expect(fetchMock.callHistory.calls("action-test")).toHaveLength(1);
    });

    it("keeps the last response to pick from when a later test is refused", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup({ initialRoute: "/data-studio/actions/1/test" });

      await sendTest();
      await screen.findByRole("region", { name: "Raw response" });
      fetchMock.modifyRoute("action-test", {
        response: {
          status: 400,
          body: { message: "Refused", "error-code": "invalid-parameters" },
        },
      });
      await userEvent.click(screen.getByRole("button", { name: /Send/ }));
      await screen.findByRole("region", { name: "Error" });
      await userEvent.click(screen.getByRole("tab", { name: "Response" }));
      await openPicker();

      expect(
        await screen.findByRole("button", { name: "data.id" }),
      ).toBeInTheDocument();
    });

    it("tests under a read-only remote sync, but doesn't pick, which edits the draft", async () => {
      setupTestActionEndpoint(TEST_RUN);
      setup({
        isRemoteSyncReadOnly: true,
        initialRoute: "/data-studio/actions/1/test",
      });

      await sendTest();
      await screen.findByRole("region", { name: "Raw response" });
      await userEvent.click(screen.getByRole("tab", { name: "Response" }));

      expect(
        within(screen.getByRole("region", { name: "Result" })).getByRole(
          "button",
          { name: "Pick from the last test response" },
        ),
      ).toBeDisabled();
    });
  });

  describe("read-only", () => {
    it.each([
      {
        failureWhen: "conditions of its own",
        action: createMockHttpRequestAction({
          ...TEAM_NAME,
          http_action: {
            ...TEAM_NAME.http_action,
            response: { failure_when: [{ path: "ok", equals: false }] },
          },
        }),
        conditionInputCount: 3,
        failureWhenButtons: ["Pick from the last test response"],
      },
      {
        failureWhen: "the GraphQL default",
        action: TEAM_NAME,
        conditionInputCount: 0,
        failureWhenButtons: [],
      },
    ])(
      "disables every input under a read-only remote sync, with no save or archive, and nothing that changes $failureWhen",
      async ({ action, conditionInputCount, failureWhenButtons }) => {
        setup({ action, isRemoteSyncReadOnly: true });

        expect(await screen.findByLabelText("URL")).toBeDisabled();
        expect(screen.getByLabelText("Method")).toBeDisabled();
        expect(screen.getByLabelText("Body type")).toBeDisabled();
        expect(await screen.findByLabelText("GraphQL query")).toBeDisabled();
        expect(screen.getByLabelText("GraphQL variables")).toBeDisabled();
        getTextInputs().forEach((input) => expect(input).toBeDisabled());
        expect(screen.getByRole("switch")).toBeDisabled();
        expect(
          screen.queryByRole("button", { name: /Add header/ }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: "Action options" }),
        ).not.toBeInTheDocument();

        await openParameterCard("Team Id");
        getTextInputs().forEach((input) => expect(input).toBeDisabled());
        screen
          .getAllByRole("switch")
          .forEach((input) => expect(input).toBeDisabled());

        await userEvent.click(screen.getByRole("tab", { name: "Response" }));
        getTextInputs().forEach((input) => expect(input).toBeDisabled());
        expect(
          screen.queryByRole("button", { name: /Add field/ }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: "Save" }),
        ).not.toBeInTheDocument();
        const failureWhen = screen.getByRole("region", {
          name: "Failure when",
        });
        const conditionInputs = within(failureWhen).queryAllByLabelText(
          /^Condition (path|type|value)$/,
        );
        expect(conditionInputs).toHaveLength(conditionInputCount);
        conditionInputs.forEach((input) => expect(input).toBeDisabled());
        const buttons = within(failureWhen).queryAllByRole("button");
        expect(
          buttons.map((button) => button.getAttribute("aria-label")),
        ).toEqual(failureWhenButtons);
        buttons.forEach((button) => expect(button).toBeDisabled());
      },
    );

    it("enables the inputs once remote sync is saved as read-write, without a reload", async () => {
      // the server answers `can_write` by the sync type at the time of each read
      let isReadOnly = true;
      fetchMock.get(`path:/api/action/${REQUEST_DISCOUNT.id}`, () => ({
        ...REQUEST_DISCOUNT,
        can_write: !isReadOnly,
      }));
      setupPropertiesEndpoints(() =>
        createMockSettings({
          "remote-sync-enabled": true,
          "remote-sync-type": isReadOnly ? "read-only" : "read-write",
          "token-features": createMockTokenFeatures({ remote_sync: true }),
        }),
      );
      setupRemoteSyncSettingsEndpoint(() => {
        isReadOnly = false;
        return createMockUpdateRemoteSyncSettingsResponse();
      });
      const { store } = setup({ isRemoteSyncReadOnly: true });
      // the app keeps the settings subscribed, so a save that invalidates them reads them again
      await act(async () => {
        await store.dispatch(
          settingsApi.endpoints.getSessionProperties.initiate(),
        );
      });
      expect(await screen.findByLabelText("URL")).toBeDisabled();

      await act(async () => {
        await store.dispatch(
          remoteSyncApi.endpoints.updateRemoteSyncSettings.initiate({
            "remote-sync-type": "read-write",
          }),
        );
        await fetchMock.callHistory.flush(true);
      });

      await waitFor(() => expect(screen.getByLabelText("URL")).toBeEnabled());
    });
  });

  describe("dependencies", () => {
    it("shows the action in the dependency graph on its Dependencies tab, keeping unsaved changes", async () => {
      const { router } = setup({ hasDependencies: true });

      await replaceText(
        await screen.findByLabelText("URL"),
        "https://crm.acme.com/deals",
      );
      await userEvent.click(screen.getByRole("tab", { name: "Dependencies" }));

      expect(router?.location.pathname).toBe(
        "/data-studio/actions/1/dependencies",
      );
      expect(await screen.findByTestId("dependency-graph")).toHaveTextContent(
        "The graph of action 1 at /data-studio/actions/1/dependencies",
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("tab", { name: "Definition" }));
      expect(await screen.findByLabelText("URL")).toHaveValue(
        "https://crm.acme.com/deals",
      );
    });

    it("has no Dependencies tab without the dependencies feature, and opens the Definition tab at its URL", async () => {
      const { router } = setup({
        initialRoute: "/data-studio/actions/1/dependencies",
      });

      expect(await screen.findByLabelText("URL")).toBeInTheDocument();
      expect(router?.location.pathname).toBe("/data-studio/actions/1");
      expect(
        screen.queryByRole("tab", { name: "Dependencies" }),
      ).not.toBeInTheDocument();
    });
  });

  describe("folder", () => {
    it("shows the action's folder in the breadcrumbs", async () => {
      setup({
        action: { ...REQUEST_DISCOUNT, collection_id: 12 },
        collections: [
          createMockCollection({
            id: 12,
            name: "Discounts",
            namespace: "data-actions",
          }),
        ],
      });

      const header = await screen.findByTestId("http-action-header");
      expect(
        await within(header).findByRole("link", { name: "Discounts" }),
      ).toHaveAttribute("href", "/data-studio/actions?expandedId=12");
      expect(
        within(header).getByRole("link", { name: "Data actions" }),
      ).toHaveAttribute("href", "/data-studio/actions");
    });

    it("moves the action to another folder", async () => {
      setup();

      await userEvent.click(
        await screen.findByRole("button", { name: "Action options" }),
      );
      await userEvent.click(
        await screen.findByRole("menuitem", { name: /Move/ }),
      );
      await userEvent.click(
        await screen.findByRole("button", {
          name: "Pick the Discounts folder",
        }),
      );

      await waitFor(() =>
        expect(getRouteRequestBodies(PUT_ROUTE)).toEqual([
          { id: REQUEST_DISCOUNT.id, collection_id: 12 },
        ]),
      );
    });
  });

  describe("archive", () => {
    it("archives from the header menu after a confirmation that lists the apps whose viewers can't run it, without asking to leave", async () => {
      const { router } = setup();

      await replaceText(
        await screen.findByLabelText("URL"),
        "https://crm.acme.com/deals",
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Action options" }),
      );
      await userEvent.click(screen.getByRole("menuitem", { name: /Archive/ }));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Sales")).toBeInTheDocument();
      expect(within(dialog).queryByText("Support")).not.toBeInTheDocument();

      await clickButton(dialog, "Archive");

      await waitFor(() =>
        expect(router?.location.pathname).toBe("/data-studio/actions"),
      );
      expect(getRouteRequestBodies(PUT_ROUTE)).toEqual([{ archived: true }]);
      expect(
        screen.queryByText("Discard your changes?"),
      ).not.toBeInTheDocument();
    });

    it("shows an archived action with a banner that restores it", async () => {
      setup({
        action: createMockHttpRequestAction({
          ...REQUEST_DISCOUNT,
          archived: true,
          can_write: true,
        }),
      });

      expect(
        await screen.findByRole("button", { name: "Delete permanently" }),
      ).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Restore" }));
      await clickButton(await screen.findByRole("dialog"), "Restore");

      await waitFor(() =>
        expect(getRouteRequestBodies(PUT_ROUTE)).toEqual([{ archived: false }]),
      );
    });

    it("deletes an archived action after a confirmation that lists the apps whose viewers won't be able to run it", async () => {
      setup({
        action: createMockHttpRequestAction({
          ...REQUEST_DISCOUNT,
          archived: true,
          can_write: true,
        }),
      });

      await userEvent.click(
        await screen.findByRole("button", { name: "Delete permanently" }),
      );

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Sales")).toBeInTheDocument();

      await clickButton(dialog, "Delete permanently");

      await waitFor(() =>
        expect(
          fetchMock.callHistory.called(
            `path:/api/action/${REQUEST_DISCOUNT.id}`,
            {
              method: "DELETE",
            },
          ),
        ).toBe(true),
      );
    });

    it("offers no restore or delete on an archived action the user can't change", async () => {
      setup({
        action: createMockHttpRequestAction({
          ...REQUEST_DISCOUNT,
          archived: true,
          can_write: false,
        }),
        isRemoteSyncReadOnly: true,
      });

      await screen.findByLabelText("URL");
      expect(
        screen.queryByRole("button", { name: "Restore" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Delete permanently" }),
      ).not.toBeInTheDocument();
    });
  });
});
