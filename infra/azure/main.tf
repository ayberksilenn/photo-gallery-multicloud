data "azurerm_client_config" "current" {}

data "azurerm_resource_group" "app" {
  name = var.app_resource_group
}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

locals {
  suffix     = random_string.suffix.result
  spa_origin = "https://${azurerm_static_web_app.web.default_host_name}"
  tags = {
    project    = var.project
    managed_by = "terraform"
    stack      = "azure"
  }

  # Everything GCP-related reaches the Function App only through Key Vault.
  # infra/gcp writes these secrets; the app reads them as Key Vault references.
  # No GCP key is involved: the app's managed identity is federated to a GCP
  # service account (workload identity federation).
  gcp_secret_settings = {
    GCP_PROJECT_ID      = "gcp-project-id"
    GCP_BUCKET          = "gcp-photos-bucket"
    GCP_SERVICE_ACCOUNT = "gcp-api-service-account"
    GCP_WIF_AUDIENCE    = "gcp-wif-audience"
  }
}

# ---------------------------------------------------------------------------
# Front end: Static Web Apps (Free)
# ---------------------------------------------------------------------------
resource "azurerm_static_web_app" "web" {
  name                = "swa-${var.project}-${local.suffix}"
  resource_group_name = data.azurerm_resource_group.app.name
  location            = var.location
  sku_tier            = "Free"
  sku_size            = "Free"
  tags                = merge(local.tags, { demo = "pr-plan" })

  lifecycle {
    # The static-web-apps-deploy action records the source repo/branch on each upload;
    # without this every plan would show a spurious in-place update.
    ignore_changes = [repository_url, repository_branch]
  }
}

# ---------------------------------------------------------------------------
# Monitoring (pay-per-GB with a daily cap well inside the free 5 GB/month)
# ---------------------------------------------------------------------------
resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-${var.project}-${local.suffix}"
  resource_group_name = data.azurerm_resource_group.app.name
  location            = var.function_location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.1
  tags                = local.tags
}

resource "azurerm_application_insights" "api" {
  name                = "appi-${var.project}-${local.suffix}"
  resource_group_name = data.azurerm_resource_group.app.name
  location            = var.function_location
  workspace_id        = azurerm_log_analytics_workspace.main.id
  application_type    = "Node.JS"
  tags                = local.tags
}

# ---------------------------------------------------------------------------
# API: Azure Functions on the Consumption plan (scale to zero)
# ---------------------------------------------------------------------------
resource "azurerm_storage_account" "func" {
  name                            = "stpgfunc${local.suffix}"
  resource_group_name             = data.azurerm_resource_group.app.name
  location                        = var.function_location
  account_kind                    = "StorageV2"
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  allow_nested_items_to_be_public = false
  tags                            = local.tags
}

resource "azurerm_service_plan" "api" {
  name                = "asp-${var.project}-${local.suffix}"
  resource_group_name = data.azurerm_resource_group.app.name
  location            = var.function_location
  os_type             = "Windows"
  sku_name            = "Y1"
  tags                = local.tags
}

resource "azurerm_windows_function_app" "api" {
  name                        = "func-${var.project}-${local.suffix}"
  resource_group_name         = data.azurerm_resource_group.app.name
  location                    = var.function_location
  service_plan_id             = azurerm_service_plan.api.id
  storage_account_name        = azurerm_storage_account.func.name
  storage_account_access_key  = azurerm_storage_account.func.primary_access_key
  functions_extension_version = "~4"
  https_only                  = true
  builtin_logging_enabled     = false

  identity {
    type = "SystemAssigned"
  }

  site_config {
    application_insights_connection_string = azurerm_application_insights.api.connection_string
    ftps_state                             = "Disabled"
    minimum_tls_version                    = "1.2"
    http2_enabled                          = true
    use_32_bit_worker                      = false

    application_stack {
      node_version = var.node_version
    }

    cors {
      allowed_origins     = concat([local.spa_origin], var.dev_origins)
      support_credentials = false
    }
  }

  app_settings = merge(
    {
      WEBSITE_RUN_FROM_PACKAGE = "1"
      ENTRA_TENANT_ID          = data.azurerm_client_config.current.tenant_id
      ENTRA_API_CLIENT_ID      = azuread_application.web.client_id
      ENTRA_REQUIRED_SCOPE     = var.api_scope_name
      # Resource the managed identity requests a token for; GCP STS trusts it.
      AZURE_FEDERATION_RESOURCE = local.gcp_federation_audience
    },
    {
      for setting, secret in local.gcp_secret_settings :
      setting => "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.main.name};SecretName=${secret})"
    }
  )

  tags = local.tags
}

# ---------------------------------------------------------------------------
# Secrets: Key Vault (RBAC mode). The Function App reads, infra/gcp writes.
# ---------------------------------------------------------------------------
resource "azurerm_key_vault" "main" {
  name                          = "kv-pg-${local.suffix}"
  resource_group_name           = data.azurerm_resource_group.app.name
  location                      = var.function_location
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = "standard"
  rbac_authorization_enabled    = true
  soft_delete_retention_days    = 7
  purge_protection_enabled      = false
  public_network_access_enabled = true
  tags                          = local.tags
}

resource "azurerm_role_assignment" "func_kv_secrets_user" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_windows_function_app.api.identity[0].principal_id
  principal_type       = "ServicePrincipal"
}
