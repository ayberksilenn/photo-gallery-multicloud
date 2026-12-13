data "google_project" "current" {}

# Outputs of infra/azure: SWA origin (CORS), Function identity (federation),
# Key Vault (where the GCP settings are written).
data "terraform_remote_state" "azure" {
  backend = "azurerm"
  config = {
    resource_group_name  = var.tfstate_resource_group
    storage_account_name = var.tfstate_storage_account
    container_name       = var.tfstate_container
    key                  = "azure.tfstate"
    use_azuread_auth     = true
  }
}

locals {
  azure            = data.terraform_remote_state.azure.outputs
  max_upload_bytes = var.max_upload_mb * 1024 * 1024
  labels = {
    project    = var.project
    managed_by = "terraform"
    stack      = "gcp"
  }
}

# ---------------------------------------------------------------------------
# Cloud Storage: private bucket for originals/ and thumbnails/
# ---------------------------------------------------------------------------
resource "google_storage_bucket" "photos" {
  name                        = "${var.project_id}-photos"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true # demo project: allow `terraform destroy` with objects inside
  labels                      = local.labels

  # Browsers upload straight to GCS (signed POST policy) and read via signed GET.
  cors {
    origin          = local.azure.allowed_origins
    method          = ["POST", "GET", "HEAD"]
    response_header = ["Content-Type", "ETag", "Location"]
    max_age_seconds = 3000
  }
}

# ---------------------------------------------------------------------------
# Firestore (native mode): users/{userId}/photos/{photoId}
# ---------------------------------------------------------------------------
resource "google_firestore_database" "main" {
  name                    = "(default)"
  location_id             = var.firestore_location
  type                    = "FIRESTORE_NATIVE"
  delete_protection_state = "DELETE_PROTECTION_DISABLED"
  deletion_policy         = "DELETE"
}

# TTL: records of uploads that never completed are deleted automatically.
# The thumbnail function removes expiresAt once processing succeeds.
resource "google_firestore_field" "photos_ttl" {
  database   = google_firestore_database.main.name
  collection = "photos"
  field      = "expiresAt"

  ttl_config {}
}

# ---------------------------------------------------------------------------
# Service accounts
# ---------------------------------------------------------------------------
resource "google_service_account" "api" {
  account_id   = "${var.project}-api"
  display_name = "Gallery API (used from Azure Functions via workload identity federation)"
}

resource "google_service_account" "thumbnail" {
  account_id   = "${var.project}-thumb"
  display_name = "Thumbnail function runtime and trigger"
}

resource "google_service_account" "build" {
  account_id   = "${var.project}-build"
  display_name = "Cloud Build for the thumbnail function"
}

# API: read/write/delete objects, sign URLs as itself, read/write Firestore.
resource "google_storage_bucket_iam_member" "api_objects" {
  bucket = google_storage_bucket.photos.name
  role   = "roles/storage.objectUser"
  member = google_service_account.api.member
}

resource "google_service_account_iam_member" "api_sign_self" {
  # Signed URLs/policies without a key are signed through the IAM Credentials
  # signBlob API, which needs Token Creator on the service account itself.
  service_account_id = google_service_account.api.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = google_service_account.api.member
}

resource "google_project_iam_member" "api_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = google_service_account.api.member
}

# Thumbnail function: objects in the photo bucket, Firestore, receive events.
resource "google_storage_bucket_iam_member" "thumbnail_objects" {
  bucket = google_storage_bucket.photos.name
  role   = "roles/storage.objectUser"
  member = google_service_account.thumbnail.member
}

resource "google_project_iam_member" "thumbnail" {
  for_each = toset(["roles/datastore.user", "roles/eventarc.eventReceiver", "roles/run.invoker"])

  project = var.project_id
  role    = each.key
  member  = google_service_account.thumbnail.member
}

resource "google_project_iam_member" "build" {
  project = var.project_id
  role    = "roles/cloudbuild.builds.builder"
  member  = google_service_account.build.member
}

# Cloud Storage publishes object events to Pub/Sub for Eventarc.
data "google_storage_project_service_account" "gcs" {}

resource "google_project_iam_member" "gcs_pubsub" {
  project = var.project_id
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${data.google_storage_project_service_account.gcs.email_address}"
}

