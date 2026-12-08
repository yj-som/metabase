import {
  type MetricFilterSettings,
  PLUGIN_CONTENT_VERIFICATION,
} from "metabase/plugins";
import type { State } from "metabase/redux/store";
import { getSetting } from "metabase/settings";

export const VERIFIED_METRICS_SETTING_KEY =
  "browse-filter-only-verified-metrics";

export const getDefaultMetricFilters = (
  state: State,
): MetricFilterSettings => ({
  curated:
    PLUGIN_CONTENT_VERIFICATION.curatedSearchEnabled &&
    (getSetting(state, VERIFIED_METRICS_SETTING_KEY) ?? false),
});
