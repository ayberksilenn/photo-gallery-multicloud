variable "project_id" {
  description = "GCP project ID (GitHub variable GCP_PROJECT_ID)."
  type        = string
}

variable "region" {
  description = "Region for the bucket and the function. us-central1 is inside the Cloud Storage always-free tier."
  type        = string
  default     = "us-central1"
}

variable "firestore_location" {
  description = "Firestore location (nam5 = US multi-region that contains us-central1)."
  type        = string
  default     = "nam5"
}

variable "project" {
  description = "Name prefix for resources."
  type        = string
  default     = "photo-gallery"
}

# --- Where to read the Azure stack's outputs from --------------------------
variable "tfstate_resource_group" {
  description = "Resource group of the Terraform state storage account (GitHub variable TFSTATE_RESOURCE_GROUP)."
  type        = string
}

variable "tfstate_storage_account" {
  description = "Terraform state storage account (GitHub variable TFSTATE_STORAGE_ACCOUNT)."
  type        = string
}

variable "tfstate_container" {
  description = "Terraform state container."
  type        = string
  default     = "tfstate"
}

# --- Application settings ---------------------------------------------------
variable "max_upload_mb" {
  description = "Largest accepted upload. Enforced by the signed POST policy and re-checked by the function."
  type        = number
  default     = 10
}

variable "thumbnail_size" {
  description = "Longest edge of generated thumbnails, in pixels."
  type        = number
  default     = 400
}
