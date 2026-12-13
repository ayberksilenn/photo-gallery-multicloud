terraform {
  required_version = ">= 1.10"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # Bootstrap state stays local (chicken-and-egg: this stack creates the remote
  # backend). The state file is gitignored; see infra/bootstrap/README.md.
}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
  # Shared-key access is disabled on the state account, so use Entra ID for data plane.
  storage_use_azuread = true
}

provider "azuread" {}
