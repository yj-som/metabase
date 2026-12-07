import type { ActionTestResult } from "metabase-types/api";
import { createMockActionTestResult } from "metabase-types/api/mocks";

import {
  formatResponsePath,
  getOverriddenCacheDirective,
  getPickableResponse,
} from "./utils";

function getRun(
  body: unknown,
  contentType: string | null,
  truncated = false,
): ActionTestResult {
  return createMockActionTestResult({
    response: {
      status: 200,
      headers: {},
      body,
      content_type: contentType,
      truncated,
    },
  });
}

describe("getPickableResponse", () => {
  it.each<[string, ActionTestResult | undefined, string]>([
    [
      "no test yet",
      undefined,
      "Send a test on the Test tab to pick a field of its JSON response.",
    ],
    [
      "a test without a response",
      createMockActionTestResult({ response: undefined, result: undefined }),
      "The last test got no response.",
    ],
    [
      "a response cut at 2 MB",
      getRun('{"items": [1, 2', "text/plain", true),
      "The last test response was cut at 2 MB, so it can't be read as JSON.",
    ],
    [
      "a response that isn't JSON",
      getRun("<html>Bad gateway</html>", "text/html"),
      "The last test response isn't a JSON object or list.",
    ],
  ])("says why there's nothing to pick with %s", (_case, run, message) => {
    expect(getPickableResponse(run)).toEqual({ type: "none", message });
  });

  it("picks from a JSON object", () => {
    expect(
      getPickableResponse(getRun({ data: { id: "r_1" } }, "application/json")),
    ).toEqual({
      type: "fields",
      container: { data: { id: "r_1" } },
    });
  });

  it("picks from JSON text of another media type, as a run reads it", () => {
    expect(
      getPickableResponse(getRun('{"data": {"id": "r_1"}}', "text/plain")),
    ).toEqual({
      type: "fields",
      container: { data: { id: "r_1" } },
    });
  });
});

describe("formatResponsePath", () => {
  it.each<[(string | number)[], string]>([
    [["data", "id"], "data.id"],
    [["items", 0, "name"], "items[0].name"],
    [[0, "id"], "[0].id"],
    [["_links", "$ref"], "_links.$ref"],
    [["error", "detail.text"], "error['detail.text']"],
    [["error", "0"], "error['0']"],
    [["has space", "x-y"], "['has space']['x-y']"],
    [["it's"], "['it\\'s']"],
    [["back\\slash"], "['back\\\\slash']"],
    [[""], "['']"],
  ])("writes %j as %s", (keys, path) => {
    expect(formatResponsePath(keys)).toBe(path);
  });
});

describe("getOverriddenCacheDirective", () => {
  it.each<[Record<string, unknown>, string | undefined]>([
    [{ "Cache-Control": "no-store" }, "no-store"],
    [{ "cache-control": "PRIVATE, max-age=0" }, "PRIVATE"],
    [{ "Cache-Control": "public, max-age=30" }, "max-age=30"],
    [
      { "Cache-Control": ["public", 'private="Set-Cookie"'] },
      'private="Set-Cookie"',
    ],
    [{ "Cache-Control": "no-cache, max-age=60" }, undefined],
  ])(
    "finds in %j what a cache of 60 seconds overrides: %s",
    (headers, directive) => {
      const run = createMockActionTestResult({
        response: {
          status: 200,
          headers,
          body: {},
          content_type: "application/json",
          truncated: false,
        },
      });
      expect(getOverriddenCacheDirective(run, 60)).toBe(directive);
    },
  );
});
