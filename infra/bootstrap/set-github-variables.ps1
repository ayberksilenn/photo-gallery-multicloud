# Reads the bootstrap outputs and stores them as GitHub Actions *variables*.
# None of these values are secrets (IDs, names, a provider resource name);
# authentication itself happens through OIDC federation, so the repo holds no secrets.
#
# Usage (from the repo root, after `gh auth login`):
#   powershell -File infra/bootstrap/set-github-variables.ps1
param(
  [string]$Repo = ""
)
$ErrorActionPreference = 'Stop'

function Get-Outputs([string]$Dir) {
  $json = terraform "-chdir=$Dir" output -json
  if (-not $json) { return @{} }
  return $json | ConvertFrom-Json
}

$azure = Get-Outputs (Join-Path $PSScriptRoot 'azure')
$gcp   = Get-Outputs (Join-Path $PSScriptRoot 'gcp')

$vars = [ordered]@{
  AZURE_CLIENT_ID          = $azure.azure_client_id.value
  AZURE_TENANT_ID          = $azure.azure_tenant_id.value
  AZURE_SUBSCRIPTION_ID    = $azure.azure_subscription_id.value
  AZURE_APP_RESOURCE_GROUP = $azure.app_resource_group.value
  TFSTATE_RESOURCE_GROUP   = $azure.tfstate_resource_group.value
  TFSTATE_STORAGE_ACCOUNT  = $azure.tfstate_storage_account.value
  TFSTATE_CONTAINER        = $azure.tfstate_container.value
  GCP_PROJECT_ID           = $gcp.gcp_project_id.value
  GCP_REGION               = $gcp.gcp_region.value
  GCP_TFSTATE_BUCKET       = $gcp.gcp_tfstate_bucket.value
  GCP_WIF_PROVIDER         = $gcp.gcp_wif_provider.value
  GCP_SERVICE_ACCOUNT      = $gcp.gcp_service_account.value
}

$repoArgs = @()
if ($Repo) { $repoArgs = @('--repo', $Repo) }

foreach ($name in $vars.Keys) {
  $value = $vars[$name]
  if ([string]::IsNullOrWhiteSpace($value)) {
    Write-Host "skip  $name (stack not applied yet)"
    continue
  }
  gh variable set $name --body $value @repoArgs
  Write-Host "set   $name"
}
