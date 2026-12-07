import { t } from "ttag";

import { PageContainer } from "metabase/common/data-studio/components/PageContainer";
import { usePageTitle } from "metabase/hooks/use-page-title";

import { HttpActionsSectionHeader } from "../../components/HttpActionsSectionHeader";

import { HttpRequestIdentityPanel } from "./HttpRequestIdentityPanel";

export function HttpRequestIdentityPage() {
  usePageTitle(t`Identity`);

  return (
    <PageContainer data-testid="http-action-identity-page" gap={0}>
      <HttpActionsSectionHeader />
      <HttpRequestIdentityPanel />
    </PageContainer>
  );
}
