variable "project" {
  description = "Name prefix for all resources."
  type        = string
  default     = "photo-gallery"
}

variable "app_resource_group" {
  description = "Application resource group created by infra/bootstrap/azure."
  type        = string
  default     = "rg-photo-gallery"
}

variable "location" {
  description = "Region for the Static Web App (Free tier regions: westeurope, westus2, centralus, eastus2, eastasia)."
  type        = string
  default     = "eastus2"
}

variable "function_location" {
  description = "Region for the Function App, Key Vault and monitoring. westeurope rejects new subscriptions for these resource types (probed with ARM validation)."
  type        = string
  default     = "swedencentral"
}

variable "node_version" {
  description = "Node.js version for the Function App (Windows Consumption)."
  type        = string
  default     = "~22"
}

variable "dev_origins" {
  description = "Extra origins allowed for local development (CORS and SPA redirect URIs)."
  type        = list(string)
  default     = ["http://localhost:5173"]
}

variable "api_scope_name" {
  description = "Delegated permission (scope) the SPA requests and the API requires."
  type        = string
  default     = "Photos.ReadWrite"
}
