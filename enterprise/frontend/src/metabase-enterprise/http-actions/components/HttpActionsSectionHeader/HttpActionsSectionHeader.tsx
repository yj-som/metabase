import type { ReactNode } from "react";
import { t } from "ttag";

import { PillTabNavigation } from "metabase/common/components/PillTabNavigation";
import { DataStudioBreadcrumbs } from "metabase/common/data-studio/components/DataStudioBreadcrumbs";
import { PaneHeader } from "metabase/common/data-studio/components/PaneHeader";
import * as Urls from "metabase/urls";

type HttpActionsSectionHeaderProps = {
  /** At the right, such as the Cancel and Save of the page's form. */
  actions?: ReactNode;
};

/** The header of the section's list pages, with a tab for the actions, the secrets, the variables and the identity. */
export function HttpActionsSectionHeader({
  actions,
}: HttpActionsSectionHeaderProps) {
  const secretsUrl = Urls.dataStudioHttpActionSecrets();
  const variablesUrl = Urls.dataStudioHttpActionVariables();
  const identityUrl = Urls.dataStudioHttpActionIdentity();
  // by prefix, so that a URL with a trailing slash selects its tab too
  const isUnder = (url: string) => (pathname: string) =>
    pathname.startsWith(url);

  return (
    <PaneHeader
      breadcrumbs={
        <DataStudioBreadcrumbs>{t`HTTP actions`}</DataStudioBreadcrumbs>
      }
      tabs={
        <PillTabNavigation
          tabs={[
            {
              label: t`Actions`,
              to: Urls.dataStudioHttpActions(),
              icon: "bolt",
              isSelected: (pathname) =>
                !isUnder(secretsUrl)(pathname) &&
                !isUnder(variablesUrl)(pathname) &&
                !isUnder(identityUrl)(pathname),
            },
            {
              label: t`Secrets`,
              to: secretsUrl,
              icon: "lock",
              isSelected: isUnder(secretsUrl),
            },
            {
              label: t`Variables`,
              to: variablesUrl,
              icon: "variable",
              isSelected: isUnder(variablesUrl),
            },
            {
              label: t`Identity`,
              to: identityUrl,
              icon: "person",
              isSelected: isUnder(identityUrl),
            },
          ]}
        />
      }
      actions={actions}
      mb="lg"
      data-testid="http-actions-section-header"
    />
  );
}
