# Bootstrap (bir kez, elle uygulanır)

Bu klasör, CI'ın çalışabilmesi için gereken **ön koşulları** oluşturur:

| Stack | Oluşturulanlar |
| --- | --- |
| `azure/` | `rg-photo-gallery-tfstate` + state storage account (yalnızca Entra ID erişimi, anahtar kapalı, versioning açık), `rg-photo-gallery` (uygulama RG'si), GitHub Actions için Entra uygulaması + federated credential'lar (`main` ve `pull_request`), RG'ye kapsamlı RBAC rolleri, Microsoft Graph `Application.ReadWrite.OwnedBy` izni (admin consent), isteğe bağlı bütçe alarmı |
| `aws/` | State bucket'ı (`use_lockfile` ile S3 yerel kilitleme, versioning, TLS zorunlu), GitHub OIDC sağlayıcısı, yalnızca bu repo için `main` ve PR'lara güvenen IAM rolü (izinler `photo-gallery-*` kaynaklarıyla sınırlı), isteğe bağlı bütçe alarmı |

Bootstrap state'i **yereldir** (tavuk-yumurta problemi: remote backend'i bu stack oluşturuyor).
`*.tfstate` dosyaları gitignore'dadır; kaybolmamaları için yedekleyin.

## Elle yapılan adımlar (sırasıyla)

1. **Hesaplar:** Azure (kişisel hesap: dizinin Global Administrator'ı olmak gerekir), AWS, GitHub, Google Analytics.
2. **Araçlar:** `terraform >= 1.10`, `az`, `aws` (v2), `node 22+`, `git`, `gh`.
3. **GitHub reposu:** `gh auth login`, ardından `gh repo create <kullanıcı>/photo-gallery-multicloud --public --source . --push`.
4. **Azure bootstrap:**
   ```powershell
   az login
   az account show --query id -o tsv          # subscription_id
   cd infra/bootstrap/azure
   copy terraform.tfvars.example terraform.tfvars   # değerleri doldurun
   terraform init
   terraform apply
   ```
5. **AWS bootstrap:** Konsol hesabınızla CLI'a giriş yapın, kimlik bilgilerini Terraform için ortama aktarın:
   ```powershell
   aws login                                   # (ya da: aws configure sso / aws configure)
   aws configure export-credentials --format powershell | Invoke-Expression
   aws sts get-caller-identity
   cd infra/bootstrap/aws
   copy terraform.tfvars.example terraform.tfvars   # değerleri doldurun
   terraform init
   terraform apply
   ```
6. **GitHub değişkenleri:** Çıktıları repo *variable* olarak kaydedin (sır değildir):
   ```powershell
   pwsh infra/bootstrap/set-github-variables.ps1   # veya: powershell -File ...
   ```
7. **Google Analytics 4:** analytics.google.com → *Admin → Create property* → *Web data stream* (SWA adresi).
   Measurement ID'yi (`G-XXXXXXX`) kaydedin: `gh variable set GA_MEASUREMENT_ID --body G-XXXXXXX`.
   *Admin → Custom definitions* altında `file_type` ve `file_size_kb` olay parametrelerini isterseniz özel boyut/metrik olarak tanımlayın.
8. **Branch koruması:** `main` için PR zorunluluğu ve CI kontrollerinin geçmesi şartı (GitHub → Settings → Rules).

## CI kimliklerinin yetkileri (en az yetki notları)

- **Azure:** `Contributor` + `Role Based Access Control Administrator` + `Key Vault Secrets Officer` yalnızca `rg-photo-gallery` üzerinde;
  state hesabında `Storage Blob Data Contributor`. Graph'ta yalnızca *kendi sahip olduğu* uygulamaları yönetebilir.
- **AWS:** S3/DynamoDB/Lambda/Logs/IAM yetkileri yalnızca `photo-gallery-*` adlı kaynaklarla sınırlı; CI rolü
  (`github-actions-photo-gallery`) bu kalıba uymadığı için kendi yetkisini değiştiremez.
- Güven ilişkisi yalnızca bu repodaki `main` dalı ve pull request'ler için geçerlidir.
  Bilinen ödünleşim: PR'lar da aynı kimliği kullanır (plan için okuma yeterli olsa da); tek geliştiricili bir repo için kabul edildi.
