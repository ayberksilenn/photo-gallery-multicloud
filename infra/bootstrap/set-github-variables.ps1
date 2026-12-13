# Reads the bootstrap outputs and stores them as GitHub Actions *variables*.
# None of these values are secrets (IDs, names, a role ARN); authentication
# itself happens through OIDC federation, so the repo holds no secrets at all.
#
# Usage (from the repo root, after `gh auth login`):
#   pwsh infra/bootstrap/set-github-variables.ps1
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
$aws   = Get-Outputs (Join-Path $PSScriptRoot 'aws')

$vars = [ordered]@{
  AZURE_CLIENT_ID          = $azure.azure_client_id.value
  AZURE_TENANT_ID          = $azure.azure_tenant_id.value
  AZURE_SUBSCRIPTION_ID    = $azure.azure_subscription_id.value
  AZURE_APP_RESOURCE_GROUP = $azure.app_resource_group.value
  TFSTATE_RESOURCE_GROUP   = $azure.tfstate_resource_group.value
  TFSTATE_STORAGE_ACCOUNT  = $azure.tfstate_storage_account.value
  TFSTATE_CONTAINER        = $azure.tfstate_container.value
  AWS_ROLE_ARN             = $aws.aws_role_arn.value
  AWS_REGION               = $aws.aws_region.value
  AWS_TFSTATE_BUCKET       = $aws.aws_tfstate_bucket.value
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
