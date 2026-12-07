import type { Extension } from "@codemirror/state";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import type * as CodeMirrorReact from "@uiw/react-codemirror";
import type * as ReactModule from "react";

import { waitFor } from "__support__/ui";

import { graphqlLanguage } from "./graphql-language";
import { renderFormFields } from "./tests/setup";

import { CodeField } from "./index";

const mockEditorExtensions = jest.fn<void, [Extension[]]>();

// the shared mock of the editor drops its extensions, which hold the language
jest.mock("@uiw/react-codemirror", () => {
  const { forwardRef } = jest.requireActual<typeof ReactModule>("react");
  return {
    __esModule: true,
    ...jest.requireActual<typeof CodeMirrorReact>("@uiw/react-codemirror"),
    default: forwardRef<unknown, { extensions?: Extension[] }>(
      function MockEditor({ extensions = [] }, _ref) {
        mockEditorExtensions(extensions);
        return null;
      },
    ),
  };
});

function getTokens(text: string): [string, string][] {
  const tokens: [string, string][] = [];
  highlightTree(
    graphqlLanguage.parser.parse(text),
    classHighlighter,
    (from, to, classes) => tokens.push([text.slice(from, to), classes]),
  );
  return tokens;
}

function containsExtension(extension: unknown, target: Extension): boolean {
  if (extension === target) {
    return true;
  }
  if (!Array.isArray(extension)) {
    return false;
  }
  const items: readonly unknown[] = extension;
  return items.some((item) => containsExtension(item, target));
}

describe("graphqlLanguage", () => {
  it("tells keywords, names, variables, types, values, directives and comments apart", () => {
    expect(
      getTokens(
        'query Deals($first: Int!) { deals(first: $first, stage: "won", open: false) @skip(if: null) { id mutationLog } } # all deals',
      ),
    ).toEqual(
      expect.arrayContaining([
        ["query", "tok-keyword"],
        ["Deals", "tok-typeName"],
        ["$first", "tok-variableName"],
        ["Int", "tok-typeName"],
        ["deals", "tok-propertyName"],
        ['"won"', "tok-string"],
        ["false", "tok-bool"],
        ["@skip", "tok-meta"],
        ["mutationLog", "tok-propertyName"],
        ["# all deals", "tok-comment"],
      ]),
    );
  });

  it("reads a block string over lines, escaped quotes included, then goes on after it", () => {
    expect(getTokens('"""a \\""" b\nc""" id 42')).toEqual(
      expect.arrayContaining([
        ['"""a \\""" b', "tok-string"],
        ['c"""', "tok-string"],
        ["id", "tok-propertyName"],
        ["42", "tok-number"],
      ]),
    );
  });

  it("is the language of a GraphQL code field's editor", async () => {
    renderFormFields(
      <CodeField name="query" label="GraphQL query" language="graphql" />,
      { initialValues: { query: "{ id }" } },
    );

    await waitFor(() => expect(mockEditorExtensions).toHaveBeenCalled());
    expect(
      containsExtension(
        mockEditorExtensions.mock.lastCall?.[0],
        graphqlLanguage,
      ),
    ).toBe(true);
  });
});
