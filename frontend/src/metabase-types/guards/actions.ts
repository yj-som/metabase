import type { DataStudioAction, HttpAction } from "metabase-types/api";

export function isHttpAction(action: DataStudioAction): action is HttpAction {
  return (
    action.type === "http_action" || action.type === "http_action_provider"
  );
}
