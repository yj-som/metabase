jest.unmock("@uiw/react-codemirror");
// CodeMirror splits the class names of its completion list, which the empty style mock leaves undefined
jest.mock("./HttpRequestBodyEditor.module.css", () => ({
  dropdown: "dropdown",
  option: "option",
}));

import {
  CompletionContext,
  type CompletionSource,
  acceptCompletion,
  currentCompletions,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { useFormikContext } from "formik";

import { act, screen, waitFor, within } from "__support__/ui";
import { checkNotNull } from "metabase/utils/types";
import type { HttpActionDefinition } from "metabase-types/api";

import {
  type HttpRequestFormValues,
  toFormValues,
} from "../../hooks/use-http-request-form";
import { renderFormFields } from "../HttpActionForm/tests/setup";

import { HttpRequestBodyEditor } from "./HttpRequestBodyEditor";

function setup(definition: HttpActionDefinition | undefined) {
  renderFormFields(<BoundBodyEditor />, {
    initialValues: toFormValues("", definition),
  });
}

function BoundBodyEditor() {
  const { values } = useFormikContext<HttpRequestFormValues>();
  return (
    <HttpRequestBodyEditor
      request={values.http_action.request}
      placeholderOptions={["params.deal_id", "user.email"]}
    />
  );
}

/**
 * What the editor labelled `label` offers to complete once `text` is typed in it, asked of each completion source it
 * has at the end of the text.
 */
async function getCompletionLabels(
  label: string,
  text: string,
): Promise<string[]> {
  const view = checkNotNull(
    EditorView.findFromDOM(await screen.findByRole("textbox", { name: label })),
  );
  await act(async () => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
    });
  });
  const context = new CompletionContext(view.state, text.length, true);
  const results = await Promise.all(
    view.state
      .languageDataAt<CompletionSource>("autocomplete", text.length)
      .map((source) => source(context)),
  );
  return results.flatMap(
    (result) => result?.options.map((option) => option.label) ?? [],
  );
}

const TEXT: HttpActionDefinition = {
  request: {
    method: "POST",
    url: "https://crm.example.com/notes",
    body: { type: "text", content: "" },
  },
};

const GRAPHQL: HttpActionDefinition = {
  request: {
    method: "POST",
    url: "https://api.linear.app/graphql",
    body: { type: "graphql", query: "{ viewer { id } }" },
  },
};

describe("HttpRequestBodyEditor", () => {
  it.each([
    {
      editor: "GraphQL query",
      definition: GRAPHQL,
      text: '{ a(b: "{{par',
      labels: [],
    },
    {
      editor: "GraphQL variables",
      definition: GRAPHQL,
      text: '{"b": "{{par',
      labels: ["{{params.deal_id}}"],
    },
    {
      editor: "JSON body",
      definition: undefined,
      text: '{"b": "{{us',
      labels: ["{{user.email}}"],
    },
  ])(
    "completes in the $editor: $labels",
    async ({ editor, definition, text, labels }) => {
      setup(definition);

      expect(await getCompletionLabels(editor, text)).toEqual(labels);
    },
  );

  it.each([
    { editor: "JSON body", definition: undefined, text: '{"b": "{{us' },
    { editor: "Text body", definition: TEXT, text: "Hi {{us" },
    { editor: "GraphQL variables", definition: GRAPHQL, text: '{"b": "{{us' },
  ])(
    "shows the placeholders being typed in the $editor",
    async ({ editor, definition, text }) => {
      setup(definition);
      const view = checkNotNull(
        EditorView.findFromDOM(
          await screen.findByRole("textbox", { name: editor }),
        ),
      );

      await act(async () => {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: text.length },
          userEvent: "input.type",
        });
      });

      await waitFor(() =>
        expect(
          currentCompletions(view.state).map((option) => option.label),
        ).toEqual(["{{user.email}}"]),
      );
    },
  );

  it("lists the placeholders without braces, and replaces the braces the editor closed", async () => {
    setup(undefined);
    const view = checkNotNull(
      EditorView.findFromDOM(
        await screen.findByRole("textbox", { name: "JSON body" }),
      ),
    );
    const text = '{"b": "{{us}}"}';

    await act(async () => {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: text.indexOf("}}") },
        userEvent: "input.type",
      });
    });
    const options = within(await screen.findByRole("listbox")).getAllByRole(
      "option",
    );
    expect(options.map((option) => option.textContent)).toEqual(["user.email"]);
    // the editor takes a completion only once its list has been open for a moment
    await waitFor(() => expect(acceptCompletion(view)).toBe(true));

    expect(view.state.doc.toString()).toBe('{"b": "{{user.email}}"}');
  });
});
