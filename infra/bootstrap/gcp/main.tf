# Note: no data sources here. On a brand-new project most APIs (including
# Cloud Resource Manager) are disabled; everything below waits for
# google_project_service.apis instead of reading the project first.

locals {
  github_repo_full = "${var.github_owner}/${var.github_repo}"

  apis = [
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "cloudfunctions.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "eventarc.googleapis.com",
    "firestore.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "logging.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "serviceusage.googleapis.com",
    "storage.googleapis.com",
    "sts.googleapis.com",
  ]

  # What infra/gcp needs to create and update its resources.
  github_roles = [
    "roles/cloudfunctions.admin",
    "roles/run.admin",
    "roles/eventarc.admin",
    "roles/storage.admin",
    "roles/datastore.owner",
    "roles/iam.serviceAccountAdmin",
    "roles/iam.serviceAccountUser",          # deploy functions that run as other service accounts
    "roles/iam.workloadIdentityPoolAdmin",   # the Azure -> GCP federation pool for the API
    "roles/resourcemanager.projectIamAdmin", # grant roles to the app's service accounts
    "roles/serviceusage.serviceUsageConsumer",
  ]
}

resource "google_project_service" "apis" {
  for_each = toset(local.apis)

  service            = each.key
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Remote state bucket (GCS backend has built-in locking)
# ---------------------------------------------------------------------------
resource "google_storage_bucket" "tfstate" {
  name                        = "${var.project_id}-tfstate"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      num_newer_versions = 10
    }
    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# GitHub Actions -> GCP: Workload Identity Federation (no service account keys)
# ---------------------------------------------------------------------------
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"
  depends_on                = [google_project_service.apis]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub OIDC"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
    "attribute.ref"        = "assertion.ref"
    "attribute.event_name" = "assertion.event_name"
  }

  # Only this repository, and only pushes to main (deploy) or pull requests (plan).
  attribute_condition = "assertion.repository == '${local.github_repo_full}' && (assertion.ref == 'refs/heads/main' || assertion.event_name == 'pull_request')"

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account" "github" {
  account_id   = "github-actions"
  display_name = "GitHub Actions (Terraform + deploy)"
  depends_on   = [google_project_service.apis]
}

resource "google_service_account_iam_member" "github_wif" {
  service_account_id = google_service_account.github.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${local.github_repo_full}"
}

resource "google_project_iam_member" "github" {
  for_each = toset(local.github_roles)

  project = var.project_id
  role    = each.key
  member  = "serviceAccount:${google_service_account.github.email}"

  # Project IAM goes through the Cloud Resource Manager API.
  depends_on = [google_project_service.apis]
}
