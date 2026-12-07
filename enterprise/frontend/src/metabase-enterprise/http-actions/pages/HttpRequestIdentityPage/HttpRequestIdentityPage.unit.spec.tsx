import userEvent from "@testing-library/user-event";
import fetchMock from "fetch-mock";

import {
  getRouteRequests,
  setupHttpActionsEndpoints,
  setupSettingsEndpoints,
  setupStatefulSettingsEndpoints,
  setupUpdateSettingEndpoint,
} from "__support__/server-mocks";
import { mockRemoteSyncSettings } from "__support__/settings";
import { createMockState } from "__support__/state";
import { renderWithProviders, screen, waitFor, within } from "__support__/ui";
import { reinitialize } from "metabase/plugins";
import { Route } from "metabase/router";
import * as Urls from "metabase/urls";
import { useListHttpActionsQuery } from "metabase-enterprise/api";
import type { SettingDefinition } from "metabase-types/api";
import {
  createMockSettingDefinition,
  createMockTokenFeatures,
  createMockUser,
} from "metabase-types/api/mocks";

import { clickButton } from "../HttpActionPage/tests/setup";

import { HttpRequestIdentityPage } from "./HttpRequestIdentityPage";

type JwtSharedSecret = "none" | "stored" | "env";

// /api/setting masks a stored secret and leaves out one set by an env var
const JWT_SHARED_SECRET_DEFINITIONS: Record<
  JwtSharedSecret,
  SettingDefinition<"jwt-shared-secret">
> = {
  none: createMockSettingDefinition({ key: "jwt-shared-secret", value: null }),
  stored: createMockSettingDefinition({
    key: "jwt-shared-secret",
    value: "**********ab",
  }),
  env: createMockSettingDefinition({
    key: "jwt-shared-secret",
    value: null,
    is_env_setting: true,
    env_name: "MB_JWT_SHARED_SECRET",
  }),
};

const IDENTITY_ORIGINS_ENV_DEFINITION = createMockSettingDefinition({
  key: "http-request-identity-allowed-origins",
  is_env_setting: true,
  env_name: "MB_HTTP_REQUEST_IDENTITY_ALLOWED_ORIGINS",
});

const TRUST_WARNING =
  /Any service that holds the JWT SSO secret can create Metabase logins for anyone, admins included./;

/** Keeps the HTTP action list loaded, as another page that shows it would. */
function HttpActionList() {
  useListHttpActionsQuery();
  return null;
}

type SetupOpts = {
  jwtSharedSecret?: JwtSharedSecret;
  identityOrigins?: string[];
  areIdentityOriginsFromEnv?: boolean;
  isRemoteSyncReadOnly?: boolean;
  hasHttpActionList?: boolean;
};

function setup({
  jwtSharedSecret = "none",
  identityOrigins = [],
  areIdentityOriginsFromEnv = false,
  isRemoteSyncReadOnly = false,
  hasHttpActionList = false,
}: SetupOpts = {}) {
  const settings = mockRemoteSyncSettings(isRemoteSyncReadOnly, {
    // JWT login also needs the identity provider URI, which signing the identity doesn't
    "jwt-configured": false,
    "http-request-identity-allowed-origins": identityOrigins,
    "token-features": createMockTokenFeatures({ sso_jwt: true }),
  });
  setupStatefulSettingsEndpoints(settings.values);
  setupSettingsEndpoints([
    JWT_SHARED_SECRET_DEFINITIONS[jwtSharedSecret],
    ...(areIdentityOriginsFromEnv ? [IDENTITY_ORIGINS_ENV_DEFINITION] : []),
  ]);
  if (hasHttpActionList) {
    setupHttpActionsEndpoints([]);
  }
  const state = createMockState({
    currentUser: createMockUser({ is_superuser: true }),
    settings,
  });

  renderWithProviders(
    <Route
      path={Urls.dataStudioHttpActionIdentity()}
      element={
        <>
          <HttpRequestIdentityPage />
          {hasHttpActionList && <HttpActionList />}
        </>
      }
    />,
    {
      withRouter: true,
      initialRoute: Urls.dataStudioHttpActionIdentity(),
      storeInitialState: state,
    },
  );
}

async function findIdentityPanel() {
  const panel = await screen.findByRole("region", { name: "Identity" });
  const origins = within(panel).getByLabelText(
    "Origins that receive the identity",
  );
  return { panel, origins };
}

function getPageHeader() {
  return screen.getByTestId("http-actions-section-header");
}

