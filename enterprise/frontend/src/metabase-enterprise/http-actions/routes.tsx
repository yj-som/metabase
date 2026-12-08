import { type ComponentType, Suspense, lazy } from "react";

import { loadCodeEditor } from "metabase/common/components/CodeEditor";
import { DelayedLoadingSpinner } from "metabase/common/components/DelayedLoading";
import { Route } from "metabase/router";
import type { WritebackActionId } from "metabase-types/api";

const loadPages = () =>
  import(/* webpackChunkName: "http-actions" */ "./pages");

type PageName =
  | "HttpRequestSecretListPage"
  | "HttpRequestSecretPage"
  | "NewHttpRequestSecretPage"
  | "HttpRequestEnvListPage"
  | "HttpRequestEnvPage"
  | "NewHttpRequestEnvPage"
  | "HttpRequestIdentityPage";

const page = (name: PageName) => () =>
  loadPages().then((pages) => ({ Component: pages[name] }));

// the editor of a JSON or text body is ready when the page appears
const loadActionPages = () => Promise.all([loadPages(), loadCodeEditor()]);

const newHttpActionPage = () =>
  loadActionPages().then(([{ NewHttpActionPage }]) => ({
    Component: NewHttpActionPage,
  }));

const SavedHttpActionPage = lazy(() =>
  loadActionPages().then(([{ SavedHttpActionPage }]) => ({
    default: SavedHttpActionPage,
  })),
);

type LazySavedHttpActionPageProps = {
  actionId: WritebackActionId;
  tab: string | undefined;
};

/** The page of a saved HTTP action, in the HTTP actions chunk, for the Data actions page of its id. */
export function LazySavedHttpActionPage(props: LazySavedHttpActionPageProps) {
  return (
    <Suspense fallback={<DelayedLoadingSpinner />}>
      <SavedHttpActionPage {...props} />
    </Suspense>
  );
}

/**
 * The routes under Data actions of the HTTP actions' tabs, of their secrets and variables, and of new HTTP actions; each
 * needs an admin.
 */
export function getDataActionRoutes(IsAdmin: ComponentType) {
  return (
    <Route element={<IsAdmin />}>
      <Route path="secrets" lazy={page("HttpRequestSecretListPage")} />
      {/* one route per page, with the tab as an optional segment, so moving between tabs keeps the draft */}
      <Route path="secrets/new" lazy={page("NewHttpRequestSecretPage")} />
      <Route path="secrets/:id/:tab?" lazy={page("HttpRequestSecretPage")} />
      <Route path="variables" lazy={page("HttpRequestEnvListPage")} />
      <Route path="variables/new" lazy={page("NewHttpRequestEnvPage")} />
      <Route path="variables/:id/:tab?" lazy={page("HttpRequestEnvPage")} />
      <Route path="identity" lazy={page("HttpRequestIdentityPage")} />
      <Route path="new/http/:tab?" lazy={newHttpActionPage} />
      <Route
        path="new/template/:providerId/:templateId/:tab?"
        lazy={newHttpActionPage}
      />
    </Route>
  );
}
