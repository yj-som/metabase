import type { HttpActionProviderDefinition } from "metabase-types/api";
import { createMockActionProviderTemplate } from "metabase-types/api/mocks";

import { buildKeepingStored } from "../HttpActionForm";

import { buildTemplateDefinition } from "./use-template-action-form";
import { getMissingConfigMessage, narrowParameter } from "./utils";

const STORED: HttpActionProviderDefinition = {
  template: "tracker/create_ticket",
  config: { project: "web" },
  secrets: {},
  parameters: { note: {}, title: { max_length: 120 } },
  sign_identity: false,
};

function getDraftDefinition(
  edited: HttpActionProviderDefinition,
  stored: HttpActionProviderDefinition | undefined,
) {
  const values = (definition: HttpActionProviderDefinition) => ({
    name: "fileTicket",
    http_action_provider: definition,
  });
  return buildKeepingStored(
    buildTemplateDefinition,
    values(edited),
    values(stored ?? edited),
    stored,
  );
}

describe("buildKeepingStored of a template action", () => {
  it("sends the stored definition itself while the values mean what it means", () => {
    expect(
      getDraftDefinition(
        {
          ...STORED,
          variables: {},
          parameters: { ...STORED.parameters, ids: { items: {} } },
        },
        STORED,
      ),
    ).toBe(STORED);
  });

  it.each<{
    change: string;
    edited: HttpActionProviderDefinition;
    sent: HttpActionProviderDefinition;
  }>([
    {
      change: "a config change keeps the stored empty secrets and override",
      edited: { ...STORED, config: { project: "ops" } },
      sent: { ...STORED, config: { project: "ops" } },
    },
    {
      change: "a cleared override and a cleared last config entry go",
      edited: { ...STORED, config: {}, parameters: { note: {}, title: {} } },
      sent: { ...STORED, config: undefined, parameters: { note: {} } },
    },
    {
      change: "a change of a list's items keeps the other overrides",
      edited: {
        ...STORED,
        parameters: { ...STORED.parameters, ids: { items: { min: 1 } } },
      },
      sent: {
        ...STORED,
        parameters: { ...STORED.parameters, ids: { items: { min: 1 } } },
      },
    },
  ])("writes back what an edit doesn't change: $change", ({ edited, sent }) => {
    expect(getDraftDefinition(edited, STORED)).toEqual(sent);
  });

  it("leaves out of a new action's definition what is undefined or empty", () => {
    expect(
      getDraftDefinition(
        {
          template: "tracker/create_ticket",
          config: {},
          parameters: { ids: { items: {} } },
          cache: false,
        },
        undefined,
      ),
    ).toEqual({ template: "tracker/create_ticket", cache: false });
  });
});

describe("getMissingConfigMessage", () => {
  it("names a required entry without a value or a default", () => {
    const template = createMockActionProviderTemplate({
      config: [
        { slug: "project", name: "Project", type: "string", required: true },
        {
          slug: "board",
          name: "Board",
          type: "string",
          required: true,
          default: "main",
        },
      ],
    });
    expect(
      getMissingConfigMessage({ template: "tracker/create_ticket" }, template),
    ).toBe("Project needs a value.");
    expect(getMissingConfigMessage(STORED, template)).toBeUndefined();
  });
});

describe("narrowParameter", () => {
  it.each([
    {
      parameter: { slug: "title", type: "string" as const, max_length: 200 },
      override: { max_length: 120, required: true },
      narrowed: {
        slug: "title",
        type: "string",
        max_length: 120,
        required: true,
      },
    },
    {
      parameter: {
        slug: "labels",
        type: "list" as const,
        items: { type: "string" as const },
      },
      override: { items: { max_length: 10 } },
      narrowed: {
        slug: "labels",
        type: "list",
        items: { type: "string", max_length: 10 },
      },
    },
    {
      parameter: {
        slug: "labels",
        type: "list" as const,
        items: { type: "string" as const },
      },
      override: undefined,
      narrowed: { slug: "labels", type: "list", items: { type: "string" } },
    },
  ])(
    "narrows $parameter.type by $override, keeping a list's item type",
    ({ parameter, override, narrowed }) => {
      expect(narrowParameter(parameter, override)).toEqual(narrowed);
    },
  );
});