# ---------------------------------------------------------------------------
# Azure Functions -> GCP: workload identity federation (no service account key)
# Accepts only Entra tokens from our tenant, for our federation audience,
# whose subject is the Function App's managed identity.
# ---------------------------------------------------------------------------
resource "google_iam_workload_identity_pool" "azure" {
  workload_identity_pool_id = "azure-functions"
  display_name              = "Azure Functions"
}

resource "google_iam_workload_identity_pool_provider" "azure" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.azure.workload_identity_pool_id
  workload_identity_pool_provider_id = "entra"
  display_name                       = "Entra ID (managed identity)"

  attribute_mapping = {
    "google.subject" = "assertion.sub"
  }
  attribute_condition = "assertion.sub == '${local.azure.function_principal_id}'"

  oidc {
    issuer_uri        = "https://sts.windows.net/${local.azure.entra_tenant_id}/"
    allowed_audiences = [local.azure.gcp_federation_audience]
  }
}

resource "google_service_account_iam_member" "api_wif" {
  service_account_id = google_service_account.api.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.azure.name}/subject/${local.azure.function_principal_id}"
}

# ---------------------------------------------------------------------------
# Thumbnail: Cloud Run function (2nd gen), triggered by object finalize.
# Cloud Build installs dependencies on Linux, so sharp gets Linux binaries.
# ---------------------------------------------------------------------------
resource "google_storage_bucket" "sources" {
  name                        = "${var.project_id}-gcf-sources"
  location                    = upper(var.region)
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true
  labels                      = local.labels

  lifecycle_rule {
    condition {
      age = 30
    }
    action {
      type = "Delete"
    }
  }
}

data "archive_file" "thumbnail" {
  type        = "zip"
  source_dir  = "${path.module}/../../functions/thumbnail"
  output_path = "${path.module}/.build/thumbnail.zip"
  excludes    = ["node_modules", "node_modules/**", "test", "test/**", "README.md"]
}

resource "google_storage_bucket_object" "thumbnail_source" {
  # Content-addressed name: a code change uploads a new object and redeploys.
  name   = "thumbnail-${data.archive_file.thumbnail.output_md5}.zip"
  bucket = google_storage_bucket.sources.name
  source = data.archive_file.thumbnail.output_path
}

resource "google_cloudfunctions2_function" "thumbnail" {
  name     = "${var.project}-thumbnail"
  location = var.region
  labels   = local.labels

  build_config {
    runtime         = "nodejs22"
    entry_point     = "makeThumbnail"
    service_account = google_service_account.build.id

    source {
      storage_source {
        bucket = google_storage_bucket.sources.name
        object = google_storage_bucket_object.thumbnail_source.name
      }
    }
  }

  service_config {
    min_instance_count             = 0 # scale to zero
    max_instance_count             = 3
    available_memory               = "1Gi"
    timeout_seconds                = 60
    ingress_settings               = "ALLOW_INTERNAL_ONLY"
    all_traffic_on_latest_revision = true
    service_account_email          = google_service_account.thumbnail.email

    environment_variables = {
      THUMBNAIL_SIZE   = tostring(var.thumbnail_size)
      MAX_UPLOAD_BYTES = tostring(local.max_upload_bytes)
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.storage.object.v1.finalized"
    retry_policy          = "RETRY_POLICY_DO_NOT_RETRY"
    service_account_email = google_service_account.thumbnail.email

    event_filters {
      attribute = "bucket"
      value     = google_storage_bucket.photos.name
    }
  }

  depends_on = [
    google_project_iam_member.build,
    google_project_iam_member.thumbnail,
    google_project_iam_member.gcs_pubsub,
    google_storage_bucket_iam_member.thumbnail_objects,
    google_firestore_database.main,
  ]
}

# ---------------------------------------------------------------------------
# Hand the GCP settings to the Azure side through Key Vault.
# None of them is a credential: access is keyless (federation above).
# ---------------------------------------------------------------------------
locals {
  key_vault_secrets = {
    "gcp-project-id"          = var.project_id
    "gcp-photos-bucket"       = google_storage_bucket.photos.name
    "gcp-api-service-account" = google_service_account.api.email
    "gcp-wif-audience"        = "//iam.googleapis.com/${google_iam_workload_identity_pool_provider.azure.name}"
  }
}

resource "azurerm_key_vault_secret" "gcp" {
  for_each = local.key_vault_secrets

  name         = each.key
  value        = each.value
  key_vault_id = local.azure.key_vault_id
  content_type = "text/plain"
}
