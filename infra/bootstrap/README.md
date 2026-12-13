# Bootstrap (bir kez, elle uygulanır)

Bu klasör, CI'ın çalışabilmesi için gereken **ön koşulları** oluşturur:

| Stack | Oluşturulanlar |
| --- | --- |
| `azure/` | `rg-photo-gallery-tfstate` + state storage account (`swedencentral`) (yalnızca Entra ID erişimi, anahtar kapalı, versioning açık), `rg-photo-gallery` (uygulama RG'si), GitHub Actions için Entra uygulaması + federated credential'lar (`main` ve `pull_request`), RG'ye kapsamlı RBAC rolleri, Microsoft Graph `Application.ReadWrite.OwnedBy` izni (admin consent), isteğe bağlı bütçe alarmı |
| `gcp/` | Gerekli API'lerin açılması, state bucket'ı (`<proje>-tfstate`, versioning, public erişim engelli; GCS backend kilitlemeyi kendisi yapar), GitHub için Workload Identity Federation havuzu + sağlayıcısı (yalnızca bu repo, `main` ve PR'lar), `github-actions` servis hesabı ve rolleri |

Bootstrap state'i **yereldir** (tavuk-yumurta problemi: remote backend'i bu stack oluşturuyor).
`*.tfstate` dosyaları gitignore'dadır; kaybolmamaları için yedekleyin.

## Elle yapılan adımlar (sırasıyla)

1. **Hesaplar:** Azure (kişisel hesap: dizinin Global Administrator'ı olmak gerekir), Google Cloud, GitHub, Google Analytics.
2. **Araçlar:** `terraform >= 1.10`, `az`, `gcloud`, `node 22+`, `git`, `gh`.
3. **GitHub reposu:** `gh auth login`, ardından `gh repo create <kullanıcı>/photo-gallery-multicloud --public --source . --push`.
   Settings → *Code security* altında **Secret scanning** ve **Push protection** açık olmalı.
4. **Azure bootstrap:**
   ```powershell
   az login
   az account show --query id -o tsv          # subscription_id
   cd infra/bootstrap/azure
   copy terraform.tfvars.example terraform.tfvars   # değerleri doldurun
   gh api users/<kullanıcı> --jq .id                          # github_owner_id
   gh api repos/<kullanıcı>/photo-gallery-multicloud --jq .id # github_repo_id
   terraform init
   terraform plan -out=tfplan
   terraform apply tfplan
   ```
   > **OIDC `sub` notu:** GitHub bu repo için token'daki `sub` değerini sayısal ID'lerle gönderiyor:
   > `repo:<owner>@<owner_id>/<repo>@<repo_id>:pull_request`. Bu yüzden federated credential'lar bu biçimde
   > tanımlanır. ID'ler yanlış ya da eksikse CI'da `AADSTS700213: No matching federated identity record` hatası alınır.
5. **GCP projesi (elle):** Terraform'un proje oluşturması kuruluş (organization) ya da faturalandırma hesabı
   üzerinde ek yetki gerektirdiği için proje **konsoldan** açılır:
   - console.cloud.google.com → *New project* (ör. `photo-gallery-<rastgele>`), proje ID'sini not edin.
   - *Billing* → projeye faturalandırma hesabını bağlayın (Cloud Run functions, Cloud Build ve Eventarc
     faturalandırma ister; kullanım ücretsiz kota / deneme kredisi içinde kalır). İsteğe bağlı: *Budgets & alerts*
     ile 1 USD bütçe alarmı.
   - ✅ **Yapıldı (elle, konsoldan):** Ödev için ayrı bir proje oluşturuldu: `ayberk-photo-gallery-1213`,
     Free Trial faturalandırma hesabına bağlandı. Ayrı proje seçildi; böylece CI servis hesabının proje
     yetkileri yalnızca ödev kaynaklarını kapsar ve iş bitince proje tek adımda silinebilir.
6. **GCP bootstrap:**
   ```powershell
   gcloud auth login
   gcloud auth application-default login
   gcloud config set project <project-id>
   gcloud auth application-default set-quota-project <project-id>
   cd infra/bootstrap/gcp
   copy terraform.tfvars.example terraform.tfvars   # değerleri doldurun
   terraform init
   terraform plan -out=tfplan
   terraform apply tfplan
   ```
7. **GitHub değişkenleri:** Çıktıları repo *variable* olarak kaydedin (sır değildir):
   ```powershell
   powershell -File infra/bootstrap/set-github-variables.ps1
   ```
8. **Google Analytics 4:** analytics.google.com → *Admin → Create property* → *Web data stream* (SWA adresi).
   Measurement ID'yi (`G-XXXXXXX`) kaydedin: `gh variable set GA_MEASUREMENT_ID --body G-XXXXXXX`.
   İsterseniz *Admin → Custom definitions* altında `file_type` ve `file_size_kb` parametrelerini tanımlayın.
9. **Branch koruması:** `main` için PR zorunluluğu ve CI kontrollerinin geçmesi şartı (GitHub → Settings → Rules).

## CI kimliklerinin yetkileri (en az yetki notları)

- **Azure:** `Contributor` + `Role Based Access Control Administrator` + `Key Vault Secrets Officer` yalnızca `rg-photo-gallery` üzerinde;
  state hesabında `Storage Blob Data Contributor`. Graph'ta yalnızca *kendi sahip olduğu* uygulamaları yönetebilir.
- **GCP:** `github-actions` servis hesabı yalnızca GitHub WIF ile (anahtarsız) kullanılabilir; havuz koşulu bu repo
  dışındaki ve `main`/PR dışındaki tüm token'ları reddeder. Rolleri: Cloud Functions/Run/Eventarc/Storage/Firestore
  yönetimi, servis hesabı yönetimi, WIF havuz yönetimi ve proje IAM yönetimi.
  Bilinen ödünleşim: `projectIamAdmin` geniş bir yetkidir (uygulama servis hesaplarına rol vermek için gerekli).
- Bilinen ödünleşim: PR'lar da aynı kimlikleri kullanır (plan için okuma yeterli olsa da); tek geliştiricili bir repo için kabul edildi.

## Bölge notu (Azure)

Yeni abonelikte **westeurope bazı kaynak türleri için yeni müşteri kabul etmiyor**
(`RequestDisallowedByAzure: The selected region is currently not accepting new customers`). Bölgeler, kaynak
oluşturmadan `az deployment group validate` ile denendi: storage, Functions Consumption (`Y1`), Key Vault ve
Log Analytics için **swedencentral**, Static Web Apps (Free) için **eastus2** kabul ediyor. Resource group'lar
westeurope'ta kaldı (RG bölgesi yalnızca meta veridir); kaynaklar `resource_location` / `function_location`
değişkenleriyle seçilen bölgelerde oluşur.

## İlk deploy notu (sıfırdan kurulum)

Boş bir ortamda **ilk** `deploy.yml` çalışması iki geçici hatadan biriyle durabilir. İkisi de kod hatası değildir.
Actions → ilgili çalışma → **Re-run failed jobs** ile yalnızca başarısız iş yeniden çalıştırılır; Terraform
kaldığı yerden devam eder, hiçbir kaynak silinmez.

| Adım | Hata | Neden | Çözüm |
| --- | --- | --- | --- |
| `Apply infra/azure` | `Provider produced inconsistent final plan … site_config[0].cors: block count changed from 0 to 1` | azurerm sağlayıcısındaki bilinen bir hata: Function App'in CORS listesi henüz oluşmamış Static Web App'in adresine bağlı | Yeniden çalıştırın. SWA artık state'te olduğu için adres bilinir ve apply geçer. |
| `Apply infra/gcp` | `Permission denied while using the Eventarc Service Agent` | Eventarc ilk kez kullanıldığında servis ajanının izinlerinin yayılması birkaç dakika sürer | Birkaç dakika bekleyip yeniden çalıştırın. |

Sonraki deploy'larda bu hatalar görülmez.

## İlk deploy'dan sonra: Key Vault'u portalda görmek

Key Vault RBAC modunda çalışır. Abonelik **Owner**'ı bile portalda *Secrets* listesini göremez (`Forbidden`).
Bootstrap'ı çalıştıran kişiye uygulama Key Vault'u üzerinde en dar rolü, **Key Vault Reader**'ı vermek için:
`terraform.tfvars` dosyasına `grant_me_key_vault_reader = true` yazın ve `infra/bootstrap/azure` stack'ini yeniden uygulayın.
Bu rol secret **adlarını** ve meta verilerini gösterir, **değerlerini göstermez**.
Atama bootstrap'ta tutulur; böylece kişisel nesne ID'si public CI loglarına düşmez.
