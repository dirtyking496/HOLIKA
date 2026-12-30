# HOLIKA — application musicale indépendante

Socle initial Android + Cloudflare Worker + Cloudflare D1.

- Android : `android/`
- API Worker : `backend/`
- Schéma D1 : `database/schema.sql`
- Installation : `docs/SETUP.md`

L'interface de studio, l'import audio local, le squelette Android et l'API de santé/plans sont ajoutés. La génération musicale et les paiements ne sont pas encore activés : ils exigent un fournisseur IA, des produits Stripe/Google Play et des webhooks vérifiés. Aucun secret ne doit être commité.
