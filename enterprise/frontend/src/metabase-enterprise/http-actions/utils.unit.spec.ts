import {
  getPlaceholderOptions,
  getPlaceholderSuggestions,
  getUrlTemplateHost,
  getUrlWithoutScheme,
  getVariableDefaultLabel,
  scanPlaceholders,
} from "./utils";

describe("getUrlTemplateHost", () => {
  it.each([
    ["https://crm.acme.com/discounts", "crm.acme.com"],
    ["https://crm.acme.com:8443/discounts", "crm.acme.com:8443"],
    ["https://crm.acme.com?id={{params.id}}", "crm.acme.com"],
    ["http://crm.acme.com#top", "crm.acme.com"],
    ["{{variables.crm_url}}/deals/{{params.id}}", "{{variables.crm_url}}"],
    ["https://{{variables.crm_host}}/deals", "{{variables.crm_host}}"],
    ["{{variables.crm_url}}[[/{{params.id}}]]", "{{variables.crm_url}}"],
    ["{{variables.crm_url}}", "{{variables.crm_url}}"],
  ])("finds the host of %s", (url, host) => {
    expect(getUrlTemplateHost(url)).toBe(host);
  });
});

describe("getUrlWithoutScheme", () => {
  it.each([
    ["https://slack.com/api", "slack.com/api"],
    ["http://localhost:4600/slack", "localhost:4600/slack"],
    ["{{variables.crm_url}}/deals", "{{variables.crm_url}}/deals"],
  ])("drops the scheme of %s", (url, withoutScheme) => {
    expect(getUrlWithoutScheme(url)).toBe(withoutScheme);
  });
});

describe("getVariableDefaultLabel", () => {
  it("lists the defaults of a variable without their schemes", () => {
    expect(
      getVariableDefaultLabel({
        defaults: ["https://a.example.com", "http://localhost:4600/b"],
      }),
    ).toBe("a.example.com, localhost:4600/b");
  });

  it("has no label for a variable without defaults", () => {
    expect(getVariableDefaultLabel({})).toBeUndefined();
  });
});

describe("scanPlaceholders", () => {
  it("finds each parameter, secret and variable name once, in order", () => {
    expect(
      scanPlaceholders([
        "{{variables.crm_url}}/deals/{{params.deal_id}}[[?note={{ params.note }}]]",
        "Bearer {{secrets.crm_token}}",
        "{{params.deal_id}} by {{user.email}} as {{ request.id }}",
      ]),
    ).toEqual({
      params: ["deal_id", "note"],
      secrets: ["crm_token"],
      variables: ["crm_url"],
    });
  });

  it("ignores a placeholder that isn't closed", () => {
    expect(scanPlaceholders(["{{params.deal_id"])).toEqual({
      params: [],
      secrets: [],
      variables: [],
    });
  });

  it.each([
    {
      title:
        "an odd run of backslashes before a pair makes it text, and two backslashes are one",
      templates: [
        "\\{{params.escaped}} \\\\{{params.after_backslash}}",
        "\\\\\\{{params.escaped_after_backslash}} \\{{{params.braces}}",
        "{{params.closed\\}} \\{{request.id}}",
      ],
      params: ["after_backslash"],
    },
    {
      title: "an escaped pair inside or around a block is text",
      templates: ["\\[[{{params.required}}]] [[a \\]] {{params.optional}}]]"],
      outsideOptionalBlocks: true,
      params: ["required"],
    },
    {
      title:
        "a run of backslashes is read once, so six are three and the pair after them is live",
      templates: ["\\\\\\\\\\\\{{params.live}}"],
      outsideOptionalBlocks: true,
      params: ["live"],
    },
    {
      title: "a block hides its placeholders only when asked to",
      templates: ["[[?key={{request.id}}&id={{params.id}}]]"],
      params: ["id"],
    },
  ])("$title", ({ templates, outsideOptionalBlocks, params }) => {
    expect(
      scanPlaceholders(templates, { outsideOptionalBlocks }),
    ).toMatchObject({ params });
  });
});

describe("getPlaceholderSuggestions", () => {
  const options = getPlaceholderOptions({
    params: ["deal_id"],
    secrets: ["crm_token"],
    variables: ["crm_url"],
  });

  it("offers every placeholder after {{", () => {
    expect(getPlaceholderSuggestions("Bearer {{", options)).toEqual({
      from: 7,
      options: [
        "params.deal_id",
        "variables.crm_url",
        "secrets.crm_token",
        "user.id",
        "user.email",
        "user.first_name",
        "user.last_name",
        "user.groups",
        "request.id",
      ],
    });
  });

  it.each([
    ["{{params.", ["params.deal_id"]],
    ["{{ variables.", ["variables.crm_url"]],
    ["{{secrets.c", ["secrets.crm_token"]],
    ["{{user.f", ["user.first_name"]],
    ["{{req", ["request.id"]],
  ])("offers the placeholders that complete %s", (text, expected) => {
    expect(getPlaceholderSuggestions(text, options)?.options).toEqual(expected);
  });

  it("offers nothing outside a placeholder", () => {
    expect(getPlaceholderSuggestions("https://crm/", options)).toBeNull();
    expect(
      getPlaceholderSuggestions("{{params.deal_id}}/", options),
    ).toBeNull();
  });
});
