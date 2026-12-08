import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

import {
  getRouteRequestBodies,
  setupCreateHttpActionEndpoint,
  setupHttpActionsEndpoints,
  setupTestActionEndpoint,
} from "__support__/server-mocks";
import { screen, waitFor, within } from "__support__/ui";
import { reinitialize } from "metabase/plugins";
import type {
  HttpActionProviderDefinition,
  HttpProviderAction,
  ResolvedHttpAction,
} from "metabase-types/api";
import {
  createMockActionProvider,
  createMockActionProviderTemplate,
  createMockActionTestResult,
  createMockDataApp,
  createMockHttpProviderAction,
  createMockHttpRequestSecret,
  createMockHttpRequestVariable,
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

// the slots, config, parameters, request placeholders and failure conditions of Slack's templates as its slack.yaml
// ships them: the page reads nothing else of them
const SLACK_PROVIDER = createMockActionProvider({
  secrets: [
    {
      slot: "slack_bot_token",
      name: "Slack bot token",
      description:
        "A bot token (xoxb-) with the chat:write scope, from a bot that is a member of the channel",
      allowed_hosts: ["https://slack.com"],
    },
    {
      slot: "slack_webhook",
      name: "Slack webhook",
      description:
        "The part of an incoming webhook's URL after https://hooks.slack.com/services/, such as T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX",
      allowed_hosts: ["https://hooks.slack.com"],
    },
  ],
  variables: [
    {
      slot: "slack_api_url",
      name: "Slack API URL",
      description: "The Web API root",
      default: "https://slack.com/api",
    },
    {
      slot: "slack_webhook_url",
      name: "Slack webhook URL",
      description: "The root of incoming webhooks' URLs",
      default: "https://hooks.slack.com/services",
    },
  ],
  templates: [
    createMockActionProviderTemplate({
      request: {
        method: "POST",
        url: "{{variables.slack_api_url}}/chat.postMessage",
        headers: { Authorization: "Bearer {{secrets.slack_bot_token}}" },
      },
      config: [
        {
          slug: "channel",
          name: "Channel ID",
          type: "string",
          required: true,
          description: "The channel's ID, such as C0123456789",
        },
      ],
      parameters: [
        { slug: "text", type: "string", required: true, max_length: 40000 },
        {
          slug: "thread_ts",
          type: "string",
          description: "The ts of the message to reply to",
        },
      ],
      response: { failure_when: [{ path: "ok", equals: false }] },
    }),
    createMockActionProviderTemplate({
      id: "post_webhook_message",
      name: "Post a message with a webhook",
      description: "Post a message to the channel of an incoming webhook",
      parameters: [
        { slug: "text", type: "string", required: true, max_length: 40000 },
      ],
      request: {
        method: "POST",
        url: "{{variables.slack_webhook_url}}/{{secrets.slack_webhook}}",
      },
    }),
  ],
});

// a test-only provider with what Slack's template doesn't have: a config value in the URL, a number config entry,
// parameters with limits, an enum, and a list
const TRACKER_PROVIDER = createMockActionProvider({
  id: "tracker",
  name: "Tracker",
  secrets: [
    {
      slot: "tracker_token",
      name: "Tracker token",
      description: "An API token",
      allowed_hosts: ["https://api.tracker.test"],
    },
  ],
  variables: [
    {
      slot: "tracker_api_url",
      name: "Tracker API URL",
      description: "The API root",
      default: "https://api.tracker.test/v1",
    },
  ],
  templates: [
    createMockActionProviderTemplate({
      id: "create_ticket",
      name: "Create a ticket",
      description: "Open a ticket in a project",
      request: {
        method: "POST",
        url: "{{variables.tracker_api_url}}/projects/{{config.project}}/tickets",
        headers: { Authorization: "Bearer {{secrets.tracker_token}}" },
      },
      config: [
        { slug: "project", name: "Project", type: "string", required: true },
        { slug: "board", name: "Board", type: "integer" },
        { slug: "due", name: "Due", type: "date" },
      ],
      parameters: [
        { slug: "title", type: "string", required: true, max_length: 256 },
        { slug: "priority", type: "integer", min: 0, max: 4 },
        { slug: "kind", type: "enum", values: ["bug", "task", "story"] },
        { slug: "note", type: "string" },
        { slug: "urgent", type: "boolean", default: false },
        {
          slug: "labels",
          type: "list",
          items: { type: "string", max_length: 50 },
          max_items: 20,
        },
      ],
    }),
  ],
});

const PROVIDERS = [SLACK_PROVIDER, TRACKER_PROVIDER];

// the tracker's template with lists that leave limits to the server's caps: integer items with only a minimum, string
// items with no maximum length in a list with no maximum number of items, and a list whose default has no items
const LISTS_PROVIDER = createMockActionProvider({
  ...TRACKER_PROVIDER,
  templates: TRACKER_PROVIDER.templates.map((template) => ({
    ...template,
    parameters: [
      {
        slug: "ticket_ids",
        name: "Tickets",
        type: "list",
        items: { type: "integer", min: 1 },
      },
      { slug: "names", type: "list", items: { type: "string" } },
      {
        slug: "watchers",
        type: "list",
        items: { type: "string" },
        default: [],
      },
    ],
  })),
});

// a test-only provider whose template reads, and caches its result for 90 seconds, which isn't whole minutes
const READER_PROVIDER = createMockActionProvider({
  ...TRACKER_PROVIDER,
  templates: [
    createMockActionProviderTemplate({
      id: "list_tickets",
      name: "List tickets",
      description: "List a project's tickets",
      config: [
        { slug: "project", name: "Project", type: "string", required: true },
      ],
      request: {
        method: "GET",
        url: "{{variables.tracker_api_url}}/projects/{{config.project}}/tickets",
        headers: { Authorization: "Bearer {{secrets.tracker_token}}" },
      },
      response: { result: { tickets: "json" }, cache: { ttl_seconds: 90 } },
    }),
  ],
});

const LIST_TICKETS = createMockHttpProviderAction({
  id: 2,
  name: "listTickets",
  http_action_provider: {
    template: "tracker/list_tickets",
    config: { project: "web" },
  },
});

const BOARD_APP = createMockDataApp({
  id: 1,
  slug: "board",
  name: "Board",
  allowed_actions: [LIST_TICKETS.entity_id],
});

const POST_UPDATE = createMockHttpProviderAction();

const POST_ALERT = createMockHttpProviderAction({
  name: "postAlert",
  http_action_provider: { template: "slack/post_webhook_message" },
});

const FILE_TICKET = createMockHttpProviderAction({
  name: "fileTicket",
  http_action_provider: {
    template: "tracker/create_ticket",
    config: { project: "web" },
  },
});

/** What the backend resolves a definition of either template to, closely enough for the editor. */
function resolve(definition: HttpActionProviderDefinition): ResolvedHttpAction {
  const isSlack = definition.template === "slack/post_message";
  const variableSlot = isSlack ? "slack_api_url" : "tracker_api_url";
  const secretSlot = isSlack ? "slack_bot_token" : "tracker_token";
  const variableName = definition.variables?.[variableSlot] ?? variableSlot;
  const secretName = definition.secrets?.[secretSlot] ?? secretSlot;
  const url = isSlack
    ? `{{variables.${variableName}}}/chat.postMessage`
    : `{{variables.${variableName}}}/projects/${definition.config?.project}/tickets`;
  return {
    http_action: {
      parameters: [{ slug: "text", type: "string", required: true }],
      secrets: [secretName],
      variables: [variableName],
      request: {
        method: "POST",
        url,
        headers: { Authorization: `Bearer {{secrets.${secretName}}}` },
      },
      response: { success_status: [200] },
    },
    variable_defaults: {
      [variableName]: isSlack
        ? "https://slack.com/api"
        : "https://api.tracker.test/v1",
    },
  };
}

type SetupOpts = Omit<Partial<SetupHttpActionPageOpts>, "resolution"> & {
  action?: HttpProviderAction;
  /** What `POST /api/ee/http-action/resolve` answers for the definition of a template action. */
  resolution?: (
    definition: HttpActionProviderDefinition,
  ) => ReturnType<NonNullable<SetupHttpActionPageOpts["resolution"]>>;
};

function setup({
  action = POST_UPDATE,
  initialRoute = `/data-studio/actions/${action.id}`,
  providers = PROVIDERS,
  resolution = resolve,
  ...opts
}: SetupOpts = {}) {
  setupHttpActionsEndpoints([action]);
  return setupHttpActionPage({
    initialRoute,
    providers,
    resolution: (draft) => {
      if (draft.type !== "http_action_provider") {
        throw new Error("Only a template action's draft is resolved here");
      }
      return resolution(draft.http_action_provider);
    },
    ...opts,
  });
}

const PUT_ROUTE = `http-action-${POST_UPDATE.id}-put`;

async function detach() {
  const findButton = () =>
    screen.getByRole("button", { name: "Detach to HTTP request" });
  // it's enabled once the action is resolved; it's queried on each try, since a node held from an earlier render can
  // be replaced and would never turn enabled
  await waitFor(() => expect(findButton()).toBeEnabled());
  await userEvent.click(findButton());
}

function getRegion(name: string) {
  return screen.getByRole("region", { name });
}

describe("HttpProviderActionPage", () => {
  afterEach(() => {
    reinitialize();
  });

  describe("new from a template", () => {
    it("builds the config form from each of the template's config entries", async () => {
      setup({
        initialRoute: "/data-studio/actions/new/template/tracker/create_ticket",
      });

      const config = await screen.findByRole("region", { name: "Settings" });
      expect(
        within(config).getByRole("textbox", { name: "Project" }),
      ).toBeRequired();
      expect(
        within(config).getByRole("textbox", { name: "Board" }),
      ).not.toBeRequired();
    });

    it("creates an action from a template without config with only its name", async () => {
      setup({
        initialRoute: "/data-studio/actions/new/template/tracker/create_ticket",
        providers: [
          createMockActionProvider({
            ...TRACKER_PROVIDER,
            templates: [
              { ...TRACKER_PROVIDER.templates[0], config: undefined },
            ],
          }),
        ],
      });
      setupCreateHttpActionEndpoint(
        createMockHttpProviderAction({ ...FILE_TICKET, id: 7 }),
      );

      await screen.findByRole("button", { name: "Save" });
      await userEvent.type(screen.getByPlaceholderText("Name"), "fileTicket");

      expect(await createAndGetBody()).toEqual({
        name: "fileTicket",
        collection_id: null,
        type: "http_action_provider",
        http_action_provider: { template: "tracker/create_ticket" },
      });
    });

    it("creates the action with its name and config, and opens it", async () => {
      const { router } = setup({
        initialRoute: "/data-studio/actions/new/template/slack/post_message",
      });
      setupCreateHttpActionEndpoint(
        createMockHttpProviderAction({ ...POST_UPDATE, id: 7 }),
      );

      const saveButton = await screen.findByRole("button", { name: "Save" });
      await userEvent.type(screen.getByPlaceholderText("Name"), "postUpdate");
      expect(saveButton).toBeDisabled();
      await userEvent.type(
        screen.getByRole("textbox", { name: "Channel ID" }),
        "C0123456789",
      );

      expect(await createAndGetBody()).toEqual({
        name: "postUpdate",
        collection_id: null,
        type: "http_action_provider",
        http_action_provider: {
          template: "slack/post_message",
          config: { channel: "C0123456789" },
        },
      });
      await waitFor(() =>
        expect(router?.location.pathname).toBe("/data-studio/actions/7"),
      );
    });
  });

  describe("definition", () => {
    it("shows the template's provider, name and description", async () => {
      setup();

      const template = await screen.findByRole("region", { name: "Template" });
      expect(within(template).getByText("Slack")).toBeInTheDocument();
      expect(within(template).getByText("Post a message")).toBeInTheDocument();
      expect(
        within(template).getByText(
          "Post a message to a channel, or reply in a thread",
        ),
      ).toBeInTheDocument();
    });

    it("offers to create a missing secret, with the slot's name and origins filled in", async () => {
      setup();

      const secrets = await screen.findByRole("region", {
        name: "Connection",
      });
      await userEvent.click(
        await within(secrets).findByRole("button", { name: "Create secret" }),
      );
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByLabelText("Name")).toHaveValue(
        "slack_bot_token",
      );
      expect(within(dialog).getByLabelText("Allowed origins")).toHaveValue(
        "https://slack.com",
      );
      await userEvent.type(within(dialog).getByLabelText("Value"), "xoxb-1");
      expect(within(dialog).getByLabelText("Value")).toHaveValue("xoxb-1");
      await clickButton(dialog, "Create");

      await waitFor(() =>
        expect(getRouteRequestBodies("http-request-secret-post")).toEqual([
          {
            name: "slack_bot_token",
            value: "xoxb-1",
            allowed_hosts: ["https://slack.com"],
          },
        ]),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
    });

    it.each([
      {
        action: POST_UPDATE,
        shown: ["Slack bot token Secret", "Slack API URL Variable"],
        hidden: ["Slack webhook Secret", "Slack webhook URL Variable"],
      },
      {
        action: POST_ALERT,
        shown: ["Slack webhook Secret", "Slack webhook URL Variable"],
        hidden: ["Slack bot token Secret", "Slack API URL Variable"],
      },
    ])(
      "lists only the secrets and variables that the request of $action.http_action_provider.template uses",
      async ({ action, shown, hidden }) => {
        setup({ action });

        const connection = await screen.findByRole("region", {
          name: "Connection",
        });
        for (const label of shown) {
          expect(within(connection).getByLabelText(label)).toBeInTheDocument();
        }
        for (const label of hidden) {
          expect(
            within(connection).queryByLabelText(label),
          ).not.toBeInTheDocument();
        }
      },
    );

    it("links the Secrets and Variables tabs, where the connection's values are set", async () => {
      setup();

      const connection = await screen.findByRole("region", {
        name: "Connection",
      });
      expect(
        within(connection).getByRole("link", { name: "the Secrets tab" }),
      ).toHaveAttribute("href", "/data-studio/actions/secrets");
      expect(
        within(connection).getByRole("link", { name: "the Variables tab" }),
      ).toHaveAttribute("href", "/data-studio/actions/variables");
    });

    it("binds a secret slot to another secret of this instance, and to none once the slot's own name is picked again", async () => {
      setup({
        secrets: [
          createMockHttpRequestSecret({ id: 3, name: "ops_slack_token" }),
        ],
      });

      await screen.findByRole("region", { name: "Connection" });
      await pickOption("Slack bot token Secret", "ops_slack_token");
      await pickOption("Slack bot token Secret", "slack_bot_token");
      expect(
        screen.queryByRole("button", { name: "Save" }),
      ).not.toBeInTheDocument();
      await pickOption("Slack bot token Secret", "ops_slack_token");

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "postUpdate",
        http_action_provider: {
          ...POST_UPDATE.http_action_provider,
          secrets: { slack_bot_token: "ops_slack_token" },
        },
      });
    });

    it("binds a variable slot to another variable", async () => {
      setup({
        variables: [
          createMockHttpRequestVariable({
            name: "ops_slack_api_url",
            value: "https://slack.ops.test/api",
          }),
        ],
      });

      await screen.findByRole("region", { name: "Connection" });
      await pickOption("Slack API URL Variable", "ops_slack_api_url");

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "postUpdate",
        http_action_provider: {
          ...POST_UPDATE.http_action_provider,
          variables: { slack_api_url: "ops_slack_api_url" },
        },
      });
    });

    it("shows the resolved request, read-only, and resolves it again once typing in the config stops", async () => {
      setup({ action: FILE_TICKET });

      const resolved = await screen.findByRole("region", {
        name: "Resolved request",
      });
      const url = await within(resolved).findByDisplayValue(
        "{{variables.tracker_api_url}}/projects/web/tickets",
      );
      expect(url).toBeDisabled();
      expect(
        within(resolved).queryByRole("button", { name: /Add header/ }),
      ).not.toBeInTheDocument();
      const resolveCount = getResolveCount();
      await userEvent.type(
        screen.getByRole("textbox", { name: "Project" }),
        "-app",
      );

      expect(
        await within(resolved).findByDisplayValue(
          "{{variables.tracker_api_url}}/projects/web-app/tickets",
        ),
      ).toBeInTheDocument();
      expect(getResolveCount()).toBe(resolveCount + 1);
      expect(getRouteRequestBodies("action-resolve").at(-1)).toEqual({
        action: {
          type: "http_action_provider",
          http_action_provider: {
            template: "tracker/create_ticket",
            config: { project: "web-app" },
          },
        },
      });
    });

    it("shows the template's failure conditions, read-only", async () => {
      setup();

      const failureWhen = await screen.findByRole("region", {
        name: "Failure when",
      });
      expect(within(failureWhen).queryAllByRole("textbox")).toEqual([]);
      expect(within(failureWhen).queryAllByRole("button")).toEqual([]);
    });

    it("shows a GraphQL body of the resolved request, read-only", async () => {
      const query = "query { viewer { id } }";
      setup({
        action: FILE_TICKET,
        resolution: (definition) => {
          const resolved = resolve(definition);
          return {
            ...resolved,
            http_action: {
              ...resolved.http_action,
              request: {
                ...resolved.http_action.request,
                body: {
                  type: "graphql",
                  query,
                  variables: { title: "{{params.text}}" },
                },
              },
            },
          };
        },
      });

      const resolved = await screen.findByRole("region", {
        name: "Resolved request",
      });
      const queryEditor =
        await within(resolved).findByLabelText("GraphQL query");
      expect(queryEditor).toHaveValue(query);
      expect(queryEditor).toBeDisabled();
      expect(
        within(resolved).getByLabelText("GraphQL variables"),
      ).toBeDisabled();
    });

    it("narrows the template's parameters", async () => {
      setup({ action: FILE_TICKET });

      const title = await screen.findByRole("region", { name: "Title" });
      expect(
        within(title).getByRole("switch", { name: "Required" }),
      ).toBeDisabled();
      await userEvent.type(
        within(title).getByRole("textbox", { name: "Maximum length" }),
        "120",
      );
      const priority = getRegion("Priority");
      await userEvent.click(
        within(priority).getByRole("switch", { name: "Required" }),
      );
      await userEvent.type(
        within(priority).getByRole("textbox", { name: "Maximum" }),
        "3",
      );
      const note = getRegion("Note");
      await userEvent.click(
        within(note).getByRole("switch", { name: "Hidden" }),
      );
      await userEvent.type(
        within(note).getByRole("textbox", { name: "Default" }),
        "Filed from the app",
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          ...FILE_TICKET.http_action_provider,
          parameters: {
            title: { max_length: 120 },
            priority: { required: true, max: 3 },
            note: { hidden: true, default: "Filed from the app" },
          },
        },
      });
    });

    it("resets a parameter to the template", async () => {
      setup({
        action: createMockHttpProviderAction({
          id: 2,
          name: "fileTicket",
          http_action_provider: {
            template: "tracker/create_ticket",
            config: { project: "web" },
            parameters: {
              priority: { required: true, max: 3, default: 2 },
              kind: { values: ["bug"] },
              note: { max_length: 500 },
              urgent: { hidden: true, default: true },
            },
          },
        }),
      });

      const priority = await screen.findByRole("region", { name: "Priority" });
      expect(
        within(priority).getByRole("textbox", { name: "Maximum" }),
      ).toHaveValue("3");
      const title = getRegion("Title");
      expect(
        within(title).queryByRole("button", { name: "Reset to template" }),
      ).not.toBeInTheDocument();

      await clickButton(priority, "Reset to template");
      expect(
        within(priority).getByRole("switch", { name: "Required" }),
      ).not.toBeChecked();

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          template: "tracker/create_ticket",
          config: { project: "web" },
          parameters: {
            kind: { values: ["bug"] },
            note: { max_length: 500 },
            urgent: { hidden: true, default: true },
          },
        },
      });
    });

    it("keeps some of an enum parameter's values", async () => {
      setup({ action: FILE_TICKET });

      const kind = await screen.findByRole("region", { name: "Kind" });
      await userEvent.click(
        within(kind).getByRole("textbox", { name: "Values" }),
      );
      await userEvent.click(await screen.findByRole("option", { name: "bug" }));
      await userEvent.click(
        await screen.findByRole("option", { name: "task" }),
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          ...FILE_TICKET.http_action_provider,
          parameters: { kind: { values: ["bug", "task"] } },
        },
      });
    });

    it("doesn't let the action change the type of a template's list items", async () => {
      setup({ action: FILE_TICKET });

      const labels = await screen.findByRole("region", { name: "Labels" });
      expect(
        within(labels).queryByLabelText("Item type"),
      ).not.toBeInTheDocument();
    });

    it("narrows a list parameter, sets its default and raises its minimum number of items, until reset to the template", async () => {
      setup({ action: FILE_TICKET });

      const labels = await screen.findByRole("region", { name: "Labels" });
      const getInput = (name: string) =>
        within(labels).getByRole("textbox", { name });
      const maximumItems = getInput("Maximum items");
      const maximumLength = getInput("Maximum length");
      const minimumItems = getInput("Minimum items");
      const defaultInput = getInput("Default");
      await userEvent.type(maximumItems, "10");
      await userEvent.type(maximumLength, "10");
      await userEvent.type(minimumItems, "1");
      await userEvent.type(defaultInput, "bug{enter}ui{enter}");
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          ...FILE_TICKET.http_action_provider,
          parameters: {
            labels: {
              max_items: 10,
              min_items: 1,
              default: ["bug", "ui"],
              items: { max_length: 10 },
            },
          },
        },
      });

      await clickButton(labels, "Reset to template");
      expect(maximumItems).toHaveValue("");
      expect(maximumLength).toHaveValue("");
      expect(minimumItems).toHaveValue("");
    });

    it("keeps some of the values of a list's enum items", async () => {
      setup({
        action: FILE_TICKET,
        providers: [
          createMockActionProvider({
            ...TRACKER_PROVIDER,
            templates: TRACKER_PROVIDER.templates.map((template) => ({
              ...template,
              parameters: [
                {
                  slug: "tags",
                  type: "list",
                  items: { type: "enum", values: ["red", "green", "blue"] },
                },
              ],
            })),
          }),
        ],
      });

      const tags = await screen.findByRole("region", { name: "Tags" });
      await userEvent.click(
        within(tags).getByRole("textbox", { name: "Values" }),
      );
      await userEvent.click(await screen.findByRole("option", { name: "red" }));
      await userEvent.click(
        await screen.findByRole("option", { name: "blue" }),
      );
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          ...FILE_TICKET.http_action_provider,
          parameters: { tags: { items: { values: ["red", "blue"] } } },
        },
      });
    });

    it("doesn't offer the empty-list checkbox for a template's list default of no items", async () => {
      setup({ action: FILE_TICKET, providers: [LISTS_PROVIDER] });

      const watchers = await screen.findByRole("region", { name: "Watchers" });
      expect(
        within(watchers).queryByRole("checkbox", {
          name: "Default to an empty list",
        }),
      ).not.toBeInTheDocument();
    });

    it("defaults a template's list without a default to an empty list, until it's reset to the template", async () => {
      setup({ action: FILE_TICKET, providers: [LISTS_PROVIDER] });

      const names = await screen.findByRole("region", { name: "Names" });
      const emptyList = within(names).getByRole("checkbox", {
        name: "Default to an empty list",
      });
      expect(emptyList).not.toBeChecked();

      await userEvent.click(emptyList);
      expect(emptyList).toBeChecked();
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          ...FILE_TICKET.http_action_provider,
          parameters: { names: { default: [] } },
        },
      });

      await clickButton(names, "Reset to template");
      expect(emptyList).not.toBeChecked();
    });

    it("shows what a resolve refuses under the parameter it's about, or at its input, and keeps a list default item that isn't of the item type", async () => {
      const namesMessage =
        "items.max_length can only lower the template's 65536.";
      const minItemsMessage = "min_items can't be more than max_items.";
      const itemMessage = "Item 2: This value must be an integer.";
      setup({
        action: FILE_TICKET,
        providers: [LISTS_PROVIDER],
        resolution: (definition) => {
          const { names, ticket_ids } = definition.parameters ?? {};
          const errors = {
            ...(names?.items?.max_length === 70000
              ? { "http_action_provider.parameters.names": namesMessage }
              : {}),
            ...(names?.min_items === 30
              ? {
                  "http_action_provider.parameters.names.min_items":
                    minItemsMessage,
                }
              : {}),
            ...(Array.isArray(ticket_ids?.default) &&
            ticket_ids.default.includes("1.5")
              ? {
                  "http_action_provider.parameters.ticket_ids.default":
                    itemMessage,
                }
              : {}),
          };
          return Object.keys(errors).length > 0
            ? refusal(errors)
            : resolve(definition);
        },
      });

      const names = await screen.findByRole("region", { name: "Names" });
      await userEvent.type(
        within(names).getByRole("textbox", { name: "Maximum length" }),
        "70000",
      );
      expect(await within(names).findByText(namesMessage)).toBeInTheDocument();

      const minimumItems = within(names).getByRole("textbox", {
        name: "Minimum items",
      });
      await userEvent.type(minimumItems, "30");
      await waitFor(() =>
        expect(minimumItems).toHaveAccessibleDescription(
          expect.stringContaining(minItemsMessage),
        ),
      );
      expect(within(names).getAllByText(minItemsMessage)).toHaveLength(1);

      const tickets = screen.getByRole("region", { name: "Tickets" });
      const defaultInput = within(tickets).getByRole("textbox", {
        name: "Default",
      });
      await userEvent.type(defaultInput, "1{enter}1.5{enter}");
      expect(within(tickets).getByText("1.5")).toBeInTheDocument();
      await waitFor(() =>
        expect(defaultInput).toHaveAccessibleDescription(
          expect.stringContaining(itemMessage),
        ),
      );
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    it.each([
      { key: "parameters.ghost", region: "Parameters" },
      { key: "parameters.kind.values[0]", region: "Kind" },
      { key: "parameters.title.max_length", region: "Title" },
      { key: "timeout_ms", region: "Resolved request" },
    ])(
      "shows once, in the $region section, what a resolve refuses at $key",
      async ({ key, region }) => {
        const message = "The server refuses this.";
        setup({
          action: createMockHttpProviderAction({
            ...FILE_TICKET,
            http_action_provider: {
              ...FILE_TICKET.http_action_provider,
              // ghost is a parameter the template lacks
              parameters: {
                ghost: { required: true },
                kind: { values: ["bug"] },
              },
            },
          }),
          resolution: () =>
            refusal({ [`http_action_provider.${key}`]: message }),
        });

        const section = await screen.findByRole("region", { name: region });
        expect(await within(section).findByText(message)).toBeInTheDocument();
        expect(screen.getAllByText(message)).toHaveLength(1);
      },
    );

    it("shows in the Resolved request section what a resolve refuses at the config of a template without config", async () => {
      const message = "The template has no config entry project.";
      setup({
        action: FILE_TICKET,
        providers: [
          createMockActionProvider({
            ...TRACKER_PROVIDER,
            templates: [
              { ...TRACKER_PROVIDER.templates[0], config: undefined },
            ],
          }),
        ],
        resolution: () =>
          refusal({ "http_action_provider.config.project": message }),
      });

      const section = await screen.findByRole("region", {
        name: "Resolved request",
      });
      expect(await within(section).findByText(message)).toBeInTheDocument();
      expect(screen.getAllByText(message)).toHaveLength(1);
    });

    it("writes back what an edit doesn't change as it's stored", async () => {
      const action = createMockHttpProviderAction({
        ...FILE_TICKET,
        http_action_provider: {
          template: "tracker/create_ticket",
          config: { project: "web", board: 7 },
          secrets: {},
          variables: { tracker_api_url: "tracker_api_url" },
          parameters: { note: {}, title: { max_length: 120 } },
          timeout_ms: 5000,
          sign_identity: false,
        },
      });
      setup({ action });

      await replaceText(
        await screen.findByRole("textbox", { name: "Project" }),
        "ops",
      );

      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "fileTicket",
        http_action_provider: {
          ...action.http_action_provider,
          config: { project: "ops", board: 7 },
        },
      });
    });

    it("isn't dirty once an edit is undone", async () => {
      setup({
        action: createMockHttpProviderAction({
          ...FILE_TICKET,
          http_action_provider: {
            template: "tracker/create_ticket",
            config: { project: "web" },
            parameters: {},
          },
        }),
      });

      const title = await screen.findByRole("region", { name: "Title" });
      const maxLength = within(title).getByRole("textbox", {
        name: "Maximum length",
      });
      await userEvent.type(maxLength, "120");
      expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
      await userEvent.clear(maxLength);

      await waitFor(() =>
        expect(
          screen.queryByRole("button", { name: "Save" }),
        ).not.toBeInTheDocument(),
      );
    });

    it("isn't dirty once a stored required: false is checked and unchecked", async () => {
      setup({
        action: createMockHttpProviderAction({
          ...FILE_TICKET,
          http_action_provider: {
            ...FILE_TICKET.http_action_provider,
            parameters: { note: { required: false } },
          },
        }),
      });

      const note = await screen.findByRole("region", { name: "Note" });
      const required = within(note).getByRole("switch", { name: "Required" });
      await userEvent.click(required);
      expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
      await userEvent.click(required);

      expect(
        screen.queryByRole("button", { name: "Save" }),
      ).not.toBeInTheDocument();
    });

    it("asks for a number when a number config entry's text isn't one", async () => {
      setup({ action: FILE_TICKET });

      await userEvent.type(
        await screen.findByRole("textbox", { name: "Board" }),
        "-",
      );

      expect(
        screen.getByRole("textbox", { name: "Board" }),
      ).toHaveAccessibleDescription(expect.stringContaining("Enter a number."));
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    it("keeps the last resolved request when a resolve is refused", async () => {
      const message =
        "Only literals and {{variables.*}} placeholders can be here.";
      setup({
        action: FILE_TICKET,
        resolution: (definition) =>
          definition.config?.project === "{{secrets.x}}"
            ? refusal({ "http_action_provider.config.project": message })
            : resolve(definition),
      });

      const resolved = await screen.findByRole("region", {
        name: "Resolved request",
      });
      await within(resolved).findByDisplayValue(
        "{{variables.tracker_api_url}}/projects/web/tickets",
      );
      await replaceText(
        screen.getByRole("textbox", { name: "Project" }),
        "{{secrets.x}}",
      );

      await waitFor(() =>
        expect(
          screen.getByRole("textbox", { name: "Project" }),
        ).toHaveAccessibleDescription(expect.stringContaining(message)),
      );
      expect(
        within(resolved).getByDisplayValue(
          "{{variables.tracker_api_url}}/projects/web/tickets",
        ),
      ).toBeInTheDocument();
    });

    it("doesn't offer a detach of a new action's request, and doesn't test it until its required config is set", async () => {
      setupTestActionEndpoint(createMockActionTestResult());
      setup({
        initialRoute: "/data-studio/actions/new/template/slack/post_message",
      });

      const resolved = await screen.findByRole("region", {
        name: "Resolved request",
      });
      expect(within(resolved).queryByText(/Detach/)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      expect(
        await screen.findByRole("button", { name: /Send/ }),
      ).toBeDisabled();
    });

    it("offers variables in a text config value but not in a date, which the backend refuses", async () => {
      setup({
        action: FILE_TICKET,
        variables: [createMockHttpRequestVariable({ name: "tracker_project" })],
      });

      const project = await screen.findByRole("textbox", { name: "Project" });
      await replaceText(project, "{{variables.");
      await userEvent.click(
        await screen.findByRole("option", {
          name: "variables.tracker_project",
        }),
      );
      expect(project).toHaveValue("{{variables.tracker_project}}");

      // a date is picked natively, so it can't hold a placeholder
      expect(screen.getByLabelText("Due")).toHaveAttribute("type", "date");
    });

    it("starts a new secret empty each time it's created", async () => {
      setup();

      await userEvent.click(
        await screen.findByRole("button", { name: "Create secret" }),
      );
      const dialog = await screen.findByRole("dialog");
      await userEvent.type(within(dialog).getByLabelText("Value"), "xoxb-1");
      await clickButton(dialog, "Cancel");
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Create secret" }),
      );

      expect(
        within(await screen.findByRole("dialog")).getByLabelText("Value"),
      ).toHaveValue("");
    });
  });

  describe("detach", () => {
    it("turns the action into an HTTP request with the resolved definition, after a confirmation", async () => {
      setup({
        variables: [
          createMockHttpRequestVariable({
            name: "slack_api_url",
            value: "https://slack.com/api",
          }),
        ],
      });

      await detach();
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
      await clickButton(dialog, "Detach");

      await waitFor(() =>
        expect(getRouteRequestBodies(PUT_ROUTE)).toEqual([
          {
            type: "http_action",
            http_action: resolve(POST_UPDATE.http_action_provider).http_action,
            http_action_provider: null,
          },
        ]),
      );
      // the template's resolved request has a Method too, read-only, until the detached action is read back
      await waitFor(() =>
        expect(screen.getByLabelText("Method")).toBeEnabled(),
      );
      expect(screen.getByLabelText("URL")).toHaveValue(
        "{{variables.slack_api_url}}/chat.postMessage",
      );
      expect(fetchMock.callHistory.called("http-request-variable-post")).toBe(
        false,
      );
    });

    it.each([
      {
        checkboxClicks: 0,
        createdVariables: [
          { name: "slack_api_url", value: "https://slack.com/api" },
        ],
      },
      { checkboxClicks: 1, createdVariables: [] },
    ])(
      "lists the variables whose default applies, and detaches creating them with their defaults or not: $createdVariables",
      async ({ checkboxClicks, createdVariables }) => {
        setup();

        await detach();
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("slack_api_url")).toBeInTheDocument();
        expect(
          within(dialog).getByText("https://slack.com/api"),
        ).toBeInTheDocument();
        const checkbox = within(dialog).getByRole("checkbox", {
          name: "Create them with these values",
        });
        expect(checkbox).toBeChecked();
        for (let click = 0; click < checkboxClicks; click++) {
          await userEvent.click(checkbox);
        }
        await clickButton(dialog, "Detach");

        await waitFor(() =>
          expect(getRouteRequestBodies(PUT_ROUTE)).toMatchObject([
            { type: "http_action" },
          ]),
        );
        expect(getRouteRequestBodies("http-request-variable-post")).toEqual(
          createdVariables,
        );
      },
    );

    it("can't detach while there are unsaved changes", async () => {
      setup();

      await replaceText(
        await screen.findByRole("textbox", { name: "Channel ID" }),
        "C999",
      );

      expect(
        screen.getByRole("button", { name: "Detach to HTTP request" }),
      ).toBeDisabled();
    });
  });

  describe("test", () => {
    it("tests the draft of the saved action, unsaved edits included, with the template's parameters as the action narrows them", async () => {
      const threadTs = { hidden: true, default: "1700000000.000100" };
      setupTestActionEndpoint(createMockActionTestResult());
      setup({
        action: createMockHttpProviderAction({
          ...POST_UPDATE,
          http_action_provider: {
            ...POST_UPDATE.http_action_provider,
            parameters: { thread_ts: threadTs },
          },
        }),
      });

      await replaceText(
        await screen.findByRole("textbox", { name: "Channel ID" }),
        "C999",
      );
      expect(
        screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label")),
      ).toEqual(["Definition", "Test"]);
      await userEvent.click(screen.getByRole("tab", { name: "Test" }));
      await userEvent.type(
        await screen.findByRole("textbox", { name: "Text" }),
        "Deployed",
      );
      expect(
        screen.queryByRole("textbox", { name: "Thread Ts" }),
      ).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: /Send/ }));

      await waitFor(() =>
        expect(getRouteRequestBodies("action-test")).toEqual([
          {
            action_id: POST_UPDATE.id,
            action: {
              type: "http_action_provider",
              http_action_provider: {
                template: "slack/post_message",
                config: { channel: "C999" },
                parameters: { thread_ts: threadTs },
              },
            },
            parameters: { text: "Deployed" },
          },
        ]),
      );
    });

    it("offers no test form until the template loads", async () => {
      setupTestActionEndpoint(createMockActionTestResult());
      setup({
        providersDelayMs: 300,
        initialRoute: "/data-studio/actions/2/test",
      });

      await screen.findByRole("tab", { name: "Test" });
      expect(
        screen.queryByRole("button", { name: /Send/ }),
      ).not.toBeInTheDocument();

      expect(
        await screen.findByRole("textbox", { name: "Text" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Send/ })).toBeEnabled();
    });
  });

  describe("cache", () => {
    async function findCacheRegion() {
      return screen.findByRole("region", { name: "Cache" });
    }

    function getCacheInput() {
      return within(getRegion("Cache")).getByRole("textbox", {
        name: "Reuse a successful result for",
      });
    }

    it("lets the action lower the template's cache or, once an app's admin confirms, turn it off", async () => {
      const message = "ttl_seconds can only lower the template's 90.";
      setup({
        action: LIST_TICKETS,
        providers: [READER_PROVIDER],
        apps: [BOARD_APP],
        resolution: (definition) =>
          typeof definition.cache === "object" &&
          definition.cache.ttl_seconds > 90
            ? refusal({ "http_action_provider.cache": message })
            : resolve(definition),
      });

      const cache = await findCacheRegion();
      expect(getCacheInput()).toHaveValue("");

      await userEvent.type(getCacheInput(), "91");
      expect(await within(cache).findByText(message)).toBeInTheDocument();

      await replaceText(getCacheInput(), "60");
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Save" })).toBeEnabled(),
      );
      expect(await saveAndGetBody(PUT_ROUTE)).toEqual({
        name: "listTickets",
        http_action_provider: {
          ...LIST_TICKETS.http_action_provider,
          cache: { ttl_seconds: 60 },
        },
      });

      await userEvent.click(
        within(cache).getByRole("switch", { name: "Don't cache" }),
      );
      expect(getCacheInput()).toBeDisabled();
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      await clickButton(await screen.findByRole("dialog"), "Turn off and save");
      await waitFor(() =>
        expect(getRouteRequestBodies(PUT_ROUTE).at(-1)).toEqual({
          name: "listTickets",
          http_action_provider: {
            ...LIST_TICKETS.http_action_provider,
            cache: false,
          },
        }),
      );
    });

    it("shows no cache row for a template that doesn't cache", async () => {
      setup({ action: FILE_TICKET });

      expect(
        await screen.findByRole("region", { name: "Settings" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("region", { name: "Cache" }),
      ).not.toBeInTheDocument();
    });

    it.each([
      {
        action:
          "lowers the template's cache to 60 seconds, under a read-only remote sync",
        opts: {
          action: createMockHttpProviderAction({
            ...LIST_TICKETS,
            http_action_provider: {
              ...LIST_TICKETS.http_action_provider,
              cache: { ttl_seconds: 60 },
            },
          }),
          isRemoteSyncReadOnly: true,
        },
        seconds: "60",
        offSwitchCount: 0,
        clearButtonCount: 1,
      },
      {
        action: "doesn't cache",
        opts: {
          action: createMockHttpProviderAction({
            ...LIST_TICKETS,
            http_action_provider: {
              ...LIST_TICKETS.http_action_provider,
              cache: false,
            },
          }),
        },
        seconds: "",
        offSwitchCount: 1,
        clearButtonCount: 0,
      },
    ])(
      "offers Clear cache only for a template action that caches: one that $action",
      async ({ opts, seconds, offSwitchCount, clearButtonCount }) => {
        setup({ ...opts, providers: [READER_PROVIDER] });

        const cache = await findCacheRegion();
        expect(getCacheInput()).toHaveValue(seconds);
        expect(getCacheInput()).toBeDisabled();
        expect(
          within(cache).queryAllByRole("switch", {
            name: "Don't cache",
            checked: true,
          }),
        ).toHaveLength(offSwitchCount);
        const clearButtons = within(cache).queryAllByRole("button", {
          name: "Clear cache",
        });
        expect(clearButtons).toHaveLength(clearButtonCount);
        clearButtons.forEach((button) => expect(button).toBeEnabled());
      },
    );
  });

  describe("read-only", () => {
    it("disables every input under a read-only remote sync, with no detach, create or save", async () => {
      setup({ action: FILE_TICKET, isRemoteSyncReadOnly: true });

      await screen.findByDisplayValue(
        "{{variables.tracker_api_url}}/projects/web/tickets",
      );
      const textboxes = screen.getAllByRole("textbox");
      expect(textboxes.length).toBeGreaterThan(0);
      textboxes.forEach((input) => expect(input).toBeDisabled());
      screen
        .getAllByRole("switch")
        .forEach((input) => expect(input).toBeDisabled());
      expect(
        screen.queryByRole("button", { name: "Detach to HTTP request" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Create secret" }),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText("Tracker API URL Variable")).toBeDisabled();
      expect(
        screen.queryByRole("button", { name: "Save" }),
      ).not.toBeInTheDocument();
    });
  });
});
