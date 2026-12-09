import { Suspense, lazy } from "react";

import type { InlineExpressionEditorProps } from "./InlineExpressionEditor";

const LazyInlineExpressionEditor = lazy(() =>
  import(
    /* webpackChunkName: "expression-editor" */
    "./InlineExpressionEditor"
  ).then(({ InlineExpressionEditor }) => ({
    default: InlineExpressionEditor,
  })),
);

export const InlineExpressionEditor = (props: InlineExpressionEditorProps) => (
  <Suspense fallback={null}>
    <LazyInlineExpressionEditor {...props} />
  </Suspense>
);
