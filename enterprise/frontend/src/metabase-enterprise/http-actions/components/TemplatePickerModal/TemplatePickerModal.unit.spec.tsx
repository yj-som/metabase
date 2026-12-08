import userEvent from "@testing-library/user-event";

import {
  setupActionProvidersEndpoint,
  setupHttpRequestItemsEndpoints,
  setupSettingsEndpoints,
} from "__support__/server-mocks";
import { renderWithProviders, screen, within } from "__support__/ui";
import {
  createMockActionProvider,
  createMockActionProviderTemplate,
} from "metabase-types/api/mocks";

import { TemplatePickerModal } from "./TemplatePickerModal";

const LINEAR = createMockActionProvider({
  id: "linear",
  name: "Linear",
  icon: "linear",
  templates: [
    createMockActionProviderTemplate({
      id: "list_projects",
      name: "List projects",
      description: "A page of the workspace's projects",
    }),
    createMockActionProviderTemplate({
      id: "list_project_updates",
      name: "List project updates",
      description: "A page of the workspace's project updates",
    }),
    createMockActionProviderTemplate({
      id: "list_issues",
      name: "List issues",
      description: "A page of the workspace's issues",
    }),
  ],
});

const SLACK = createMockActionProvider({
  variables: [
    {
      slot: "slack_api_url",
      name: "Slack API URL",
      description: "The API root",
      default: "https://slack.com/api",
    },
  ],
  templates: [
    createMockActionProviderTemplate({
      request: {
        method: "POST",
        url: "{{variables.slack_api_url}}/chat.postMessage",
        headers: { Authorization: "Bearer {{secrets.slack_bot_token}}" },
      },
    }),
  ],
});

function setup() {
  // the API lists providers by id
  setupActionProvidersEndpoint([LINEAR, SLACK]);
  setupHttpRequestItemsEndpoints("secret", []);
  setupHttpRequestItemsEndpoints("variable", []);
  setupSettingsEndpoints([]);
  const onSelect = jest.fn<void, [string]>();
  renderWithProviders(
    <TemplatePickerModal onSelect={onSelect} onClose={jest.fn()} />,
  );
  return { onSelect };
}

async function openSlackPostMessage() {
  await userEvent.click(await screen.findByRole("tab", { name: /Slack/ }));
  await userEvent.click(screen.getByRole("link", { name: /Post a message/ }));
}

describe("TemplatePickerModal", () => {
  it("lists each provider's templates under one tab of its own", async () => {
    setup();

    expect(
      (await screen.findAllByRole("tab")).map((tab) => tab.textContent),
    ).toEqual(["Linear", "Slack"]);
    const linearPanel = screen.getByRole("tabpanel", { name: /Linear/ });
    expect(within(linearPanel).getAllByRole("link")).toHaveLength(3);
    expect(within(linearPanel).getByText("List projects")).toBeInTheDocument();
    expect(
      within(linearPanel).getByText("List project updates"),
    ).toBeInTheDocument();
    expect(within(linearPanel).getByText("List issues")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: /Slack/ }));

    const slackPanel = screen.getByRole("tabpanel", { name: /Slack/ });
    expect(within(slackPanel).getAllByRole("link")).toHaveLength(1);
    expect(within(slackPanel).getByText("Post a message")).toBeInTheDocument();
  });

  it("shows a template's request, read-only, before it starts an action from it", async () => {
    const { onSelect } = setup();
    await openSlackPostMessage();

    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByDisplayValue(
        "{{variables.slack_api_url}}/chat.postMessage",
      ),
    ).toBeDisabled();
    expect(
      within(dialog).getByDisplayValue("Bearer {{secrets.slack_bot_token}}"),
    ).toBeDisabled();
    expect(
      await within(dialog).findByRole("listitem", { name: "slack_api_url" }),
    ).toHaveTextContent("Default: slack.com/api");
    expect(onSelect).not.toHaveBeenCalled();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Use this template" }),
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("slack/post_message");
  });

  it("goes back from a template's request to its provider's templates", async () => {
    setup();
    await openSlackPostMessage();

    await userEvent.click(await screen.findByRole("button", { name: "Back" }));

    expect(screen.getByRole("tab", { name: /Slack/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("link", { name: /Post a message/ }),
    ).toBeInTheDocument();
  });
});
