# Configuration HOLIKA

## Android
Ouvrir le dossier `android/` dans Android Studio (JDK 17, Android SDK 35), synchroniser Gradle puis lancer Build > Build APK(s). Le projet doit être compilé et testé sur appareil avant diffusion.

## Cloudflare
1. Créer un Worker nommé holika-api.
2. Créer une base D1 nommée holika-production.
3. Remplacer le placeholder `database_id` dans `backend/wrangler.toml`.
4. Exécuter `wrangler d1 execute holika-production --file=database/schema.sql`.
5. Déployer avec `wrangler deploy`.
6. Configurer les secrets via `wrangler secret put NOM_DU_SECRET`, jamais dans Git.

## Paiements
Les prix affichés sont des propositions. Créer les produits/prix Stripe et Google Play Console, configurer les webhooks, vérifier les signatures côté serveur et synchroniser l'état d'abonnement avant d'activer les quotas payants. Ne jamais faire confiance à un plan envoyé par le client.

## Génération musicale
Choisir un fournisseur IA, vérifier ses conditions commerciales et obtenir une clé API. L'appel doit être effectué depuis le Worker avec un secret Cloudflare. La génération n'est pas active dans le squelette initial.

## Sécurité et données
Ajouter une authentification (ex. jetons de session vérifiés côté Worker), contrôles d'accès par utilisateur, limitation de débit, validation des entrées et règles de conservation avant toute mise en production.
