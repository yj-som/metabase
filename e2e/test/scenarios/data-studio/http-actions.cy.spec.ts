import { enableJwtAuth } from "e2e/support/helpers/e2e-jwt-helpers";

const { H } = cy;

const APP_SLUG = "deal-desk";
const ACTION_NAME = "requestDiscount";

describe("scenarios > data studio > HTTP actions under a read-only remote sync", () => {
  beforeEach(() => {
    H.restore();
    cy.signInAsAdmin();
    H.activateToken("bleeding-edge");
  });

  it("keeps synced actions and an app's list of them unchangeable, while this instance sets the values they need", () => {
    enableJwtAuth();
    H.syncHttpActionsRepository({
      message: "Add the Deal desk app and its HTTP actions",
    });

    cy.log("git manages the actions: there is no new action");
    cy.visit("/data-studio/http-actions");
    cy.findByTestId("http-actions-page").within(() => {
      cy.findByText("Managed in git").should("be.visible");
      cy.findByRole("button", { name: /New/ }).should("not.exist");
    });
    cy.findByRole("row", { name: new RegExp(ACTION_NAME) })
      .should("contain", "Needs setup")
      .within(() => {
        cy.findByRole("button", { name: `${ACTION_NAME} options` }).should(
          "not.exist",
        );
      });

    cy.log("and no change to an action");
    cy.findByRole("row", { name: new RegExp(ACTION_NAME) }).click();
    cy.findByTestId("http-action-page").within(() => {
      cy.findByText("Managed in git").should("be.visible");
      cy.findByLabelText("URL").should("be.disabled");
    });
    cy.findByTestId("http-action-header").within(() => {
      cy.findByRole("button", { name: "Action options" }).should("not.exist");
      cy.findByRole("button", { name: "Save" }).should("not.exist");
    });

    cy.log("nor to the actions an app may call");
    cy.visit(`/data-studio/apps/${APP_SLUG}/actions`);
    cy.findByTestId("data-app-actions").within(() => {
      cy.findByText("Managed in git").should("be.visible");
      cy.findByRole("row", { name: new RegExp(ACTION_NAME) }).should(
        "be.visible",
      );
      cy.findByRole("button", { name: /Allow HTTP action/ }).should(
        "not.exist",
      );
      cy.findByRole("button", { name: `${ACTION_NAME} options` }).should(
        "not.exist",
      );
    });

    cy.log(
      "the values an action uses are this instance's, so they are set here",
    );
    cy.visit("/data-studio/http-actions/variables");
    cy.findByRole("row", { name: /crm_base_url/ })
      .findByRole("button", { name: "Set value" })
      .click();
    H.modal().within(() => {
      cy.findByLabelText("Value").type(H.HTTP_ACTIONS_TEST_BACKEND_URL);
      cy.findByRole("button", { name: "Create" }).click();
    });
    cy.findByRole("row", { name: /crm_base_url/ })
      .should("contain", H.HTTP_ACTIONS_TEST_BACKEND_URL)
      .and("contain", "Set");

    cy.findByRole("tab", { name: "Secrets" }).click();
    cy.findByRole("row", { name: /crm_api_token/ })
      .findByRole("button", { name: "Set value" })
      .click();
    H.modal().within(() => {
      cy.findByLabelText("Value").type(H.HTTP_ACTIONS_CRM_API_TOKEN);
      cy.findByLabelText("Allowed origins").type(
        H.HTTP_ACTIONS_TEST_BACKEND_URL,
      );
      cy.findByRole("button", { name: "Create" }).click();
    });
    cy.findByRole("row", { name: /crm_api_token/ })
      .should("contain", H.HTTP_ACTIONS_TEST_BACKEND_URL)
      .and("contain", "Set");

    cy.findByRole("tab", { name: "Identity" }).click();
    cy.findByLabelText("Origins that receive the identity").type(
      H.HTTP_ACTIONS_TEST_BACKEND_URL,
    );
    cy.findByTestId("http-actions-section-header")
      .findByRole("button", { name: "Save" })
      .click();
    cy.findByTestId("http-actions-section-header")
      .findByRole("button", { name: "Save" })
      .should("not.exist");

    cy.log("which is all the synced action needed");
    cy.findByRole("tab", { name: "Actions" }).click();
    cy.findByRole("row", { name: new RegExp(ACTION_NAME) }).should(
      "contain",
      "OK",
    );
  });
});
