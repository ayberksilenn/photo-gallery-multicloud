# Photo Gallery — Multi-Cloud (Azure + Google Cloud)

A photo gallery with Microsoft Entra ID sign-in. Users upload photos, list their uploads,
see thumbnail previews and open the originals.
The front end, API, identity and configuration run on **Azure**; storage, database and image processing run on **Google Cloud**.
All infrastructure is managed with Terraform (remote state) and all deployments run in GitHub Actions. Access to the
clouds uses OIDC / workload identity federation: **there are no secrets and no cloud keys in the repo or in CI.**

| | |
| --- | --- |
| **Live site** | https://victorious-grass-07041e50f.5.azurestaticapps.net |
| **Demo video** | https://www.youtube.com/watch?v=EosqhggTYs8 |
| **Contributor** | Ayberk Şilen (solo project) |

## Contents

- [Architecture](#architecture)
- [Which component runs on which cloud, and why](#which-component-runs-on-which-cloud-and-why)
- [The journey of an upload](#the-journey-of-an-upload)
- [Repository layout](#repository-layout)
- [How to deploy](#how-to-deploy)
- [Manual steps](#manual-steps)
- [Security](#security)
- [Cost](#cost)
- [Contributions](#contributions)
- [Demo video](#demo-video)

## Architecture

```mermaid
flowchart LR
    user(["User<br/>(browser)"])

    subgraph azure["Microsoft Azure"]
        entra["Microsoft Entra ID<br/>app registration"]
        swa["Static Web Apps (Free)<br/>SPA: Vite + MSAL"]
        func["Azure Functions<br/>Node.js 22, Consumption<br/>managed identity"]
        kv["Key Vault<br/>GCP configuration"]
        appi["Application Insights<br/>+ Log Analytics"]
    end

    subgraph gcp["Google Cloud"]
        sts["Security Token Service<br/>Workload Identity Federation"]
        gcs[("Cloud Storage (private)<br/>originals/ · thumbnails/")]
        fs[("Firestore (native)<br/>users/{id}/photos")]
        eventarc["Eventarc<br/>object finalized"]
        thumb["Cloud Run function<br/>Node.js 22 + sharp"]
    end

    ga["Google Analytics 4<br/>upload_photo event"]

    subgraph github["GitHub"]
        repo["Repo (public)"]
        actions["GitHub Actions<br/>PR: test + plan<br/>main: apply + deploy"]
    end

    user -- "(1) sign-in (auth code + PKCE)" --> entra
    user -- "static files" --> swa
    user -- "(2) REST + Bearer token" --> func
    func -. "Key Vault reference" .-> kv
    func -- "(3) MI token → federated token" --> sts
    func -- "signed POST / GET URLs" --> gcs
    func -- "records" --> fs
    user -- "(4) direct upload (≤10 MB)" --> gcs
    gcs --> eventarc --> thumb
    thumb -- "(5) write thumbnail" --> gcs
    thumb -- "status: READY" --> fs
    user -- "(6) event" --> ga
    func -.-> appi

    repo --> actions
    actions -- "OIDC (federated credential)" --> azure
    actions -- "OIDC (WIF)" --> gcp
```

In short:
1. The browser gets a token from Entra ID.
2. The Azure Function validates the token and reaches GCP **without keys**: it exchanges its own managed identity
   token for a federated token at GCP STS.
3. The photo itself never passes through the API. The browser uploads it directly to Cloud Storage with a signed POST policy.
4. The upload emits an event. The Cloud Run function writes the thumbnail and sets the Firestore record to `READY`.

## Which component runs on which cloud, and why

### Why Google Cloud? (moving off AWS)

The project was first designed as **Azure + AWS**: S3, Lambda, DynamoDB and S3 presigned URLs.
The newly opened AWS account was **restricted until account verification completed**: an organization policy (SCP)
explicitly denied the required service calls (`explicit deny`). Since verification was not guaranteed to finish
before the deadline, the second cloud became **Google Cloud**. The architecture stayed the same; each service was
replaced with its direct equivalent:

| AWS (original design) | Google Cloud (implemented) | Note |
| --- | --- | --- |
| S3 (private bucket) | Cloud Storage (private bucket, public access prevention) | |
| S3 presigned POST | GCS V4 signed POST policy | 10 MB and file-type limits kept as is |
| Lambda (S3 event) | Cloud Run function (Eventarc `object.finalized`) | Thumbnails with `sharp` |
| DynamoDB | Firestore (native mode) | Abandoned uploads are deleted via TTL |
| AWS access key in Key Vault | **No key:** Workload Identity Federation | A more secure outcome |

### Components

| Component | Cloud | What it does | Why here |
| --- | --- | --- | --- |
| **Entra ID app registration** | Azure | User sign-in; API scope `Photos.ReadWrite` | The assignment's identity requirement; PKCE flow in the SPA with MSAL |
| **Static Web Apps** (Free) | Azure | Serves the SPA; CSP and security headers | Free tier, global CDN, one-step deploy from Actions |
| **Azure Functions** (Y1 Consumption, Windows) | Azure | REST API; JWT validation; signed URL generation; Firestore records | Scales to zero; keyless access to GCP thanks to its **managed identity** |
| **Key Vault** (RBAC) | Azure | GCP project, bucket, service account and WIF audience values | Configuration kept out of code; passed to the Function App as *Key Vault references* |
| **Application Insights + Log Analytics** | Azure | API logs and errors | Stays within the free quota with a 0.1 GB daily cap |
| **Cloud Storage** | Google Cloud | Originals (`originals/`) and thumbnails (`thumbnails/`) | Private; the signed POST policy enforces size and type **server-side**; `us-central1` free quota |
| **Firestore** (native) | Google Cloud | `users/{oid}/photos/{id}` records, `PENDING → READY/FAILED` | Serverless, free daily quota, TTL support |
| **Cloud Run function** (2nd gen) | Google Cloud | Produces a WebP thumbnail of at most 400 px on each upload event | Native trigger on storage events; min 0 instances |
| **Workload Identity Federation** | Google Cloud | Accepts Azure managed identity and GitHub OIDC tokens | No service account key needed |
| **Google Analytics 4** | Google | `upload_photo` custom event (`file_type`, `file_size_kb`) | Via gtag.js, no GTM |
| **GitHub Actions** | GitHub | PR checks + `terraform plan`; apply + deploy on main | Secretless access to both clouds via OIDC |

**Regions:**
- Azure: Static Web App in **eastus2**; Function App, Key Vault and storage in **swedencentral**. On the new
  subscription, westeurope was not accepting new customers. Details: [bootstrap README](infra/bootstrap/README.md#region-note-azure).
- Google Cloud: **us-central1** (for the Cloud Storage free quota); Firestore in **nam5**.

## The journey of an upload

```mermaid
sequenceDiagram
    autonumber
    actor U as Browser
    participant E as Entra ID
    participant F as Azure Function
    participant S as GCP STS
    participant G as Cloud Storage
    participant D as Firestore
    participant T as Thumbnail function

    U->>E: Sign in (MSAL, PKCE)
    E-->>U: Access token (scp=Photos.ReadWrite)
    U->>F: POST /api/photos/uploads (name, type, size)
    F->>F: Validate token, check type and size
    F->>S: Managed identity token → federated GCP token
    F->>D: Record: PENDING (24-hour TTL)
    F-->>U: Signed POST policy (≤10 MB, exact Content-Type)
    U->>G: Upload the file directly
    G->>T: object.finalized event (Eventarc)
    T->>G: Write WebP under thumbnails/
    T->>D: READY + dimensions
    U->>F: GET /api/photos
    F-->>U: List + signed thumbnail URLs valid for 15 min
```

## Repository layout

| Folder | Contents |
| --- | --- |
| `frontend/` | Vite + vanilla JS SPA (MSAL, direct GCS upload, GA4 `upload_photo` event) |
| `api/` | Azure Functions (Node.js v4 programming model) + unit tests |
| `functions/thumbnail/` | Cloud Run function triggered by Cloud Storage events that produces thumbnails + unit tests |
| `infra/bootstrap/` | Remote state + GitHub OIDC/WIF (applied once, manually) — [README](infra/bootstrap/README.md) |
| `infra/azure/` | Static Web App, Function App, Key Vault, Entra app registrations — [README](infra/azure/README.md) |
| `infra/gcp/` | Cloud Storage, Firestore, Cloud Run function, Azure→GCP federation — [README](infra/gcp/README.md) |
| `.github/workflows/` | `pr.yml`: secret scan, lint, test, build, `terraform plan` · `deploy.yml`: apply + deploy on merge to main |

Terraform state:
- `infra/bootstrap`: **local**, because it creates the remote backend itself.
- `infra/azure`: in Azure Storage (Entra ID access, access keys disabled).
- `infra/gcp`: in Cloud Storage.

## How to deploy

### 1. Once: prerequisites and bootstrap

Step-by-step instructions are in [infra/bootstrap/README.md](infra/bootstrap/README.md). In summary:

1. Azure, Google Cloud, GitHub and GA4 accounts; the `terraform`, `az`, `gcloud`, `gh` and `node 22` tools.
2. Create the GCP project in the console and link it to billing.
3. Apply the `infra/bootstrap/azure` and `infra/bootstrap/gcp` stacks locally with `terraform apply`.
   They create the state stores, the GitHub OIDC identities and the CI permissions.
4. Save the outputs as GitHub *variables* (they are not secrets):
   - `powershell -File infra/bootstrap/set-github-variables.ps1`
   - `gh variable set GA_MEASUREMENT_ID --body G-…`

### 2. Every change: plan on PR, deploy on merge

```mermaid
flowchart LR
    A["Branch + commit"] --> B["Pull request"]
    B --> C["pr.yml<br/>gitleaks · lint · test · build<br/>terraform fmt / validate / plan"]
    C --> D{"Review"}
    D -- "merge (squash)" --> E["deploy.yml"]
    E --> F["infra/azure apply"] --> G["infra/gcp apply<br/>(including the thumbnail function)"]
    G --> H["API deploy<br/>+ restart + health smoke test"]
    G --> I["Front-end build<br/>+ Static Web Apps deploy"]
```

- **When a PR is opened** (`pr.yml`):
  - gitleaks secret scan over the whole git history.
  - ESLint, API and function tests (`node:test`), front-end build.
  - `terraform fmt -check`, `validate` for all four stacks, `plan` for `infra/azure` and `infra/gcp`.
- **When merged to main** (`deploy.yml`), in order:
  1. `infra/azure` apply.
  2. Azure outputs are read, then `infra/gcp` apply. The GCP configuration is written to Key Vault; the thumbnail
     function is built with Cloud Build.
  3. Two jobs in parallel:
     - **API:** zip deploy to the Function App, restart, `/api/health` check.
     - **Front end:** build with the Terraform outputs (client id, API URL, GA ID), then upload to Static Web Apps.
- Manual trigger: Actions → *Deploy* → *Run workflow* (`workflow_dispatch`).

### Running and testing locally

```bash
npm ci && npm run lint                          # root: ESLint
cd api && npm ci && npm test                    # API unit tests
cd functions/thumbnail && npm ci && npm test    # thumbnail unit tests
cd frontend && npm ci && npm run dev            # http://localhost:5173 (settings: frontend/.env.example)
```

## Manual steps

Steps that cannot be automated with Terraform or CI, or that were deliberately left manual:

| # | Step | Why manual |
| --- | --- | --- |
| 1 | Opening the Azure, Google Cloud, GitHub and Google Analytics accounts | Account sign-up cannot be automated |
| 2 | Installing the tools (`terraform`, `az`, `gcloud`, `gh`, `gitleaks`, `node`) | Developer machine |
| 3 | `az login`, `gcloud auth login`, `gcloud auth application-default login`, `gh auth login` | Interactive sign-in |
| 4 | **GCP project `ayberk-photo-gallery-1213`** created in the console and linked to the Free Trial billing account | Creating a project with Terraform requires extra permissions at the organization or billing level |
| 5 | Creating the GitHub repository (public) | The bootstrap OIDC identities are bound to the repo name |
| 6 | Enabling **secret scanning** and **push protection** on GitHub | Repository security setting |
| 7 | Local `terraform apply` for `infra/bootstrap/azure` and `infra/bootstrap/gcp` (state is local and gitignored) | Chicken-and-egg: these create the remote state and the CI identities |
| 8 | Writing the GitHub owner and repo **numeric IDs** into the bootstrap tfvars (`gh api …`) | GitHub sends the OIDC `sub` claim for this repo in the ID-based format |
| 9 | GitHub *variables* (`set-github-variables.ps1`) | Passes bootstrap outputs to CI; contains no secrets |
| 10 | GA4 property + web data stream; Measurement ID `G-GBME727DHW` as a repo variable | GA4 administration is not in Terraform |
| 11 | "Keep my email addresses private" on GitHub | Commit email privacy in a public repo |
| 12 | After the first deploy, re-applying bootstrap with `grant_me_key_vault_reader = true`: **Key Vault Reader** on the Key Vault for the operator (secret names only) | The vault is created by `infra/azure`; the assignment is made locally so the personal object ID does not end up in public CI logs |
| 13 | _To do:_ branch protection for `main` (PRs and CI checks required) | Repository setting |

Detailed commands: [infra/bootstrap/README.md](infra/bootstrap/README.md).

## Security

- **Secretless CI:** Azure is accessed with an OIDC federated credential, GCP with Workload Identity Federation. GitHub
  holds only *variables*. The SWA deployment token is fetched with `az` at run time and masked in the logs.
- **Keyless application:**
  - Azure Function → GCP access uses managed identity + WIF; there is no service account key.
  - The GCP pool accepts only this Function App's managed identity.
  - URLs are signed with IAM `signBlob`.
- **API:**
  - The Entra token is validated on every request (signature, issuer, audience, `scp`).
  - Data is separated per user (`oid`).
  - CORS allows only the SWA origin and the local development origin.
- **Upload limits:**
  - The signed POST policy enforces the type (JPEG, PNG, WebP, GIF) and the 10 MB limit on the GCS side.
  - The thumbnail function checks the size again.
- **Privacy:** Buckets are private (public access prevention). Images are opened via signed URLs valid for 15 minutes.
- **Front end:** Strict CSP and security headers on Static Web Apps.
- **Repository:**
  - The gitignore covers state, tfvars, env and key file patterns.
  - Every PR runs a gitleaks scan over the full history.
  - GitHub secret scanning and push protection are enabled.
- **Least privilege:** CI identity permissions and known trade-offs are in the
  [bootstrap README](infra/bootstrap/README.md#ci-identity-permissions-least-privilege-notes).

## Cost

### Estimate

Every service is on a free tier or scales to zero. Assumption: assignment and demo usage (a few hundred requests
per month, less than 1 GB of photos). Prices are list prices, excluding VAT.

| Service | Free quota / price | Expected monthly cost |
| --- | --- | --- |
| Static Web Apps | Free plan | $0 |
| Azure Functions (Consumption) | 1M executions + 400,000 GB-s free per month | $0 |
| Function storage account (Standard LRS) | Storage + per-transaction charges | < $0.10 |
| Terraform state storage account | A few KB | < $0.01 |
| Key Vault (Standard) | $0.03 per 10,000 operations | < $0.01 |
| Log Analytics + Application Insights | 5 GB free per month; 0.1 GB daily cap | $0 |
| Entra ID | Free | $0 |
| Cloud Storage (`us-central1`) | 5 GB-months + operations quota, Always Free | $0 |
| Firestore | 1 GiB, 50,000 reads / 20,000 writes per day free | $0 |
| Cloud Run functions | 2M invocations free per month; min 0 instances | $0 |
| Eventarc / Pub/Sub | Pub/Sub 10 GB free per month | $0 |
| Cloud Build | 2,500 build-minutes free per month | $0 |
| Artifact Registry (function image) | 0.5 GB free, then $0.10/GB-month | < $0.10 |
| IAM / STS / Workload Identity Federation | Free | $0 |
| Google Analytics 4 | Free | $0 |
| GitHub Actions | Free for public repos | $0 |
| **Total** | | **≈ $0 (worst case < $1/month)** |

Notes:
- Google Cloud usage is deducted from the Free Trial credit. No Azure resource has a fixed charge.
- The Function App, Cloud Run function and Static Web App cost nothing while idle.
- Cleanup when done:
  - `terraform destroy` order: `infra/gcp` → `infra/azure` → bootstrap.
  - Or delete the GCP project and the Azure resource groups.

### Actual cost

**Actual spend on both clouds is 0.**

> **Note:**
> - The screenshots were taken on **13 December 2026, 19:40**.
> - Cloud providers' cost data arrives with an **8–24 hour delay**, so same-day usage may not yet be reflected
>   in the screenshots.
> - The expected amount is still ≈ $0, per the estimate above.

**Azure — Cost Management** (subscription, December 2026, accumulated): *No cost reported during this period.*

![Azure Cost Management: no cost reported for December 2026](docs/cost-azure.png)

**Google Cloud — Billing** (1–13 December 2026): TRY 0.00; the full Free Trial credit remains.

![Google Cloud Billing: spend for 1–13 December 2026 is TRY 0.00](docs/cost-gcp.png)

## Contributions

| Person | Contribution |
| --- | --- |
| **Ayberk Şilen** | Solo project: architecture, front end, API, thumbnail function, Terraform (bootstrap, Azure, GCP), GitHub Actions, security, documentation and demo |

## Demo video

**Watch on YouTube:** https://www.youtube.com/watch?v=EosqhggTYs8

The video shows:
- Sign-in, upload, thumbnail and preview.
- The `upload_photo` event in GA4 DebugView.
- `terraform plan` on a PR, then the automatic deploy after merge.
