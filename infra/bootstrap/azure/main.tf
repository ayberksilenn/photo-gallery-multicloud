data "azurerm_client_config" "current" {}
data "azuread_client_config" "current" {}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

locals {
  github_repo_full = "${var.github_owner}/${var.github_repo}"
  # GitHub issues the OIDC sub claim for this repository with immutable IDs:
  # repo:<owner>@<owner_id>/<repo>@<repo_id>:<context>
  github_sub_prefix = "repo:${var.github_owner}@${var.github_owner_id}/${var.github_repo}@${var.github_repo_id}"
  tags = {
    project    = var.project
    managed_by = "terraform"
    stack      = "bootstrap"
  }
}

# ---------------------------------------------------------------------------
# Resource groups
#   - tfstate: holds the Terraform remote state storage account
#   - app:     every application resource (infra/azure). The CI identity only
#              gets rights on this group, not on the whole subscription.
# ---------------------------------------------------------------------------
resource "azurerm_resource_group" "tfstate" {
  name     = "rg-${var.project}-tfstate"
  location = var.location
  tags     = local.tags
}

resource "azurerm_resource_group" "app" {
  name     = "rg-${var.project}"
  location = var.location
  tags     = local.tags
}

# ---------------------------------------------------------------------------
# Remote state: storage account + container (Entra ID auth only, no keys)
# ---------------------------------------------------------------------------
resource "azurerm_storage_account" "tfstate" {
  name                            = "stpgtfstate${random_string.suffix.result}"
  resource_group_name             = azurerm_resource_group.tfstate.name
  location                        = var.resource_location
  account_kind                    = "StorageV2"
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  allow_nested_items_to_be_public = false
  shared_access_key_enabled       = false
  default_to_oauth_authentication = true

  blob_properties {
    versioning_enabled = true

    delete_retention_policy {
      days = 7
    }

    container_delete_retention_policy {
      days = 7
    }
  }

  tags = local.tags
}

resource "azurerm_storage_container" "tfstate" {
  name                  = "tfstate"
  storage_account_id    = azurerm_storage_account.tfstate.id
  container_access_type = "private"
}

# The person running bootstrap can also use the backend locally.
resource "azurerm_role_assignment" "me_tfstate_blob" {
  scope                = azurerm_storage_account.tfstate.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = data.azurerm_client_config.current.object_id
}

# The person running bootstrap can list secret NAMES (metadata) in the app Key Vault
# from the portal, but cannot read secret values. Kept here rather than in infra/azure
# so the personal object ID never appears in the public CI logs.
# The vault is created by infra/azure: set grant_me_key_vault_reader = true and
# re-apply bootstrap after the first deploy.
data "azurerm_resources" "app_key_vaults" {
  count               = var.grant_me_key_vault_reader ? 1 : 0
  resource_group_name = azurerm_resource_group.app.name
  type                = "Microsoft.KeyVault/vaults"
}

resource "azurerm_role_assignment" "me_kv_reader" {
  for_each             = var.grant_me_key_vault_reader ? toset(data.azurerm_resources.app_key_vaults[0].resources[*].id) : toset([])
  scope                = each.value
  role_definition_name = "Key Vault Reader"
  principal_id         = data.azurerm_client_config.current.object_id
}

# ---------------------------------------------------------------------------
# GitHub Actions identity (OIDC / workload identity federation, no secrets)
# ---------------------------------------------------------------------------
resource "azuread_application" "github" {
  display_name = "${var.project}-github-actions"
  owners       = [data.azuread_client_config.current.object_id]

  # Microsoft Graph: Application.ReadWrite.OwnedBy (granted below) lets CI
  # create and manage only the app registrations it owns (the SPA/API app and
  # the Azure -> GCP federation app).
  required_resource_access {
    resource_app_id = data.azuread_application_published_app_ids.well_known.result["MicrosoftGraph"]

    resource_access {
      id   = data.azuread_service_principal.msgraph.app_role_ids["Application.ReadWrite.OwnedBy"]
      type = "Role"
    }
  }
}

resource "azuread_service_principal" "github" {
  client_id = azuread_application.github.client_id
  owners    = [data.azuread_client_config.current.object_id]
}

resource "azuread_application_federated_identity_credential" "main" {
  application_id = azuread_application.github.id
  display_name   = "github-main"
  description    = "Deploy workflow on pushes to main"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = "${local.github_sub_prefix}:ref:refs/heads/main"
}

resource "azuread_application_federated_identity_credential" "pull_request" {
  application_id = azuread_application.github.id
  display_name   = "github-pull-request"
  description    = "terraform plan on pull requests"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = "${local.github_sub_prefix}:pull_request"
}

# Admin consent for the Graph application permission.
data "azuread_application_published_app_ids" "well_known" {}

data "azuread_service_principal" "msgraph" {
  client_id = data.azuread_application_published_app_ids.well_known.result["MicrosoftGraph"]
}

resource "azuread_app_role_assignment" "github_graph_owned_by" {
  app_role_id         = data.azuread_service_principal.msgraph.app_role_ids["Application.ReadWrite.OwnedBy"]
  principal_object_id = azuread_service_principal.github.object_id
  resource_object_id  = data.azuread_service_principal.msgraph.object_id
}

# ---------------------------------------------------------------------------
# Azure RBAC for the CI identity (scoped to the two resource groups)
# ---------------------------------------------------------------------------
locals {
  github_roles = {
    app_contributor = {
      scope = azurerm_resource_group.app.id
      role  = "Contributor"
    }
    # Needed so Terraform can grant the Function App's identity access to Key Vault.
    app_rbac_admin = {
      scope = azurerm_resource_group.app.id
      role  = "Role Based Access Control Administrator"
    }
    # infra/gcp writes the GCP settings into Key Vault as secrets.
    app_kv_secrets = {
      scope = azurerm_resource_group.app.id
      role  = "Key Vault Secrets Officer"
    }
    # Read/write Terraform state blobs.
    tfstate_blob = {
      scope = azurerm_storage_account.tfstate.id
      role  = "Storage Blob Data Contributor"
    }
    # Static Web App deploy token lookup and Function App restart use ARM on the app RG
    # (already covered by Contributor); Reader on tfstate RG keeps `az` lookups simple.
    tfstate_reader = {
      scope = azurerm_resource_group.tfstate.id
      role  = "Reader"
    }
  }
}

resource "azurerm_role_assignment" "github" {
  for_each = local.github_roles

  scope                = each.value.scope
  role_definition_name = each.value.role
  principal_id         = azuread_service_principal.github.object_id
  principal_type       = "ServicePrincipal"
}

# ---------------------------------------------------------------------------
# Optional cost guard: monthly budget alert on the subscription
# ---------------------------------------------------------------------------
resource "azurerm_consumption_budget_subscription" "monthly" {
  count = var.budget_alert_email == "" ? 0 : 1

  name            = "${var.project}-monthly"
  subscription_id = "/subscriptions/${var.subscription_id}"
  amount          = var.budget_amount
  time_grain      = "Monthly"

  time_period {
    start_date = formatdate("YYYY-MM-01'T'00:00:00Z", plantimestamp())
  }

  notification {
    enabled        = true
    threshold      = 50
    operator       = "GreaterThan"
    threshold_type = "Actual"
    contact_emails = [var.budget_alert_email]
  }

  notification {
    enabled        = true
    threshold      = 100
    operator       = "GreaterThan"
    threshold_type = "Forecasted"
    contact_emails = [var.budget_alert_email]
  }

  lifecycle {
    ignore_changes = [time_period]
  }
}
