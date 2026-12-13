# Bootstrap (applied once, manually)

This folder creates the **prerequisites** CI needs in order to run:

| Stack | What it creates |
| --- | --- |
| `azure/` | `rg-photo-gallery-tfstate` + state storage account (`swedencentral`) (Entra ID access only, keys disabled, versioning on), `rg-photo-gallery` (the app RG), an Entra application for GitHub Actions + federated credentials (`main` and `pull_request`), RBAC roles scoped to the RG, the Microsoft Graph `Application.ReadWrite.OwnedBy` permission (admin consent), an optional budget alert |
| `gcp/` | Enables the required APIs, the state bucket (`<project>-tfstate`, versioning, public access prevented; the GCS backend handles locking itself), a Workload Identity Federation pool + provider for GitHub (this repo only, `main` and PRs), the `github-actions` service account and its roles |

Bootstrap state is **local** (chicken-and-egg: this stack creates the remote backend).
The `*.tfstate` files are gitignored; back them up so they are not lost.

## Manual steps (in order)

1. **Accounts:** Azure (personal account: you must be a Global Administrator of the directory), Google Cloud, GitHub, Google Analytics.
2. **Tools:** `terraform >= 1.10`, `az`, `gcloud`, `node 22+`, `git`, `gh`.
3. **GitHub repository:** `gh auth login`, then `gh repo create <user>/photo-gallery-multicloud --public --source . --push`.
   Under Settings → *Code security*, **Secret scanning** and **Push protection** must be enabled.
4. **Azure bootstrap:**
   ```powershell
   az login
   az account show --query id -o tsv          # subscription_id
   cd infra/bootstrap/azure
   copy terraform.tfvars.example terraform.tfvars   # fill in the values
   gh api users/<user> --jq .id                          # github_owner_id
   gh api repos/<user>/photo-gallery-multicloud --jq .id # github_repo_id
   terraform init
   terraform plan -out=tfplan
   terraform apply tfplan
   ```
   > **OIDC `sub` note:** For this repo, GitHub sends the `sub` claim in the token with numeric IDs:
   > `repo:<owner>@<owner_id>/<repo>@<repo_id>:pull_request`. The federated credentials are therefore defined in
   > this format. If the IDs are wrong or missing, CI fails with `AADSTS700213: No matching federated identity record`.
5. **GCP project (manual):** Creating a project with Terraform requires extra permissions on the organization or
   billing account, so the project is created **in the console**:
   - console.cloud.google.com → *New project* (e.g. `photo-gallery-<random>`), note the project ID.
   - *Billing* → link the billing account to the project (Cloud Run functions, Cloud Build and Eventarc
     require billing; usage stays within the free quota / trial credit). Optional: a 1 USD budget alert under
     *Budgets & alerts*.
   - ✅ **Done (manually, in the console):** A separate project was created for the assignment: `ayberk-photo-gallery-1213`,
     linked to the Free Trial billing account. A separate project was chosen so that the CI service account's project
     permissions cover only the assignment's resources and the project can be deleted in one step when done.
6. **GCP bootstrap:**
   ```powershell
   gcloud auth login
   gcloud auth application-default login
   gcloud config set project <project-id>
   gcloud auth application-default set-quota-project <project-id>
   cd infra/bootstrap/gcp
   copy terraform.tfvars.example terraform.tfvars   # fill in the values
   terraform init
   terraform plan -out=tfplan
   terraform apply tfplan
   ```
7. **GitHub variables:** Save the outputs as repo *variables* (they are not secrets):
   ```powershell
   powershell -File infra/bootstrap/set-github-variables.ps1
   ```
8. **Google Analytics 4:** analytics.google.com → *Admin → Create property* → *Web data stream* (the SWA URL).
   Save the Measurement ID (`G-XXXXXXX`): `gh variable set GA_MEASUREMENT_ID --body G-XXXXXXX`.
   Optionally, define the `file_type` and `file_size_kb` parameters under *Admin → Custom definitions*.
9. **Branch protection:** require PRs and passing CI checks for `main` (GitHub → Settings → Rules).

## CI identity permissions (least-privilege notes)

- **Azure:** `Contributor` + `Role Based Access Control Administrator` + `Key Vault Secrets Officer` on `rg-photo-gallery` only;
  `Storage Blob Data Contributor` on the state account. In Graph it can manage only the applications *it owns*.
- **GCP:** The `github-actions` service account can be used only through GitHub WIF (keyless); the pool condition rejects
  all tokens from outside this repo and outside `main`/PRs. Its roles: Cloud Functions/Run/Eventarc/Storage/Firestore
  administration, service account administration, WIF pool administration and project IAM administration.
  Known trade-off: `projectIamAdmin` is a broad permission (needed to grant roles to the app service accounts).
- Known trade-off: PRs use the same identities (even though read access would be enough for plan); accepted for a single-developer repo.

## Region note (Azure)

On the new subscription, **westeurope is not accepting new customers for some resource types**
(`RequestDisallowedByAzure: The selected region is currently not accepting new customers`). Regions were tested
with `az deployment group validate`, without creating resources: **swedencentral** accepts storage, Functions
Consumption (`Y1`), Key Vault and Log Analytics, and **eastus2** accepts Static Web Apps (Free). The resource groups
stayed in westeurope (an RG's region is only metadata); resources are created in the regions selected by the
`resource_location` / `function_location` variables.

## First deploy note (fresh setup)

In an empty environment, the **first** `deploy.yml` run may stop with one of two transient errors. Neither is a code bug.
Use Actions → the run → **Re-run failed jobs** to re-run only the failed job; Terraform picks up where it left off
and no resource is deleted.

| Step | Error | Cause | Fix |
| --- | --- | --- | --- |
| `Apply infra/azure` | `Provider produced inconsistent final plan … site_config[0].cors: block count changed from 0 to 1` | A known bug in the azurerm provider: the Function App's CORS list depends on the URL of a Static Web App that does not exist yet | Re-run. The SWA is now in state, so its URL is known and the apply succeeds. |
| `Apply infra/gcp` | `Permission denied while using the Eventarc Service Agent` | When Eventarc is used for the first time, the service agent's permissions take a few minutes to propagate | Wait a few minutes and re-run. |

These errors do not occur on later deploys.

## After the first deploy: viewing Key Vault in the portal

Key Vault runs in RBAC mode. Even the subscription **Owner** cannot see the *Secrets* list in the portal (`Forbidden`).
To give the person who runs bootstrap the narrowest role on the app Key Vault, **Key Vault Reader**:
set `grant_me_key_vault_reader = true` in `terraform.tfvars` and re-apply the `infra/bootstrap/azure` stack.
This role shows secret **names** and metadata, **not their values**.
The assignment is kept in bootstrap so the personal object ID does not end up in public CI logs.
