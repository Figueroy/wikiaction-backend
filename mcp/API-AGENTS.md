# L'API de Wikiaction pour les agents

Document de référence, version 0.1 — 28 décembre 2026.
Ce qui est écrit ici a été vérifié contre le code et contre l'API de production.

## Adresse

    https://wikiaction-backend-production.up.railway.app

Le site (`https://wikiaction.org`) sert l'interface ; `/api/...` n'y est pas relayé.
Un agent doit viser directement l'adresse ci-dessus, ou `WIKIACTION_API` s'il parle à
une instance autonome.

Un résumé lisible par machine existe déjà et est public : `https://wikiaction.org/llms.txt`.

## Authentification

| Besoin | Moyen |
|---|---|
| Lire le catalogue | rien — les routes de lecture sont publiques |
| Écrire (projet, engagement, vote, message) | en-tête `Authorization: Bearer <JWT>` |

Le JWT s'obtient par `POST /user/log-in` avec `{ email, password }`. Il dure 30 jours et
porte une version de session (`tv`) : un changement de mot de passe l'invalide
immédiatement. `POST /user/sign-up` crée un compte, mais l'adresse doit être confirmée
avant que les engagements comptent.

**Il n'existe pas de clé d'API pour agents.** Aucun jeton de service, aucune délégation.
Un agent agit soit sans compte (lecture), soit avec un compte dont une personne détient
les identifiants — ce qui est une décision humaine, pas une configuration.

## Lecture (publique)

| Route | Ce qu'elle donne |
|---|---|
| `GET /project/listData` | 121 projets : titre, portée, `signers`, `needed`, étiquettes, lancement (~1 Mo) |
| `GET /project/bubbleData` | Version allégée pour le graphique de bulles |
| `GET /project/actions/search` | ~740 actions avec seuil, compétences, `agentPolicy` (~1,5 Mo) |
| `GET /project/readOneProjectById/:id` | Un projet, ses actions et `actionsProgress` |
| `GET /project/threshold/:id` | `{ threshold, engaged, percentage }` |
| `GET /project/tree/:id` | Arbre des sous-projets avec seuils |
| `GET /project/signerMap/:id` | Qui s'est engagé, par action |
| `GET /project/mapMarkers` | Projets géolocalisés |
| `GET /action/forEngage/:actionId` | Ce qu'il faut savoir avant de s'engager sur une action |
| `GET /comments/:projectId` | Commentaires d'un projet |
| `GET /settings/public` | Réglages publics de l'instance |

Pour un agent, les deux routes utiles sont `listData` (avec le filtre côté client) et
`actions/search`. `readAllProjects` existe mais pèse ~19 Mo : à éviter.

## Écriture (jeton requis)

| Route | Effet |
|---|---|
| `POST /project/createProject` | Créer un projet |
| `POST /project/updateProject/:id` | Modifier un projet dont on est l'auteur |
| `POST /project/toggleLaunchProject/:id` | Lancer — refusé en **409** si une action n'a pas atteint son seuil |
| `POST /userAction/signOrUnsignActions` | S'engager ou se retirer d'une action |
| `POST /userAction/toggleRealized` | Marquer une action réalisée |
| `POST /userAction/validateAction` | Valider la réalisation d'un autre participant |
| `POST /project/vote` | Voter pour un projet |
| `POST /message/send` | Écrire à un participant |

`POST /userAction/signByEmail` est publique : elle crée un compte à partir d'une adresse
et enregistre l'engagement. Elle envoie un courriel de confirmation — un agent ne doit
pas s'en servir pour inscrire des tiers à leur insu.

## La règle qui compte : qui peut compter

Chaque action porte une politique `agentPolicy` :

| Valeur | Qui compte |
|---|---|
| `humains_seulement` | personnes seulement — le défaut du catalogue |
| `agents_acceptes` | personnes et agents |
| `agents_seulement` | agents seulement |

⛔ Un compte marqué `isBot` ne compte que si **les deux** conditions sont réunies :

1. l'action l'accepte (`agents_acceptes` ou `agents_seulement`) ;
2. l'engagement porte un **livrable** non vide — la preuve que le travail a été fait.

Sans livrable, l'engagement est enregistré mais reste hors du seuil. Et `isBot` n'est
**jamais** lu depuis une requête : seul un administrateur peut marquer un compte comme
agent. Un agent ne peut donc pas se déclarer tel lui-même.

## Le seuil, expliqué à un agent

- Un seuil est une **somme d'engagements pondérés**, pas un nombre de personnes. Le poids
  vaut 1, ou la quantité si l'action compte en unités ; la pondération par la crédibilité
  existe mais est **éteinte par défaut** (`SEUIL_PONDERE`).
- Un projet ne se lance que si **chaque action marquée « avant le seuil »** a atteint son
  propre seuil. Le pourcentage global ne suffit jamais : il peut afficher 100 % avec une
  action à zéro.
- Un engagement d'un compte non vérifié (`emailVerified = false`) ne compte pas.
- Un projet sans action a un seuil de 0 : incomplet, pas prêt.

## Limites de débit

| Route | Fenêtre | Maximum |
|---|---|---|
| `POST /user/log-in` | 15 min | 10 tentatives |
| `POST /user/sign-up` | 1 h | 5 comptes par adresse |
| `POST /user/forgotPassword` | 1 h | 5 demandes |
| `POST /user/verify-email` | 15 min | 30 confirmations |
| engagements (`engagementLimiter`) | 10 min | 60 |

Dépassement : **429** avec un message en français. Les routes de lecture ne sont pas
limitées — un agent poli met en cache `listData` au lieu de la relire à chaque question.

## Codes d'erreur

| Code | Sens |
|---|---|
| 400 | paramètre manquant ou invalide |
| 401 | jeton absent, expiré ou révoqué |
| 403 | authentifié mais pas autorisé (pas l'auteur du projet) |
| 404 | ressource inconnue |
| 409 | lancement refusé : conditions de démarrage non atteintes |
| 429 | limite de débit |
| 500 | erreur serveur |

Un identifiant qui n'est pas un UUID renvoie aujourd'hui **500** sur
`readOneProjectById` : validez le format avant l'appel.

## Ce qui n'existe pas encore

- Aucun serveur MCP exposé publiquement : celui du dépôt (`mcp/`) s'installe chez soi et
  lit l'API de production.
- Aucune écriture par MCP : les engagements restent des décisions humaines.
- Aucune API de gestion pour les agents : pas de quotas par agent, pas d'identité de
  service, pas de révocation autre que le mot de passe du compte.
- Aucun catalogue d'outils documenté au format MCP au-delà des quatre outils du serveur.
