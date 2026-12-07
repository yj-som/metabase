import { t } from "ttag";

import { PillTabNavigation } from "metabase/common/components/PillTabNavigation";
import * as Urls from "metabase/urls";

/** The Data actions page's tabs: the actions, the secrets, the variables and the identity of HTTP actions. */
export function DataActionsTabs() {
  const secretsUrl = Urls.dataStudioHttpActionSecrets();
  const variablesUrl = Urls.dataStudioHttpActionVariables();
  const identityUrl = Urls.dataStudioHttpActionIdentity();
  // by prefix, so that a URL with a trailing slash selects its tab too
  const isUnder = (url: string) => (pathname: string) =>
    pathname.startsWith(url);

  return (
    <PillTabNavigation
      tabs={[
        {
          label: t`Actions`,
          to: Urls.dataStudioActions(),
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
  );
}
