import fetchMock, { type CallLog } from "fetch-mock";
import { match } from "ts-pattern";
import _ from "underscore";

import type { EmbeddingDataPicker } from "metabase/redux/store/embedding-data-picker";
import type { SearchResponse, SearchResult } from "metabase-types/api";
import { createMockSearchResponse } from "metabase-types/api/mocks";

import type { MockRequestOpts, MockResponse } from "./types";

export function setupSearchEndpoint(
  response: MockResponse<SearchResponse> = createMockSearchResponse(),
  opts: MockRequestOpts = {},
) {
  const name = "search";
  fetchMock.removeRoute(name);
  fetchMock.get("path:/api/search", response, { name, ...opts });
}

export function getMatchingSearchResponse(items: SearchResult[]) {
  return (call: CallLog): SearchResponse => {
    const searchParams = new URL(call.url).searchParams;
    return getPaginatedSearchResponse(
      getItemsMatchingName(items, searchParams),
      searchParams,
    );
  };
}

export function getScopedSearchResponse(items: SearchResult[]) {
  return (call: CallLog): SearchResponse => {
    const searchParams = new URL(call.url).searchParams;
    const collectionId = searchParams.get("collection");
    const includeDashboardQuestions =
      searchParams.get("include_dashboard_questions") === "true";
    const scopedItems = getItemsMatchingName(items, searchParams).filter(
      (item) =>
        (collectionId == null || isInCollection(item, collectionId)) &&
        (includeDashboardQuestions || item.dashboard == null),
    );
    return getPaginatedSearchResponse(scopedItems, searchParams);
  };
}

function getItemsMatchingName(
  items: SearchResult[],
  searchParams: URLSearchParams,
) {
  // the backend trims `q` (metabase.search.api)
  const queryText = searchParams.get("q")?.trim().toLowerCase();
  return items.filter(
    ({ name }) => !queryText || name.toLowerCase().includes(queryText),
  );
}

function getPaginatedSearchResponse(
  items: SearchResult[],
  searchParams: URLSearchParams,
): SearchResponse {
  const models = searchParams.getAll("models");
  const limit = Number(searchParams.get("limit")) || 50;
  const offset = Number(searchParams.get("offset"));
  const modelItems = items.filter(
    ({ model }) => models.length === 0 || models.includes(model),
  );
  return createMockSearchResponse({
    data: modelItems.slice(offset, offset + limit),
    total: modelItems.length,
    models: _.uniq(modelItems.map(({ model }) => model)),
    available_models: _.uniq(items.map(({ model }) => model)),
    limit,
    offset,
    table_db_id: Number(searchParams.get("table_db_id")) || null,
  });
}

function isInCollection(item: SearchResult, collectionId: string) {
  if (item.model === "collection" && String(item.id) === collectionId) {
    return true;
  }
  const collection = item.collection;
  if (!collection) {
    return false;
  }
  const location =
    "location" in collection && typeof collection.location === "string"
      ? collection.location
      : "";
  return (
    String(collection.id) === collectionId ||
    (collection.effective_ancestors ?? []).some(
      (ancestor) => String(ancestor.id) === collectionId,
    ) ||
    location.split("/").includes(collectionId)
  );
}

export function setupSearchErrorEndpoint({ status = 400 } = {}) {
  const name = "search";
  fetchMock.removeRoute(name);
  fetchMock.get("path:/api/search", { status }, { name });
}

export function setupEmbeddingDataPickerDecisionEndpoints(
  dataPicker: EmbeddingDataPicker,
) {
  const mockEntityCount = match(dataPicker)
    .with("flat", () => 10)
    .with("staged", () => 100)
    .exhaustive();

  fetchMock.get({
    name: "entity-count",
    url: "path:/api/search",
    query: {
      models: ["dataset", "table", "metric"],
      limit: 0,
    },
    response: {
      total: mockEntityCount,
    },
  });
}
