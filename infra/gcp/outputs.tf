output "photos_bucket" {
  value = google_storage_bucket.photos.name
}

output "thumbnail_function" {
  value = google_cloudfunctions2_function.thumbnail.name
}

output "api_service_account" {
  value = google_service_account.api.email
}

output "api_wif_audience" {
  description = "STS audience the API uses (also stored in Key Vault as gcp-wif-audience)."
  value       = "//iam.googleapis.com/${google_iam_workload_identity_pool_provider.azure.name}"
}
