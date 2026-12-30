# Configuration et état du projet HOLIKA

## Ressources déjà créées
- Cloudflare Worker : `holika-api`
- URL Worker : `https://holika-api.dirtyking496.workers.dev`
- Cloudflare D1 : `holika-production`
- D1 database_id : `51182b3c-9628-4b69-b935-8ba46f4c6d47`
- Binding Worker : `DB`
- Le schéma SQL est appliqué et les tables `users`, `subscriptions`, `usage_monthly` et `generation_jobs` existent.

## Android
Ouvrir `android/` dans Android Studio avec JDK 17 et Android SDK 35. Synchroniser Gradle puis lancer Build > Build APK(s). Le workflow GitHub Actions `.github/workflows/android-apk.yml` compile automatiquement un APK debug à chaque push sur `main`; l'APK est publié comme artefact de l'exécution.

## Cloudflare
Le Worker est déployé et lié à D1. Configuration source dans `backend/wrangler.toml`. Endpoints initiaux : `GET /health` et `GET /api/plans`.

## Fonctions encore à brancher
La génération musicale réelle nécessite de choisir un fournisseur IA, ses droits d'utilisation commerciale et un secret API côté Worker. Les paiements nécessitent les comptes/produits Stripe et Google Play, les webhooks signés et la validation serveur. Les tarifs visibles sont des propositions, pas des produits facturés. Ne jamais mettre de clé privée dans l'APK ou Git.

## Sécurité avant production
Ajouter une authentification vérifiée côté Worker, autorisations par utilisateur, limitation de débit, validation stricte des entrées et règles de conservation des fichiers audio. Les endpoints initiaux sont volontairement limités et ne donnent pas accès aux données personnelles.
