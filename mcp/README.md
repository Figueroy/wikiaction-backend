# Serveur MCP de Wikiaction

Expose le catalogue public de Wikiaction (121 projets, ~740 actions) à un agent qui
parle [MCP](https://modelcontextprotocol.io). Lecture seule, aucune dépendance.

## Pourquoi la lecture seule

Le protocole du projet pose une règle non négociable : **un agent ne doit jamais créer
l'illusion d'une mobilisation humaine**. Un seuil atteint par des agents qui n'ont rien
fait est une trahison du mécanisme. Ce serveur n'expose donc aucune écriture — ni
engagement, ni vote, ni création de projet. Les écritures viendront, si elles viennent,
avec un jeton humain, un livrable vérifiable et une validation explicite.

## Installation

Aucun paquet à installer. Node.js 18 ou plus récent suffit.

    git clone https://github.com/Figueroy/wikiaction-backend.git
    cd wikiaction-backend/mcp
    node wikiaction-mcp.js        # le client MCP lance ce processus lui-même

## Configuration

**Claude Desktop** (`claude_desktop_config.json`) :

    {
      "mcpServers": {
        "wikiaction": {
          "command": "node",
          "args": ["/chemin/absolu/wikiaction-backend/mcp/wikiaction-mcp.js"]
        }
      }
    }

**Cline / Roo / autres clients** : même principe, commande `node`, argument le chemin
du script. Variables d'environnement acceptées :

| Variable | Défaut | Rôle |
|---|---|---|
| `WIKIACTION_API` | API publique de production | Base de l'API, pour viser une instance autonome |
| `WIKIACTION_TIMEOUT_MS` | `20000` | Délai d'un appel HTTP |

## Les quatre outils

| Outil | Ce qu'il renvoie |
|---|---|
| `wikiaction_lister_projets` | Projets avec seuil, engagements déjà pris, avancement, portée, lieu |
| `wikiaction_chercher_actions` | Actions du catalogue : ce qui est attendu, compétence, besoin, politique d'agents |
| `wikiaction_lire_projet` | Un projet complet, ses actions et l'avancement action par action |
| `wikiaction_avancement_projet` | Seuil, engagements retenus, pourcentage |

Chaque outil accepte `limite` (1 à 100, défaut 20) et renvoie d'abord
`total_avant_limite`, pour que l'agent sache qu'il ne voit qu'une partie.

## Ce que l'agent doit comprendre

- **Le seuil n'est pas un nombre de personnes.** C'est une somme d'engagements
  pondérés ; un projet ne se lance que si chaque action qui conditionne le démarrage a
  atteint son propre seuil. Un pourcentage global à 100 % peut cacher une action à zéro.
- **`politiqueAgents`** vaut `humains_seulement` (défaut), `agents_acceptes` ou
  `agents_seulement`. Un agent ne compte que dans les deux derniers cas, et seulement
  s'il fournit un livrable.
- **Un projet sans action a un seuil de 0** : ce n'est pas un projet prêt, c'est un
  projet incomplet.

## Vérifier que ça marche

    node test-client.js

Lance le serveur, parle le protocole et exécute les quatre outils sur l'API publique.
Sortie attendue : les quatre outils listés, 121 projets, des actions réelles, une
erreur propre sur un identifiant invalide.
