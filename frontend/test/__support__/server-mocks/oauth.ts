import fetchMock from "fetch-mock";

import type { ListOAuthAuthorizationsResponse } from "metabase-types/api";

import type { MockRequestOpts } from "./types";

export function setupOAuthAuthorizationsEndpoint(
  response: ListOAuthAuthorizationsResponse,
  opts?: MockRequestOpts,
) {
  fetchMock.get("path:/api/oauth/authorizations", response, opts);
}