describe("HttpRequestIdentityPage", () => {
  afterEach(() => {
    reinitialize();
  });

  it("shows the identity setup under the section's tabs: whether the JWT SSO secret is set, and the origins that receive the identity", async () => {
    setup({ identityOrigins: ["https://crm.acme.com"] });

    expect(screen.getByRole("tab", { name: "Identity" })).toBeInTheDocument();
    const { panel, origins } = await findIdentityPanel();
    expect(
      await within(panel).findByText(
        "The JWT SSO secret isn't set, so no action can send the user's identity.",
      ),
    ).toBeInTheDocument();
    expect(origins).toHaveValue("https://crm.acme.com");
  });

  it("keeps the identity editable under a read-only remote sync, since this instance sets it", async () => {
    setup({ isRemoteSyncReadOnly: true });

    const { origins } = await findIdentityPanel();
    expect(screen.queryByText("Managed in git")).not.toBeInTheDocument();
    expect(origins).toBeEnabled();
  });

  it("says that the JWT SSO secret isn't set and links to its settings, with no warning about whom to trust", async () => {
    setup({ jwtSharedSecret: "none" });

    const panel = await screen.findByRole("region", { name: "Identity" });
    expect(
      await within(panel).findByText(
        "The JWT SSO secret isn't set, so no action can send the user's identity.",
      ),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole("link", { name: "JWT SSO settings" }),
    ).toHaveAttribute("href", "/admin/settings/authentication/jwt");
    expect(within(panel).queryByText(TRUST_WARNING)).not.toBeInTheDocument();
  });

  it.each<JwtSharedSecret>(["stored", "env"])(
    "says that a JWT SSO secret set as %s is set, which is all that signing the identity needs, and warns whom to trust",
    async (jwtSharedSecret) => {
      setup({ jwtSharedSecret });

      const panel = await screen.findByRole("region", { name: "Identity" });
      expect(
        await within(panel).findByText("The JWT SSO secret is set."),
      ).toBeInTheDocument();
      expect(within(panel).getByText(TRUST_WARNING)).toBeInTheDocument();
    },
  );

  it.each([
    { edit: (origins: HTMLElement) => userEvent.clear(origins), saved: [] },
    {
      edit: (origins: HTMLElement) =>
        userEvent.type(origins, "{enter} https://api.acme.com {enter}"),
      saved: ["https://crm.acme.com", "https://api.acme.com"],
    },
  ])(
    "saves the origins allowed to receive the identity, one per line: $saved",
    async ({ edit, saved }) => {
      setup({ identityOrigins: ["https://crm.acme.com"] });

      const { origins } = await findIdentityPanel();
      expect(origins).toHaveValue("https://crm.acme.com");
      await edit(origins);
      await clickButton(getPageHeader(), "Save");

      await waitFor(() =>
        expect(getRouteRequests("update-setting")).toEqual([
          {
            pathname: "/api/setting/http-request-identity-allowed-origins",
            body: { value: saved },
          },
        ]),
      );
      await waitFor(() =>
        expect(
          within(getPageHeader()).queryByRole("button", { name: "Save" }),
        ).not.toBeInTheDocument(),
      );
    },
  );

  it("offers Cancel and Save in the page header once the origins change, as an action's page does, and Cancel puts back the saved origins", async () => {
    setup({ identityOrigins: ["https://crm.acme.com"] });

    const { panel, origins } = await findIdentityPanel();
    const header = getPageHeader();
    expect(
      within(header).queryByRole("button", { name: "Save" }),
    ).not.toBeInTheDocument();

    await userEvent.type(origins, "{enter}https://api.acme.com");
    expect(within(header).getByRole("button", { name: "Save" })).toBeEnabled();
    expect(
      within(panel).queryByRole("button", { name: "Save" }),
    ).not.toBeInTheDocument();

    await clickButton(header, "Cancel");
    expect(origins).toHaveValue("https://crm.acme.com");
    expect(
      within(header).queryByRole("button", { name: "Cancel" }),
    ).not.toBeInTheDocument();
    expect(getRouteRequests("update-setting")).toEqual([]);
  });

  it("asks before leaving the page with origins that aren't saved", async () => {
    setup();

    const { origins } = await findIdentityPanel();
    await userEvent.type(origins, "https://api.acme.com");
    await userEvent.click(screen.getByRole("tab", { name: "Actions" }));

    expect(
      await screen.findByText("Discard your changes?"),
    ).toBeInTheDocument();
  });

  it("shows an origin the backend refuses on the origins field", async () => {
    const message =
      'Invalid origin: "crm.acme.com". Expected scheme://host[:port] with scheme http or https.';
    setup();
    setupUpdateSettingEndpoint({ status: 400, body: message });

    const { panel, origins } = await findIdentityPanel();
    await userEvent.type(origins, "crm.acme.com");
    await clickButton(getPageHeader(), "Save");

    expect(await within(panel).findByText(message)).toBeInTheDocument();
    expect(origins).toHaveAttribute("aria-invalid", "true");
  });

  it("shows origins that an environment variable sets, read-only and with no save", async () => {
    setup({
      identityOrigins: ["https://crm.acme.com"],
      areIdentityOriginsFromEnv: true,
    });

    const { panel, origins } = await findIdentityPanel();
    expect(
      await within(panel).findByText(
        /MB_HTTP_REQUEST_IDENTITY_ALLOWED_ORIGINS/,
      ),
    ).toBeInTheDocument();
    expect(origins).toHaveValue("https://crm.acme.com");
    expect(origins).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: "Save" }),
    ).not.toBeInTheDocument();
  });

  it("refetches the HTTP actions after the origins are saved, since their status depends on them", async () => {
    setup({ hasHttpActionList: true });
    const actionListCalls = () =>
      fetchMock.callHistory.calls("path:/api/action");
    // one request for each HTTP action type
    await waitFor(() => expect(actionListCalls()).toHaveLength(2));

    const { origins } = await findIdentityPanel();
    await userEvent.type(origins, "https://crm.acme.com");
    await clickButton(getPageHeader(), "Save");

    await waitFor(() => expect(actionListCalls()).toHaveLength(4));
  });
});
