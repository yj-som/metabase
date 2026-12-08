import {
  type ModelFilterSettings,
  PLUGIN_CONTENT_VERIFICATION,
} from "metabase/plugins";
import type { State } from "metabase/redux/store";
import { getSetting } from "metabase/settings";

export const VERIFIED_MODELS_SETTING_KEY = "browse-filter-only-verified-models";

export const getDefaultModelFilters = (state: State): ModelFilterSettings => ({
  curated:
    PLUGIN_CONTENT_VERIFICATION.curatedSearchEnabled &&
    (getSetting(state, VERIFIED_MODELS_SETTING_KEY) ?? false),
});
