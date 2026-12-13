terraform {
  required_version = ">= 1.10"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }

  # Partial configuration: bucket is passed with -backend-config
  # (GitHub variable GCP_TFSTATE_BUCKET). GCS locks state natively.
  backend "gcs" {
    prefix = "gcp"
  }
}

# Credentials: CI uses GitHub -> GCP workload identity federation;
# locally `gcloud auth application-default login`.
provider "google" {
  project = var.project_id
  region  = var.region
}

# Only used to write the GCP settings into the Azure Key Vault.
# Credentials come from ARM_* environment variables (OIDC in CI).
provider "azurerm" {
  features {
    key_vault {
      purge_soft_deleted_secrets_on_destroy = true
      recover_soft_deleted_secrets          = true
    }
  }
}
