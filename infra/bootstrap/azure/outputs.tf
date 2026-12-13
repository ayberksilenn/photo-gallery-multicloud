output "azure_client_id" {
  description = "GitHub variable AZURE_CLIENT_ID (CI identity, not a secret)."
  value       = azuread_application.github.client_id
}

output "azure_tenant_id" {
  description = "GitHub variable AZURE_TENANT_ID."
  value       = data.azurerm_client_config.current.tenant_id
}

output "azure_subscription_id" {
  description = "GitHub variable AZURE_SUBSCRIPTION_ID."
  value       = var.subscription_id
}

output "app_resource_group" {
  description = "GitHub variable AZURE_APP_RESOURCE_GROUP."
  value       = azurerm_resource_group.app.name
}

output "tfstate_resource_group" {
  description = "GitHub variable TFSTATE_RESOURCE_GROUP."
  value       = azurerm_resource_group.tfstate.name
}

output "tfstate_storage_account" {
  description = "GitHub variable TFSTATE_STORAGE_ACCOUNT."
  value       = azurerm_storage_account.tfstate.name
}

output "tfstate_container" {
  description = "GitHub variable TFSTATE_CONTAINER."
  value       = azurerm_storage_container.tfstate.name
}
