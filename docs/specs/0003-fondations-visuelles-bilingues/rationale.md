# Raisons de la décision 0003

## Context

Le premier parcours CV aura besoin d’un accueil lisible sur téléphone, y compris sur une connexion limitée. Un seul écran permet d’éprouver la navigation, les traductions, les permissions et la reprise avec le profil réel. Le socle possède déjà une session Supabase et un profil par compte.

## Options considered

| Choix examiné | Conséquence pour ce jalon |
|---|---|
| Bibliothèque visuelle complète | Couvre davantage d’écrans futurs mais suppose de connaître leurs besoins. |
| Préférence dans le navigateur | Simplifie l’écriture mais perd le choix sur un nouvel appareil. |
| Adresse distincte par langue | Permet de partager une langue précise mais impose de définir sa priorité face à la préférence du compte. |
| Bibliothèque de traduction | Fournit notamment les pluriels complexes. Les deux dictionnaires typés suffisent au vocabulaire actuel. |
| Initialiser le profil à la lecture | Rend l’accueil disponible plus tôt mais peut déclencher le portefeuille et le bonus de bienvenue. |

## Rationale

La page privée à adresse stable fait du profil la source du choix sur chaque appareil. Attendre la confirmation du serveur donne un sens précis au changement affiché. Le bouton de reprise couvre aussi le cas où la réponse a été perdue après enregistrement. Le document visuel fourni guide les couleurs, la typographie et les formes. Les exemples commerciaux de Supahub appartiennent à son propre produit.

## Origine des choix

| Élément | Source retenue |
|---|---|
| Blanc, encre `#111827`, violet `#862fe7`, boutons de rayon 12 px, grille de 4 px et largeur maximale de 1200 px | Palette, formes et mise en page du DESIGN.md fourni. |
| Bricolage Grotesque pour les titres dès 20 px et Inter pour les contrôles | Typographie du DESIGN.md. Pour la réalisation, prendre les fichiers auprès des distributions officielles de Bricolage Grotesque et d’Inter, puis conserver avec les fichiers locaux leur licence, leur version et leur origine exacte. |
| Vérification à 320 px et contrastes de 4,5:1 pour le texte courant et 3:1 pour les repères nécessaires aux commandes | Objectif WCAG 2.2 AA du projet. Le contour de focus et le signe visible de sélection adaptent le guide à cet objectif. |
| Français initial | Choix produit confirmé, également défini par la valeur par défaut de `profiles.locale` dans la migration du modèle. |
| Titres et messages bilingues | Choix éditoriaux de cette spécification pour l’accueil CV à jour. |

## References

1. Document fourni par le porteur du projet, `DESIGN.md`, « Supahub — Style Reference ». Les valeurs nécessaires à ce jalon sont reprises dans la spécification.
2. `docs/scope/fondations.md`, fonctionnalité 4, pour les composants, les langues et l’accessibilité.
3. `docs/specs/0002-modele-donnees/index.md` et migration `202611170001_model_core.sql`, pour le profil, la langue et les effets de l’initialisation.
4. `apps/web/AGENTS.md` et spécification 0001 pour la session, la démonstration technique et les contraintes du runtime Web.
