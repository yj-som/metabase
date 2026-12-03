import { useCallback } from "react";
import { t } from "ttag";

import { VERIFIED_MODELS_SETTING_KEY } from "metabase/browse/models";
import type { ModelFilterControlsProps } from "metabase/plugins";
import { useUserSetting } from "metabase/settings";

import { CuratedToggle } from "./CuratedToggle";

/**
 * This was originally designed to support multiple filters but it currently
 * just supports one.
 *
 * The Browse metrics page has a similar component
 */
export const ModelFilterControls = ({
  modelFilters,
  setModelFilters,
}: ModelFilterControlsProps) => {
  const [_userSetting, setUserSetting] = useUserSetting(
    VERIFIED_MODELS_SETTING_KEY,
  );

  const handleCuratedFilterChange = useCallback(
    function (curated: boolean) {
      setModelFilters({ ...modelFilters, curated });
      setUserSetting(curated);
    },
    [modelFilters, setModelFilters, setUserSetting],
  );

  const { curated } = modelFilters;
  return (
    <CuratedToggle
      curated={curated}
      handleCuratedFilterChange={handleCuratedFilterChange}
      labelWhenOn={t`Show uncurated models, too`}
      labelWhenOff={t`Only show curated models`}
    />
  );
};
