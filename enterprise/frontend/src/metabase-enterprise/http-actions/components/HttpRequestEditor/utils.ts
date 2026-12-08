import type {
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";

import {
  getPlaceholderEndLength,
  getPlaceholderSuggestions,
} from "../../utils";

/**
 * A CodeMirror completion source that completes the `{{placeholder}}` being typed with what `getOptions` returns,
 * listed without their braces.
 */
export function getPlaceholderCompletionSource(
  getOptions: () => readonly string[],
) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const cursor = context.pos - line.from;
    const suggestions = getPlaceholderSuggestions(
      line.text.slice(0, cursor),
      getOptions(),
    );
    if (suggestions === null) {
      return null;
    }
    return {
      from: line.from + suggestions.from,
      to: context.pos + getPlaceholderEndLength(line.text.slice(cursor)),
      options: suggestions.options.map((option) => ({
        label: `{{${option}}}`,
        displayLabel: option,
      })),
      filter: false,
    };
  };
}
