variable "subscription_id" {
  description = "Azure subscription ID (az account show --query id -o tsv)."
  type        = string
}

variable "location" {
  description = "Azure region. Static Web Apps Free is offered in westeurope, westus2, centralus, eastus2, eastasia."
  type        = string
  default     = "westeurope"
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
