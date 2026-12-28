# Wikiaction — backend

API Node.js de la plateforme Wikiaction (engagement conditionnel : un projet ne
démarre que si son seuil d'engagements est atteint). Hébergé sur Railway, base
PostgreSQL. Le frontend est servi par Cloudflare Pages.

## Mise en route

    npm install
    npm start            # serveur (port défini par l'environnement)
    npm test             # tests du mécanisme d'engagement

Configuration attendue par variables d'environnement (aucune clé n'est versionnée
ici) : connexion PostgreSQL, expéditeur de courriels transactionnels, domaine
autorisé pour les liens de confirmation. Voir `config/` et `middleware/`.

⛔ Ce dépôt n'est pas encore publiable tel quel : il manque une installation
autonome documentée (Docker Compose) et un jeu de données de démonstration. Tant
que ce n'est pas fait, reprendre le projet demande de connaître l'infrastructure.

## Structure

- `models/`, `migrations/` — schéma et évolution de la base
- `controllers/`, `routes/` — API publique
- `middleware/` — authentification, permissions, limiteurs
- `helpers/` — courriels, calculs d'engagement
- `tests/` — tests d'intégration, dont le comportement serveur fermé

## Licence

**GNU AGPL v3** (ou ultérieure) — voir `LICENSE`. Copyright (C) 2026 André
Michelet-Figueroa. Une version modifiée exploitée comme service en ligne doit
publier son code source ; toute personne peut reprendre ce travail sans
autorisation.
