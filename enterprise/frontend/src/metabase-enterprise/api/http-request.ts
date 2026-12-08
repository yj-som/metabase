import type {
  CreateHttpRequestSecretRequest,
  CreateHttpRequestVariableRequest,
  HttpRequestSecret,
  HttpRequestVariable,
  StoredHttpRequestSecret,
  StoredHttpRequestVariable,
  UpdateHttpRequestSecretRequest,
  UpdateHttpRequestVariableRequest,
} from "metabase-types/api";

import { EnterpriseApi } from "./api";
import {
  idTag,
  invalidateTags,
  listTag,
  provideHttpRequestItemListTags,
} from "./tags";

type EnterpriseEndpointBuilder = Parameters<
  Parameters<typeof EnterpriseApi.injectEndpoints>[0]["endpoints"]
>[0];

type HttpRequestItemTypes = {
  secret: {
    item: HttpRequestSecret;
    stored: StoredHttpRequestSecret;
    create: CreateHttpRequestSecretRequest;
    update: UpdateHttpRequestSecretRequest;
  };
  variable: {
    item: HttpRequestVariable;
    stored: StoredHttpRequestVariable;
    create: CreateHttpRequestVariableRequest;
    update: UpdateHttpRequestVariableRequest;
  };
};

// A write can make the actions that use the item ready, or not, so the action list goes too.
const getItemChangeTags = (
  type: "http-action-secret" | "http-action-variable",
  id?: number,
) => [
  listTag(type),
  ...(id === undefined ? [] : [idTag(type, id)]),
  listTag("action"),
];

function getItemEndpoints<K extends keyof HttpRequestItemTypes>(
  builder: EnterpriseEndpointBuilder,
  kind: K,
) {
  type Types = HttpRequestItemTypes[K];
  const type: `http-action-${K}` = `http-action-${kind}`;
  const url = `/api/ee/http-request/${kind}`;

  return {
    list: builder.query<Types["item"][], void>({
      query: () => ({ method: "GET", url }),
      providesTags: (items = []) => provideHttpRequestItemListTags(type, items),
    }),
    get: builder.query<Types["stored"], Types["update"]["id"]>({
      query: (id) => ({ method: "GET", url: `${url}/${id}` }),
      providesTags: (_item, _error, id) => [idTag(type, id)],
    }),
    create: builder.mutation<Types["stored"], Types["create"]>({
      query: (body) => ({ method: "POST", url, body }),
      invalidatesTags: (_item, error) =>
        invalidateTags(error, getItemChangeTags(type)),
    }),
    update: builder.mutation<Types["stored"], Types["update"]>({
      query: ({ id, ...body }) => ({
        method: "PUT",
        url: `${url}/${id}`,
        body,
      }),
      invalidatesTags: (_item, error, { id }) =>
        invalidateTags(error, getItemChangeTags(type, id)),
    }),
    delete: builder.mutation<void, Types["update"]["id"]>({
      query: (id) => ({ method: "DELETE", url: `${url}/${id}` }),
      invalidatesTags: (_result, error, id) =>
        invalidateTags(error, getItemChangeTags(type, id)),
    }),
  };
}

export const httpRequestApi = EnterpriseApi.injectEndpoints({
  endpoints: (builder) => {
    const secret = getItemEndpoints(builder, "secret");
    const variable = getItemEndpoints(builder, "variable");
    return {
      listHttpRequestSecrets: secret.list,
      getHttpRequestSecret: secret.get,
      createHttpRequestSecret: secret.create,
      updateHttpRequestSecret: secret.update,
      deleteHttpRequestSecret: secret.delete,
      listHttpRequestVariables: variable.list,
      getHttpRequestVariable: variable.get,
      createHttpRequestVariable: variable.create,
      updateHttpRequestVariable: variable.update,
      deleteHttpRequestVariable: variable.delete,
    };
  },
});

export const {
  useListHttpRequestSecretsQuery,
  useGetHttpRequestSecretQuery,
  useCreateHttpRequestSecretMutation,
  useUpdateHttpRequestSecretMutation,
  useDeleteHttpRequestSecretMutation,
  useListHttpRequestVariablesQuery,
  useGetHttpRequestVariableQuery,
  useCreateHttpRequestVariableMutation,
  useUpdateHttpRequestVariableMutation,
  useDeleteHttpRequestVariableMutation,
} = httpRequestApi;
