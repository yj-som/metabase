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
    cy.visit("/data-studio/actions");
    cy.findByTestId("library-page").within(() => {
      cy.findByRole("row", { name: new RegExp(ACTION_NAME) }).should(
        "be.visible",
      );
      cy.findByRole("button", { name: /New/ }).should("not.exist");
    });

    cy.log("and no change to an action");
    cy.findByRole("row", { name: new RegExp(ACTION_NAME) }).click();
    cy.findByTestId("http-action-page").within(() => {
      cy.findByLabelText("URL").should("be.disabled");
    });
    cy.findByTestId("http-action-header").within(() => {
      cy.findByRole("button", { name: "Action options" }).should("not.exist");
      cy.findByRole("button", { name: "Save" }).should("not.exist");
    });

    cy.log("nor to the actions an app may call");
    cy.visit(`/data-studio/apps/${APP_SLUG}/actions`);
    cy.findByTestId("data-app-actions").within(() => {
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
    cy.visit("/data-studio/actions/variables");
    cy.findByRole("row", { name: /crm_base_url/ })
      .findByRole("button", { name: "crm_base_url options" })
      .click();
    cy.findByRole("menuitem", { name: /Set value/ }).click();
    cy.findByLabelText("Name").should("have.value", "crm_base_url");
    cy.findByLabelText("Value").type(H.HTTP_ACTIONS_TEST_BACKEND_URL);
    saveValuePageAndGoBackTo("Variables");
    cy.findByRole("row", { name: /crm_base_url/ }).should(
      "contain",
      H.HTTP_ACTIONS_TEST_BACKEND_URL,
    );

    cy.findByRole("tab", { name: "Secrets" }).click();
    cy.findByRole("row", { name: /crm_api_token/ })
      .findByRole("button", { name: "crm_api_token options" })
      .click();
    cy.findByRole("menuitem", { name: /Set value/ }).click();
    cy.findByLabelText("Name").should("have.value", "crm_api_token");
    cy.findByLabelText("Value").type(H.HTTP_ACTIONS_CRM_API_TOKEN);
    cy.findByLabelText("Allowed origins").type(H.HTTP_ACTIONS_TEST_BACKEND_URL);
    saveValuePageAndGoBackTo("Secrets");
    cy.findByRole("row", { name: /crm_api_token/ }).should(
      "contain",
      H.HTTP_ACTIONS_TEST_BACKEND_URL,
    );

    cy.findByRole("tab", { name: "Identity" }).click();
    cy.findByLabelText("Origins that receive the identity").type(
      H.HTTP_ACTIONS_TEST_BACKEND_URL,
    );
    cy.findByTestId("data-actions-header")
      .findByRole("button", { name: "Save" })
      .click();
    cy.findByTestId("data-actions-header")
      .findByRole("button", { name: "Save" })
      .should("not.exist");
  });
});

/** Saves a new secret or variable on its page, waits for the saved one's page, and goes back to the list `listName`. */
function saveValuePageAndGoBackTo(listName: "Secrets" | "Variables") {
  cy.findByTestId("http-request-value-header")
    .findByRole("button", { name: "Save" })
    .click();
  cy.location("pathname").should("match", /\/\d+$/);
  cy.findByTestId("http-request-value-header")
    .findByRole("link", { name: listName })
    .click();
}
