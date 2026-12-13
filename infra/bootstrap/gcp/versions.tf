terraform {
  required_version = ">= 1.10"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
  }

  # Bootstrap state stays local (this stack creates the remote backend).
  # The state file is gitignored; see infra/bootstrap/README.md.
}

# Credentials: `gcloud auth application-default login` (project Owner).
provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id
}
