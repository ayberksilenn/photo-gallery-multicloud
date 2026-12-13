# Consumed by infra/gcp (terraform_remote_state) and by the deploy workflow.

output "function_principal_id" {
  description = "Object ID of the Function App's managed identity (subject of its Entra tokens)."
  value       = azurerm_windows_function_app.api.identity[0].principal_id
}

output "gcp_federation_audience" {
  description = "Audience of the managed identity tokens that GCP workload identity federation accepts."
  value       = local.gcp_federation_audience
}

output "resource_group_name" {
  value = data.azurerm_resource_group.app.name
}

output "static_web_app_name" {
  value = azurerm_static_web_app.web.name
}

output "spa_origin" {
  description = "Public origin of the front end (GCS bucket CORS, Function CORS, redirect URI)."
  value       = local.spa_origin
}

output "allowed_origins" {
  description = "All origins that may call the API and upload to Cloud Storage."
  value       = concat([local.spa_origin], var.dev_origins)
}

output "function_app_name" {
  value = azurerm_windows_function_app.api.name
}

output "api_base_url" {
  value = "https://${azurerm_windows_function_app.api.default_hostname}/api"
}

output "key_vault_id" {
  value = azurerm_key_vault.main.id
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}

output "entra_tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}

output "entra_client_id" {
  description = "Client ID of the SPA/API app registration (public value)."
  value       = azuread_application.web.client_id
}

output "api_scope" {
  value = "api://${azuread_application.web.client_id}/${var.api_scope_name}"
}
