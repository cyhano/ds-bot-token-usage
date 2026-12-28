# DS-Bot Token Usage pour DeepSeek Harness

[简体中文](README.md) | [English](README.en.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | Français

Extrait le registre de consommation de tokens et la page d’utilisation de [DS-Bot](https://github.com/Fei-Craft/DS-Bot) dans un plug-in Web DSH autonome. Ne charge pas DS Bot et n’en dépend pas.

![Tableau de bord Token usage](docs/screenshot.png)

## Fonctionnalités

- Entrée **Token usage** dans la barre latérale (libellé chinois : **Token 用量**), qui ouvre un tableau de bord pleine largeur dans la colonne principale.
- Registre horaire des tokens reconstruit à partir des journaux de Session DSH, conservé dans `$DSH_HOME/token-usage/usage.sqlite`.
- Comptabilisation en direct des appels de modèle qui n’atteignent jamais un journal de Session (titres de session, compaction, transfert, autres appels auxiliaires).
- Plages : 1 jour (aujourd’hui, heure par heure dans le fuseau horaire du navigateur, comparé aux mêmes heures écoulées hier), 7 jours, 30 jours, 12 semaines, 12 mois et plages personnalisées.
- Tendance empilée des tokens par modèle, taux de réussite du cache, tokens de sortie, nombre d’appels et variation par rapport à la période précédente.
- La vue d’ensemble classe les modèles ; la tendance empile les tokens par modèle. Cliquer sur une entrée de légende ou une ligne de modèle ouvre une vue détaillée (anneau de répartition, répartition par type de token, usage et carte de chaleur annuelle d’activité). La vue détaillée d’un modèle liste les sessions qui l’ont utilisé.
- Légende de couleurs des sessions ; éditeur de couleurs de modèles enregistré dans le localStorage du navigateur.
- Cliquer sur une session ou un modèle ouvre une vue détaillée avec anneau de répartition, répartition par type de token, liste des usages et carte de chaleur d’activité, avec un bouton de retour à toute l’utilisation.
- Accès clavier et lecteur d’écran : les barres du graphique sont focalisables avec des libellés complets de répartition des tokens, et la carte de chaleur expose un tableau quotidien masqué visuellement.
- Interface en chinois simplifié et en anglais, alignée sur les paramètres régionaux de DSH et les jetons de thème clair/sombre.

## Modèle de données

Chaque appel de modèle facturé correspond à une ligne, indexée par Session, fournisseur, modèle, type d’usage et tranche de 15 minutes. Les compteurs de tokens sont `input`, `cacheRead`, `cacheWrite`, `output` et `calls`. Les écritures de cache sont affichées comme des entrées, comme dans DS-Bot. L’utilisation attribuée à une Session affiche le titre de cette Session (ou un identifiant court si elle n’a pas de titre). Les appels auxiliaires qui n’appartiennent à aucune Session apparaissent sous **Autre**.

Le registre est dérivé des journaux de Session. Supprimer la base de données est sans danger : la prochaine analyse la reconstruit à partir des journaux de Session de DSH ; seuls les appels mesurés en direct avant la suppression sont perdus.

## Configuration

La ligne de plug-in `ds-bot-token-usage` accepte les clés facultatives suivantes sous `config` :

| Clé | Défaut | Signification |
| --- | --- | --- |
| `usageViewWaitMs` | `2000` | Durée pendant laquelle une requête de vue attend une analyse en cours avant de répondre avec les données actuelles. |
| `usageRescanAfterMs` | `5000` | Intervalle minimal entre les analyses déclenchées par les requêtes de vue. |
| `usageScanParallel` | selon le CPU, 4 à 8 | Lectures de Session simultanées pendant une analyse. |
| `usageScanTimeoutMs` | `180000` | Budget de temps pour une analyse. |
| `usageScanSliceMs` | `12` | Tranche de boucle d’événements avant de céder la main entre deux lectures de Session. |

Le plug-in lit ces clés dans la configuration de sa ligne et ne déclare pas de schéma ; omettez-les sauf pour ajuster une machine particulière.

## Interface HTTP

`GET api/token-usage/view?timeZone=<IANA zone>` renvoie la vue agrégée en JSON. La route est enregistrée sur le `webServer` de DSH, hérite donc de l’authentification DSH et n’admet que le principal propriétaire. Elle ne lit aucun identifiant et n’envoie de données nulle part ailleurs.

## Installation

### Depuis npm

Installez le paquet publié dans votre profil DSH (le profil `web` sert d’exemple) :

```sh
dsh plugin --profile web add ds-bot-token-usage
```

Ou installez-le depuis l’interface Web : ouvrez **Plugins → Add plugin**, choisissez le paquet npm et confirmez. La ligne du plug-in s’appelle `ds-bot-token-usage`.

Redémarrez DSH si le plug-in n’est pas chargé à chaud. Ouvrez ensuite la barre latérale et choisissez **Token usage**（Token 用量）.

### Depuis un checkout local

Utile pour le développement ou pour exécuter un commit non publié :

```sh
git clone https://github.com/cyhano/ds-bot-token-usage.git
cd ds-bot-token-usage
npm install
npm run build
```

Ajoutez ensuite ce répertoire dans **Plugins → Add plugin** (ou passez le chemin absolu du répertoire au gestionnaire de plug-ins DSH). Le fichier `client.js` versionné est déjà à jour ; `npm run build` n’est nécessaire qu’après modification de `src/client`.

### Prérequis et remarques

- DeepSeek Harness `0.3.0-rc.4` ou plus récent sur les séries 0.3 et 0.4 (`engines.dsh` : `^0.3.0-rc.4 || ^0.4.0-rc.1`).
- Les données d’utilisation sont stockées dans `$DSH_HOME/token-usage/usage.sqlite` et reconstruites à la demande depuis les journaux de Session DSH. Retirer le plug-in laisse le répertoire de données en place.
- Le panneau lit ses données via la route authentifiée propre à DSH `GET api/token-usage/view` ; aucun port ni service supplémentaire n’est ouvert.

## Développement

```sh
npm run typecheck
npm run lint
npm run build:check
npm test
```

`client.js` est généré depuis `src/client` par `scripts/build-client.mjs` et versionné, afin qu’une installation liée n’ait pas besoin d’étape de build.

## Attribution

Dérivé de DS Bot (Apache-2.0). Voir [NOTICE](NOTICE) et [LICENSE](LICENSE).

## Vérification

- `npm run check` : vérification TypeScript checkJs des modules hôte, ESLint, fraîcheur du bundle, 29 cas node:test (agrégation, tranches et migrations du registre SQLite, analyse incrémentale et scellement, nettoyage des titres de fork, comptage en direct des appels auxiliaires, agrégation de la vue, route HTTP, parité des dictionnaires et libellés d’usage).
- Instance DSH en cours (`http://127.0.0.1:3080`) : installé comme bundle de profil lié et testé dans un vrai navigateur en chinois/anglais, clair/sombre, 1440/1024/390 px, plages prédéfinies, plage personnalisée, infobulles au survol, éditeur de couleurs de modèles et vues détaillées de session/modèle, sans erreur console.
- Recoupement : la table `calls` SQLite correspondait à une agrégation indépendante des journaux de Session récents jusqu’au filigrane synchronisé de chaque Session.

## Autorisation de référencement

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
