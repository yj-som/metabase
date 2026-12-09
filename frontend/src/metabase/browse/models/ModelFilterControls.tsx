import { useCallback } from "react";
import { t } from "ttag";

import { useUserSetting } from "metabase/settings";

import { CuratedToggle } from "../components/CuratedToggle";

import { VERIFIED_MODELS_SETTING_KEY } from "./selectors";
import type { ModelFilterSettings } from "./types";

type ModelFilterControlsProps = {
  modelFilters: ModelFilterSettings;
  setModelFilters: (settings: ModelFilterSettings) => void;
};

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

  return (
    <CuratedToggle
      labelWhenOn={t`Show all models`}
      labelWhenOff={t`Only show verified or curated models`}
      curated={modelFilters.curated}
      onChange={handleCuratedFilterChange}
    />
  );
};
