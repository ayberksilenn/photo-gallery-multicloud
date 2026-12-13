variable "region" {
  description = "AWS region for state and all application resources."
  type        = string
  default     = "eu-central-1"
}

variable "project" {
  description = "Name prefix. Application resources must start with this prefix: the CI role is scoped to it."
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

variable "create_github_oidc_provider" {
  description = "Set false if the account already has the token.actions.githubusercontent.com OIDC provider."
  type        = bool
  default     = true
}

variable "budget_alert_email" {
  description = "Optional: e-mail for the monthly AWS budget alert. Leave empty to skip the budget."
  type        = string
  default     = ""
}

variable "budget_amount_usd" {
  description = "Monthly AWS budget in USD."
  type        = string
  default     = "1"
}
