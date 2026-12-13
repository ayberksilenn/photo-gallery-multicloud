variable "subscription_id" {
  description = "Azure subscription ID (az account show --query id -o tsv)."
  type        = string
}

variable "location" {
  description = "Azure region. Static Web Apps Free is offered in westeurope, westus2, centralus, eastus2, eastasia."
  type        = string
  default     = "westeurope"
}

variable "resource_location" {
  description = "Region for the state storage account. Some regions (e.g. westeurope) do not accept new subscriptions for every resource type; probe with `az deployment group validate`."
  type        = string
  default     = "swedencentral"
}

variable "project" {
  description = "Name prefix for all resources."
  type        = string
  default     = "photo-gallery"
}

variable "github_owner" {
  description = "GitHub user or organization that owns the repository."
  type        = string
}

variable "github_repo" {
  description = "GitHub repository name."
  type        = string
  default     = "photo-gallery-multicloud"
}

variable "github_owner_id" {
  description = "Numeric ID of the GitHub owner (gh api users/<owner> --jq .id). Newer repositories put it in the OIDC sub claim."
  type        = number
}

variable "github_repo_id" {
  description = "Numeric ID of the GitHub repository (gh api repos/<owner>/<repo> --jq .id)."
  type        = number
}

variable "grant_me_key_vault_reader" {
  description = "Give the person running bootstrap 'Key Vault Reader' (secret names only, no values) on the app Key Vault. Enable after the first deploy has created the vault."
  type        = bool
  default     = false
}

variable "budget_alert_email" {
  description = "Optional: e-mail for the monthly subscription budget alert. Leave empty to skip the budget."
  type        = string
  default     = ""
}

variable "budget_amount" {
  description = "Monthly budget amount in the subscription's billing currency."
  type        = number
  default     = 1
}
