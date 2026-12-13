variable "project_id" {
  description = "Existing GCP project ID (created by hand in the console, with billing linked)."
  type        = string
}

variable "region" {
  description = "Region for state and app resources. us-central1 is inside the Cloud Storage always-free tier."
  type        = string
  default     = "us-central1"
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
