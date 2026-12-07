import { type ReactNode, useState } from "react";
import { t } from "ttag";

import { ForwardRefLink } from "metabase/common/components/Link";
import { useNavigate } from "metabase/router";
import { FixedSizeIcon, Menu } from "metabase/ui";
import * as Urls from "metabase/urls";

import { TemplatePickerModal } from "../../components/TemplatePickerModal";
import { HTTP_ACTION_ICON_NAMES } from "../../utils";

/** The Data actions New menu's HTTP request and From a template… items, and the template picker the latter opens. */
export function useHttpActionCreateMenu(): {
  menuItems: ReactNode;
  modal: ReactNode;
} {
  const [isPickingTemplate, setIsPickingTemplate] = useState(false);
  const navigate = useNavigate();

  return {
    menuItems: (
      <>
        <Menu.Item
          component={ForwardRefLink}
          to={Urls.newDataStudioHttpAction()}
          leftSection={
            <FixedSizeIcon name={HTTP_ACTION_ICON_NAMES.http_action} />
          }
        >
          {t`HTTP request`}
        </Menu.Item>
        <Menu.Item
          leftSection={
            <FixedSizeIcon name={HTTP_ACTION_ICON_NAMES.http_action_provider} />
          }
          onClick={() => setIsPickingTemplate(true)}
        >
          {t`From a template…`}
        </Menu.Item>
      </>
    ),
    modal: isPickingTemplate && (
      <TemplatePickerModal
        onSelect={(templateRef) =>
          navigate(Urls.newDataStudioHttpAction({ templateRef }))
        }
        onClose={() => setIsPickingTemplate(false)}
      />
    ),
  };
}
