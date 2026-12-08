import type { CreateHttpRequestVariableRequest } from "metabase-types/api";

export const createHttpRequestVariable = (
  details: CreateHttpRequestVariableRequest,
) => cy.request("POST", "/api/ee/http-request/variable", details);
