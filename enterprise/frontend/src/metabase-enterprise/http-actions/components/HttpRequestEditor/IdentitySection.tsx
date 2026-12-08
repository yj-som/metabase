import { t } from "ttag";

import { Link } from "metabase/common/components/Link";
import { useHasTokenFeature } from "metabase/common/hooks";
import { useGetAdminSettingsDetailsQuery } from "metabase/settings";
import { Group, Text } from "metabase/ui";
import * as Urls from "metabase/urls";

import { FormSection, SwitchField, useFormReadOnly } from "../HttpActionForm";
import { IdentityTrustAlert } from "../IdentityTrustAlert";

type IdentitySectionProps = {
  /** The form field of the `sign_identity` switch. */
  name: string;
  isOn: boolean;
};

/**
 * The switch that sends the user's identity, signed with the JWT SSO secret. It turns on only while that secret is
 * set, and turns off at any time, so an action from git that sends the identity can stop.
 */
export function IdentitySection({ name, isOn }: IdentitySectionProps) {
  const readOnly = useFormReadOnly();
  const hasJwtFeature = useHasTokenFeature("sso_jwt");
  // /api/setting masks a stored secret and leaves out one that an env var sets
  const { data: settings, isLoading } = useGetAdminSettingsDetailsQuery();
  const sharedSecret = settings?.["jwt-shared-secret"];
  const isSecretSet =
    Boolean(sharedSecret?.value) || (sharedSecret?.is_env_setting ?? false);
  const setupMessage = getSetupMessage({
    hasJwtFeature,
    isSecretMissing: !isLoading && !isSecretSet,
  });

  return (
    <FormSection label={t`Identity`}>
      <SwitchField
        name={name}
        label={t`Send the user's identity`}
        // eslint-disable-next-line metabase/no-literal-metabase-strings -- HTTP header name
        description={t`Adds an X-Metabase-Identity header: a token that says who the user is, signed with the JWT SSO secret. The service verifies it with the same secret, and checks that its aud, htm and htu claims match the request it received.`}
        disabled={setupMessage !== undefined && !isOn}
      />
      {setupMessage !== undefined && (isOn || !readOnly) && (
        <Group gap="md">
          <Text>{setupMessage}</Text>
          {hasJwtFeature && (
            <Link to={Urls.jwtAuthenticationSettings()} variant="brand">
              {t`JWT SSO settings`}
            </Link>
          )}
        </Group>
      )}
      {isOn && <IdentityTrustAlert />}
    </FormSection>
  );
}

function getSetupMessage({
  hasJwtFeature,
  isSecretMissing,
}: {
  hasJwtFeature: boolean;
  isSecretMissing: boolean;
}) {
  if (!hasJwtFeature) {
    return t`Sending the user's identity requires JWT SSO, which isn't available on your plan.`;
  }
  if (isSecretMissing) {
    return t`Sending the user's identity requires the JWT SSO secret, which isn't set.`;
  }
  return undefined;
}
