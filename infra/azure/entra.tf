# ---------------------------------------------------------------------------
# Entra ID app registration for the gallery: one app that is both the SPA
# (MSAL, auth code + PKCE) and the protected API (exposes Photos.ReadWrite).
# CI creates it with Graph Application.ReadWrite.OwnedBy and stays its owner.
# ---------------------------------------------------------------------------
data "azuread_client_config" "current" {}

resource "random_uuid" "api_scope_id" {}

resource "azuread_application" "web" {
  display_name     = "${var.project}-web"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azuread_client_config.current.object_id]

  single_page_application {
    redirect_uris = concat(
      ["${local.spa_origin}/"],
      [for origin in var.dev_origins : "${origin}/"]
    )
  }

  api {
    requested_access_token_version = 2

    oauth2_permission_scope {
      id                         = random_uuid.api_scope_id.result
      value                      = var.api_scope_name
      type                       = "User"
      enabled                    = true
      admin_consent_display_name = "Read and upload photos"
      admin_consent_description  = "Allows the gallery web app to list, upload and delete the signed-in user's photos."
      user_consent_display_name  = "Read and upload your photos"
      user_consent_description   = "Allows the gallery web app to list, upload and delete your photos."
    }
  }

  # identifier_uris is managed by azuread_application_identifier_uri below
  # (it needs this app's own client_id).
  lifecycle {
    ignore_changes = [identifier_uris]
  }
}

resource "azuread_application_identifier_uri" "web" {
  application_id = azuread_application.web.id
  identifier_uri = "api://${azuread_application.web.client_id}"
}

# The SPA is pre-authorized for its own API scope: no consent prompt for it.
resource "azuread_application_pre_authorized" "web_self" {
  application_id       = azuread_application.web.id
  authorized_client_id = azuread_application.web.client_id
  permission_ids       = [random_uuid.api_scope_id.result]
}

# ---------------------------------------------------------------------------
# Azure -> GCP federation audience. The Function App's managed identity asks
# Entra for a token for this app (api://<client-id>); GCP's workload identity
# pool (infra/gcp) trusts tokens with that audience from this tenant whose
# subject is the Function App's identity. No GCP service account key exists.
# ---------------------------------------------------------------------------
resource "azuread_application" "gcp_federation" {
  display_name     = "${var.project}-gcp-federation"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azuread_client_config.current.object_id]

  lifecycle {
    ignore_changes = [identifier_uris]
  }
}

resource "azuread_application_identifier_uri" "gcp_federation" {
  application_id = azuread_application.gcp_federation.id
  identifier_uri = "api://${azuread_application.gcp_federation.client_id}"
}

resource "azuread_service_principal" "gcp_federation" {
  client_id = azuread_application.gcp_federation.client_id
  owners    = [data.azuread_client_config.current.object_id]
}

locals {
  gcp_federation_audience = "api://${azuread_application.gcp_federation.client_id}"
}

resource "azuread_service_principal" "web" {
  client_id                    = azuread_application.web.client_id
  app_role_assignment_required = false
  owners                       = [data.azuread_client_config.current.object_id]
}
