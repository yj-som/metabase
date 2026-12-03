import { useCallback } from "react";
import { t } from "ttag";

import { VERIFIED_METRICS_SETTING_KEY } from "metabase/browse/metrics";
import type { MetricFilterControlsProps } from "metabase/plugins";
import { useUserSetting } from "metabase/settings";

import { CuratedToggle } from "./CuratedToggle";

/**
 * This was originally designed to support multiple filters but it currently
 * just supports one.
 *
 * The "Browse models" page has a similar component
 */
export const MetricFilterControls = ({
  metricFilters,
  setMetricFilters,
}: MetricFilterControlsProps) => {
  const [_userSetting, setUserSetting] = useUserSetting(
    VERIFIED_METRICS_SETTING_KEY,
  );

  const handleCuratedFilterChange = useCallback(
    function (curated: boolean) {
      setMetricFilters({ ...metricFilters, curated });
      setUserSetting(curated);
    },
    [metricFilters, setMetricFilters, setUserSetting],
  );

  const { curated } = metricFilters;

  return (
    <CuratedToggle
      curated={curated}
      handleCuratedFilterChange={handleCuratedFilterChange}
      labelWhenOn={t`Show uncurated metrics, too`}
      labelWhenOff={t`Only show curated metrics`}
    />
  );
};
