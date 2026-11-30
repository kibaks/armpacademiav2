---
name: computer-use
description: Procédure pour réaliser des tâches « computer use » avec les outils disponibles dans Arena Agent Mode. Il n'existe pas de contrôle d'écran, de souris ou de navigateur graphique : on passe par le shell, les fichiers, le web et les connecteurs.
---

# Computer use (procédure)

## Limites à connaître

- Pas de contrôle d'écran, de souris ou de clavier.
- Pas de navigateur graphique piloté : les pages web se lisent avec `fetch_page` (texte), pas en cliquant.
- Accès réseau sortant limité à `github.com`, `codeload.github.com`, `api.github.com`, `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`.
- Les secrets (mots de passe, valeurs d'environnement `sensitive`, jetons) ne doivent jamais être affichés dans le chat ni committés.

## Outils à utiliser selon la tâche

| Besoin | Outil |
| --- | --- |
| Lire, chercher, modifier des fichiers du dépôt | `bash`, `read_file`, `edit_file`, `write_file` |
| Lancer une commande (tests, build, scripts) | `bash` (commandes courtes) ou `start_process` (serveurs) |
| Prévisualiser l'application | `start_process` puis `get_process_output` (attendre le port) |
| Lire une page web ou une documentation | `fetch_page` |
| Chercher une information récente | `web_search` |
| Chercher et télécharger des images | `image_search` |
| Générer ou modifier une image | `generate_image` |
| Générer une voix off | `add_voice` puis `generate_speech` |
| Gérer Vercel (projets, variables, déploiements, domaines) | `list_connector_tools` puis `call_connector_tool` (connecteur `vercel`) |
| Git et pull requests | `git` et `gh` (jamais de mot de passe demandé à l'utilisateur) |

## Méthode

1. **Cadrer** : reformuler l'objectif et lister ce qui doit être lu, modifié ou vérifié.
2. **Explorer sans modifier** : `ls`, `grep`, `read_file`, `list_env_vars` (noms seulement).
3. **Agir par étapes vérifiables** : une modification à la fois, puis une vérification (tests, build, requête de lecture).
4. **Vérifier** : relancer la commande concernée et lire la sortie réelle, pas seulement supposer le résultat.
5. **Rendre compte** : dire ce qui a été fait, ce qui n'a pas pu l'être, et les actions manuelles restantes (par exemple une réinitialisation de mot de passe dans une console externe).

## Actions à confirmer avant exécution

Demander une confirmation explicite avant :
- toute suppression (projet, déploiement, domaine, variable, équipe) ;
- toute modification d'une variable d'environnement de production ;
- tout push ou merge ;
- tout envoi de message ou d'invitation à une personne.

## Gestion des secrets

- Ne pas afficher la valeur d'une variable `sensitive` ou `encrypted`. Indiquer seulement son nom et son type.
- Ne pas copier de secret dans un fichier suivi par Git. Les fichiers `.env*` sont ignorés, sauf `.env.example`.
- Pour réinitialiser un mot de passe de base de données, passer par la console du fournisseur, puis mettre à jour la variable correspondante.
