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

## Révision du chargement, 12 décembre 2026

### Constat

Le contrôle local documenté dans `verify.md` retarde le profil de deux secondes. Le premier fragment reçu contient déjà l’accueil, sans chargement préalable. Le layout racine attend ce profil pour déterminer `html.lang`. `loading.tsx` est placé sous ce layout et ne couvre donc pas son attente. Le proxy appelle également Auth avant tout rendu. Ces deux attentes empêchent de rendre le chargement indépendant des services. Une limite Suspense autour du document complet a été essayée puis retirée après le même échec.

Le problème porte sur l’ordre d’affichage, pas sur la durée du traitement SQL. La langue issue du profil reste nécessaire dès l’apparition de l’accueil, mais elle ne peut pas être connue avant la lecture. Le porteur du projet a choisi de permettre un premier document bilingue et de rendre JavaScript nécessaire pour ouvrir l’espace. Cette évolution remplace explicitement la garantie de langue du profil dans le premier HTML serveur. Source : décision du porteur du projet dans cette session et preuves locales de `verify.md`.

### Options examinées

| Option | Avantage | Coût ou limite |
|---|---|---|
| Garder le rendu serveur actuel, corriger uniquement la présentation du chargement | Accueil et langue disponibles sans JavaScript | Le document attend toujours le profil, donc ne satisfait pas le chargement demandé. Source : reproduction locale et hiérarchie des composants Next.js. |
| Diffuser le document bilingue, puis le résultat serveur sous une limite Suspense | Lance la lecture du profil dans la requête initiale | La langue de la racine déjà envoyée exige encore une coordination navigateur avant exposition de l’accueil ; davantage de coordination entre flux HTML et hydratation, avec une expérience locale déjà infructueuse autour du document complet. Source : documentation Next.js et reproduction locale. |
| Document bilingue puis lecture par GET indépendant, option retenue | Réutilise `workspaceProfile()`, sépare le premier document et les données, permet une reprise sans attendre la requête précédente et le renouvellement des cookies dans le Route Handler | JavaScript obligatoire, nouvelle route HTTP et aller retour supplémentaire avant l’accueil. La variante initiale par action serveur laisse la reprise derrière la requête précédente, car Next.js sérialise les actions du navigateur. Sources : code existant, choix produit confirmé et documentation Next.js livrée avec le projet. |
| Cookie de langue ou adresse par langue avant lecture | Permet une langue immédiate au serveur | Un cookie peut être absent ou périmé après un changement depuis un autre appareil, et une adresse par langue demande une priorité nouvelle face au profil. Source : contrat de préférence du compte dans cette spécification. |

### Raisons du choix

La relecture indépendante a révélé que la lecture par action serveur empêcherait une reprise indépendante après expiration du délai. La documentation de Next.js `16.4.5`, `dist/docs/01-app/01-getting-started/07-mutating-data.md`, section « Invoking Server Functions », précise que le client attend chaque action avant d’envoyer la suivante. Le porteur du projet a accepté le remplacement par un GET indépendant pour les lectures, avec maintien de l’action serveur pour l’écriture. Le GET du profil conserve l’identité vérifiée au serveur et les fonctions SQL actuelles. Le GET du document reste disponible lorsque les services de données tardent. Il ne faut plus attendre Auth dans le proxy de ces routes : cela déplacerait le même blocage sans le résoudre. Le renouvellement de session se fait dans le Route Handler ou dans l’action d’écriture, où les cookies peuvent être écrits. Sources : relecture indépendante, documentation Next.js locale et code existant du proxy et du client Supabase serveur.

La publication de la langue et du contenu doit précéder la peinture de l’accueil. React documente cette garantie pour `useLayoutEffect`, contrairement à un effet ordinaire qui peut suivre l’affichage. L’application doit encore être vérifiée au navigateur, notamment lors d’une navigation interne. Le délai de 15 secondes, proposé par l’architecture puis accepté par le porteur du projet, offre une reprise manuelle si la lecture ne répond pas. Il ne mesure pas un objectif de performance et n’annule pas le travail du serveur. Sources : documentation React et accord sur les corrections de relecture.

Le porteur du projet a aussi accepté de placer le focus sur le titre après lecture, de le rendre au bouton de langue après écriture et de masquer l’accueil dès `pagehide` avant une éventuelle capture par le cache de retour. La validation doit distinguer une véritable restauration de cache d’un simple nouveau chargement. Compter zéro appel Auth ou SQL au GET du document prouve son indépendance plus directement que la seule réception avant la fin d’une panne simulée. Source : corrections recommandées par la relecture indépendante et acceptées dans cette session.

Une migration progressive avec deux parcours ou un nouveau service ne se justifie pas pour ce changement limité à l’initialisation de `/espace`. Le retour au rendu précédent reste possible par le code Web, avec réapparition du défaut connu. Aucun choix de fournisseur, installation de compétence ou nouvelle connexion n’est nécessaire.

### Sources complémentaires

Les liens officiels ci dessous ont été consultés le 12 décembre 2026 et sont conservés pour la lecture humaine. La documentation livrée avec Next.js `16.4.5` a aussi été consultée, notamment `dist/docs/01-app/03-api-reference/03-file-conventions/loading.md`.

1. [Next.js, convention loading.js](https://nextjs.org/docs/app/api-reference/file-conventions/loading), pour la limite placée sous le layout et les attentes de données dans celui ci.
2. [React, useLayoutEffect](https://react.dev/reference/react/useLayoutEffect), pour la mise à jour avant peinture.
3. [React, useEffect](https://react.dev/reference/react/useEffect), pour les limites d’un effet ordinaire lorsque le changement doit précéder l’affichage.
4. `apps/web/src/proxy.ts`, `apps/web/src/lib/supabase.ts`, `apps/web/src/app/espace/actions.ts`, `profile.ts`, `layout.tsx` et `workspace.tsx`, pour le circuit actuel.
5. `docs/specs/0003-fondations-visuelles-bilingues/verify.md`, pour l’échec reproductible et les limites des preuves existantes.
6. Documentation locale Next.js `16.4.5`, `dist/docs/01-app/01-getting-started/07-mutating-data.md`, pour la sérialisation des actions serveur depuis le navigateur.

### Précision sur Vary, 12 décembre 2026

La construction du nouveau chargement a permis de contrôler les en têtes réellement envoyés. Next.js `16.4.5` remplace le `Vary: Cookie` du proxy par `rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch` (avec `Accept-Encoding` au transport). Le même essai dans `next.config.ts` produit le même résultat. Source locale : `next/dist/build/templates/app-page-runtime.js`, appel à `routeModule.getVaryHeader()` suivi de `res.setHeader('Vary', varyHeader)`.

Le porteur du projet a accepté de conserver ces valeurs natives sur le document initial, identique pour les sessions et sans lecture de profil. Le GET du profil conserve `Vary: Cookie`, vérifié sur les réponses 200, 401 et 503, et les deux réponses restent privées et sans stockage. Ajouter un serveur intermédiaire ou modifier Next.js uniquement pour rétablir `Cookie` sur ce document uniforme ajouterait une responsabilité sans besoin de variation par compte. Les validations distinguent désormais explicitement ces deux contrats.
