output "gcp_project_id" {
  description = "GitHub variable GCP_PROJECT_ID."
  value       = var.project_id
}

output "gcp_region" {
  description = "GitHub variable GCP_REGION."
  value       = var.region
}

output "gcp_tfstate_bucket" {
  description = "GitHub variable GCP_TFSTATE_BUCKET."
  value       = google_storage_bucket.tfstate.name
}

output "gcp_wif_provider" {
  description = "GitHub variable GCP_WIF_PROVIDER (full provider resource name, not a secret)."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "gcp_service_account" {
  description = "GitHub variable GCP_SERVICE_ACCOUNT."
  value       = google_service_account.github.email
}
