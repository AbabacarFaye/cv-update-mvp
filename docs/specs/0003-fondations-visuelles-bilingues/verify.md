# Vérification : fondations visuelles et bilingues, spec 0003

Mise à jour le 12 décembre 2026, à la demande du porteur du projet. Ces contrôles viennent des critères et des sources de valeurs de la spécification. La reprise de `/check verify` apporte des preuves au navigateur après correction du débordement du titre anglais. Verdict global : `BLOCKED`, car le lecteur d’écran, le zoom natif, la navigation interne et une vraie restauration depuis le cache ne sont pas tous vérifiés. `/test` reste ouvert.

## Preuves locales

La validation utilise Supabase local, trois comptes synthétiques nettoyés après exécution, deux sessions distinctes du premier compte et une session du deuxième. Aucune donnée distante ni aucun fichier R2 n’est utilisé. Un relais HTTP local permet de simuler les pannes sans arrêter Supabase.

1. [x] Lire le premier profil créé sans langue explicite, obtenir `fr`. Enregistrer `en`, relire ce profil et retrouver `en`. Relire l’autre compte, obtenir `fr`. Réenregistrer `en` sans changer `updated_at`. AC-1, AC-2, AC-5.
2. [x] Appeler la fonction SQL avec `es`, une chaîne vide et `null`, constater le refus et une langue inchangée. Refuser l’exécution anonyme et l’absence d’identité SQL. AC-5.
3. [x] Lire puis tenter une sauvegarde deux fois avec une session dont le profil manque. Retrouver `missing` sans création de profil ni de portefeuille, donc sans attribution de crédits. AC-4.
4. [x] Charger `/espace` avec les comptes français et anglais, sans session et sans profil. Obtenir le même document de chargement, `lang="fr"`, le titre bilingue et le message `noscript`. Compter exactement zéro appel Auth et SQL pour chaque GET initial, sans le confondre avec le GET ultérieur du profil. Vérifier les réponses privées sans stockage et le `Vary` natif de Next.js. Appeler ensuite `/api/workspace/profile`, obtenir les langues distinctes, `missing` ou HTTP 401 avec `signIn`. Contrôler `Vary: Cookie`, le cache privé sans stockage et l’absence de CORS ajouté sur ce GET. Forcer le renouvellement d’une session encore valide, constater les cookies renouvelés et le résultat actif. Relire le profil absent sans création de profil ni de portefeuille. AC-1, AC-4, AC-7, AC-8.
5. [x] Appeler les actions serveur depuis les deux sessions du même compte. Contrôler la persistance au GET du profil suivant et l’isolement de l’autre compte. Ignorer une réponse réussie, changer le choix depuis l’autre session, réessayer le premier choix, vérifier la dernière valeur en base. Refuser une langue invalide à la frontière serveur. AC-2, AC-3, AC-5.
6. [x] Suspendre puis placer en suppression le profil après affichage, tenter une écriture et retrouver `unavailable` sans changement de langue. Retirer le profil, constater `missing`, relire sans création, recréer uniquement la fixture et reprendre la lecture. Charger avec une session expirée dont le renouvellement est invalide, retrouver `signIn` sans écriture. AC-3, AC-4, AC-5.
7. [x] Simuler une panne Auth puis une panne de lecture SQL. Retrouver `temporary`, retirer la panne et relire le profil par le GET indépendant. Laisser une écriture réussir en base puis remplacer sa confirmation par une erreur ; retrouver `temporary`, lire la valeur réellement enregistrée depuis la deuxième session, y changer la langue puis réessayer le premier choix. AC-2, AC-3, AC-4.
8. [x] Faire confirmer par Auth un renouvellement invalide avec HTTP 400 et `refresh_token_not_found`. Retrouver HTTP 401 avec `signIn` au GET du profil et le résultat `signIn` à l’écriture, sans modification de langue. AC-4, AC-5.

9. [x] Ralentir Auth de deux secondes, puis SQL séparément. Dans les deux cas, obtenir le document complet en moins de 1,5 seconde, avec zéro appel aux services. Appeler ensuite le GET du profil et mesurer au moins 1,9 seconde, avec les appels Auth et SQL attendus. AC-8.

## Commandes

Vous pouvez lancer ces commandes depuis la racine après démarrage de Supabase local et application des migrations.

- [x] `pnpm typecheck` : contrôle des types réussi, dont la correspondance exacte des clés des dictionnaires. AC-7.
- [x] `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm validate:offline` et `pnpm validate:http` : réussis, dont les 27 tests existants et la démonstration technique. Ces tests ne constituent pas une suite permanente spécifique à cette fonctionnalité.
- [x] `node scripts/validate-workspace.mjs` : huit groupes réussis, également exécutés avec le relais temporaire des comptes synthétiques.
- [x] `node scripts/validate-workspace.mjs --check-loading` : dix groupes réussis, dont les deux lenteurs distinctes. Le script rappelle les garanties qui restent à prouver au navigateur. AC-8.

## Chargement initial corrigé

Le défaut précédent provenait de la lecture du profil dans le layout racine et des appels Auth du proxy. La révision validée de la spécification remplace cette attente par un document uniforme et un GET indépendant après hydratation. Le contrôle de lenteur qui échouait passe désormais. Cela prouve l’indépendance HTTP du document, sans prouver la langue à la première peinture de l’accueil dans le navigateur.

La première validation renforcée a aussi révélé que Next.js remplace `Vary: Cookie` sur le document. Le porteur du projet a accepté la précision du contrat : valeurs natives sur ce document uniforme, `Cookie` sur le GET du profil, réponses privées sans stockage. Les contrôles des en têtes correspondent à cette décision. La session expirée est désormais une vraie session révoquée, un jeton arbitraire étant rejeté par Auth comme entrée mal formée.

## Vérification au navigateur du 12 décembre 2026

Le service de contrôle des onglets intégré renvoie `The browser access host is unavailable` avant toute navigation. L’accès natif renvoie une capture grise et aucun contenu accessible après ouverture du compte connecté, même après remise au premier plan et rechargement. Avec l’autorisation explicite du porteur du projet, Playwright pilote un processus Chrome séparé avec des sessions synthétiques locales. Il obtient des captures lisibles des deux accueils. Le blocage des captures natives ne constitue donc pas une preuve d’un défaut de rendu de l’application.

Playwright et axe sont installés uniquement dans `/private/tmp/cv-browser-check`. Aucun manifeste du projet n’est modifié. Le relais utilise Auth et PostgreSQL locaux réels ; les pannes et les réponses retenues sont contrôlées pendant la vérification. Les comptes et les serveurs sont nettoyés à la fin.

### Contrôles réussis

Les anciennes étapes qui combinaient plusieurs vérifications sont séparées pour ne cocher que ce qui possède une preuve.

- [x] À 320 et 1280 pixels CSS, charger les accueils français et anglais. Garder les deux choix visibles, sans débordement horizontal. Vérifier titre, bienvenue, sélection et focus initial sur le titre. AC-1, AC-6.
- [x] À 320 pixels CSS, agrandir le texte à 200 % dans les deux langues, conserver les choix visibles et une largeur de document de 320 pixels. Ce contrôle du texte agrandi ne prouve pas le zoom natif du navigateur. AC-6.
- [x] Naviguer au clavier entre le lien d’évitement et les deux langues, activer le lien puis une langue avec Entrée. Vérifier focus visible, ordre, marque de sélection, état pressé et nom propre de chaque langue. AC-2, AC-6.
- [x] Mesurer les contrastes calculés dans le navigateur et exécuter axe sur les deux langues aux deux largeurs. Aucun échec automatique WCAG A ou AA. Texte des boutons : au moins 15,74:1 ; bordures nécessaires : au moins 5,87:1 ; contour de focus sur les fonds utilisés : au moins 13,48:1. Le violet des reprises sur blanc est à 5,87:1. Ces mesures ne remplacent pas une écoute au lecteur d’écran. AC-6.
- [x] Retenir la sauvegarde, observer le statut d’enregistrement, `aria-disabled`, la langue inchangée et le focus dans le sélecteur. Appuyer de nouveau sur Entrée sans produire un second POST. Après confirmation, contrôler titre, langue HTML, nom accessible du groupe, focus sur la langue confirmée et statut de succès. AC-2, AC-3, AC-6.
- [x] Faire échouer les POST du navigateur. Conserver la langue confirmée, afficher l’erreur et la reprise. Échouer deux reprises, garder leur bouton focalisé, puis réussir et rendre le focus au choix confirmé. AC-3, AC-6.
- [x] Depuis un compte sans profil, réessayer avec une réponse lente. Garder le bouton présent et focalisé, exposer `aria-disabled`, conserver le focus si le profil manque encore. Contrôler en SQL l’absence de profil et de portefeuille. Ajouter uniquement le profil de test puis reprendre : accueil anglais et focus sur son titre. AC-4, AC-6.
- [x] Retirer les cookies de session, retirer le profil, suspendre le compte puis le placer en suppression après affichage, avant une sauvegarde. Obtenir les écrans bilingues attendus, leurs titres, la racine française et les passages anglais marqués. Focaliser le titre quand le sélecteur disparaît. La vraie session révoquée reste couverte par les groupes HTTP 6 et 8. AC-4, AC-5, AC-6.
- [x] Ouvrir deux contextes de navigateur du même compte et un contexte d’un autre compte. Changer la langue dans le premier, recharger le deuxième et retrouver le choix ; l’autre compte garde le français. Contrôler les accueils, titres et langues HTML après les chargements directs. AC-1, AC-2, AC-5.
- [x] Ralentir Auth puis SQL de deux secondes. Voir uniquement le chargement bilingue avant l’accueil anglais. Les observations réalisées avant peinture ne montrent aucun accueil français provisoire : chaque première image avec l’accueil porte le titre anglais et `html.lang="en"`. Ce contrôle porte sur l’accès direct. AC-1, AC-8.
- [x] Retenir la réponse A réelle plus de 15 secondes. Voir l’état temporaire, changer le profil puis lancer B. Observer les appels Auth et SQL de B et son accueil anglais avant libération de A, dont le résultat était français. Libérer A et conserver l’accueil anglais. AC-4, AC-8.
- [x] Quitter la page pendant une lecture retenue, changer le profil puis revenir par une nouvelle navigation. Obtenir une nouvelle lecture et ignorer l’ancienne réponse après sa libération. Ce retour charge un nouveau document. AC-8.
- [x] Désactiver JavaScript dans un contexte séparé et recharger. Voir uniquement le message d’activation bilingue, avec passage anglais marqué, sans statut de chargement visible ou accessible. Fermer ensuite ce contexte. AC-8.
- [x] Répéter deux erreurs de lecture en retenant chaque réponse. Garder le bouton présent et focalisé pendant les attentes avec `aria-disabled`, observer le statut de chargement puis chaque nouvel échec. Réussir la reprise et focaliser le titre de l’accueil. AC-4, AC-6, AC-8.
- [x] Faire aboutir une reprise de lecture à `signIn`, puis à `unavailable`. Retirer le bouton de reprise et focaliser le titre bilingue obtenu. AC-4, AC-6, AC-8.
- [x] Laisser une écriture réussir en base mais perdre sa confirmation. Conserver le français dans la première page et proposer la reprise. Retrouver l’anglais sur un deuxième contexte, y choisir le français, puis réessayer le premier choix dans la première page. Observer l’anglais confirmé et la dernière valeur anglaise en SQL. AC-2, AC-3, AC-5.

### Contrôles laissés ouverts

- [ ] Vérifier les rendus et les commandes avec le zoom natif du navigateur. Les captures à 320 pixels et le texte agrandi à 200 % sont acquis, pas ce contrôle distinct. AC-6.
- [ ] Écouter au lecteur d’écran le chargement, l’enregistrement, le succès, les erreurs répétées et les reprises, dans les deux langues. Les rôles, textes et changements de statut ont été observés ; les annonces n’ont pas été écoutées. AC-3, AC-4, AC-6, AC-8.
- [ ] Passer par une navigation interne réelle vers `/espace` dans chaque langue et après un changement depuis l’autre appareil ; vérifier la première image, le titre, la langue et une nouvelle lecture. Les parcours testés utilisent un GET direct ou un rechargement. AC-1, AC-2, AC-6, AC-8.
- [ ] Provoquer une vraie restauration avec `pageshow.persisted === true`. Vérifier le masquage de l’accueil à `pagehide`, la racine française et le titre bilingue avant capture, puis une nouvelle lecture au retour. Chrome recharge ici le document et expose `pageshow:false`. AC-8.

### Diagnostic du débordement corrigé

Sur la version avant correction, le titre anglais agrandi à 200 % déborde jusqu’à `339.140625` pixels dans une fenêtre de 320 pixels. Une mesure des rectangles du texte isole le titre `My workspace`. Une règle temporaire `overflow-wrap: anywhere` sur ce titre ramène immédiatement la largeur du document de 339 à 320 pixels. La même règle est ajoutée à `.product-intro h1` dans `workspace.css`. Après reconstruction, les deux langues restent à 320 pixels, sans règle de test supplémentaire. La capture après correction montre le titre réparti sur plusieurs lignes, sans défilement horizontal. Le scénario à conserver lors de `/test` est ce rendu anglais à 320 pixels avec texte agrandi à 200 %.

### Diagnostic du cache de retour

Le navigateur expose les raisons `MainResourceHasCacheControlNoStore`, `JsNetworkRequestReceivedCacheControlNoStoreResource` et `BrowsingInstanceNotSwapped`. Ce retour ne valide donc pas la restauration depuis le cache. Le document et le GET du profil conservent la protection `private, no-store, max-age=0` exigée par la spec. Aucun en tête n’est supprimé pour forcer une réussite du contrôle. La documentation [Chrome sur le cache de retour et no-store](https://developer.chrome.com/docs/web-platform/bfcache-ccns) confirme notamment l’exclusion lorsqu’un document `no-store` effectue une lecture dont la réponse est également `no-store`. Il reste à observer ce cas dans un navigateur compatible ou à faire arbitrer ce scénario par `/architect`, sans modifier la spec dans cette vérification.

### Preuves de cette exécution

Commande principale : `node /private/tmp/cv-browser-run.mjs --check-loading`. Le script temporaire reprend la validation locale du dépôt, puis lance les interactions Playwright. Les dix groupes SQL et HTTP réussissent. Quinze groupes navigateur réussissent ; le seizième ne produit pas de restauration depuis le cache et reste bloqué. Les scripts et preuves sous `/private/tmp` sont temporaires, ce ne sont pas des tests permanents du dépôt.

| Comportement | Preuve locale temporaire |
| --- | --- |
| Résultats des groupes navigateur | `/private/tmp/cv-browser-proof/results.json` |
| Accueils aux deux largeurs | `fr-1280.png`, `en-1280.png`, `fr-320.png`, `en-320.png` dans ce dossier |
| Contrôle des couleurs et axe | `contrasts.json`, `axe-fr-320.json`, `axe-en-320.json`, `axe-fr-1280.json`, `axe-en-1280.json` |
| Texte agrandi avant et après correction | `before-text-200-en.json`, `before-text-200-en.png`, `text-200-en.json`, `text-200-en.png` |
| Clavier et sélection | `skip-focus.png`, `selector-focus.png`, `keyboard-en.json` |
| Écriture lente et reprise | `saving-fr.json`, `saved-en.json`, `write-error-0.json`, `write-error-1.json`, `write-recovered.json` |
| Profil absent et accès retiré | `missing-pending.json`, `missing-recovered.json`, fichiers `access-*.json` |
| Deux contextes du même compte et isolement | `device-two-en.json`, `other-account-fr.json` |
| Premières images et services lents | `slowAuth-loading.json`, `slowAuth-active.json`, `slowSql-loading.json`, `slowSql-active.json` |
| Délai, reprise indépendante et réponse tardive | `timeout-A.json`, `retry-B-before-A.json`, `late-A-ignored.json`, `new-visit.json` |
| JavaScript désactivé | `no-javascript.png`, `no-javascript.json` |
| Reprises de lecture et changement d’accès | `read-pending-0.json`, `read-error-0.json`, `read-pending-1.json`, `read-error-1.json`, `read-recovered.json`, `read-to-signIn.json`, `read-to-unavailable.json` |
| Confirmation d’écriture perdue | `lost-confirmation-recovered.json` |
| Exclusion du cache de retour | `bfcache-reasons.json`, `back-forward.json` |

Les commandes `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (27 tests), `pnpm build`, `pnpm validate:offline` et `pnpm validate:http` réussissent également. Une copie temporaire du dictionnaire sans la clé anglaise `welcome` est refusée par TypeScript avec `TS2741`, alors que la copie complète compile. Le build et les scénarios navigateur ont été rejoués après la correction CSS.

### Verdict par critère

| Critère | Verdict observé |
| --- | --- |
| AC-1 | Accès direct, français initial, anglais et premières images vérifiés. Navigation interne restant à exercer selon le plan de vérification. |
| AC-2 | Bascule, titres, langues, noms accessibles et persistance dans un deuxième contexte vérifiés. Navigation interne restant à exercer. |
| AC-3 | Prévention du double envoi, statut d’écriture, confirmation perdue et reprises vérifiés. Écoute des annonces restant ouverte. |
| AC-4 | États de session, profil absent, pannes et reprises vérifiés avec SQL, HTTP et navigateur. |
| AC-5 | Titulaire actif, refus des autres états et isolement entre comptes vérifiés avec SQL, HTTP et navigateur. |
| AC-6 | Clavier, focus, 320 pixels, texte agrandi, contrastes et axe vérifiés. Zoom natif et lecteur d’écran restant ouverts. |
| AC-7 | Contrôle des types réussi et traduction manquante effectivement refusée. |
| AC-8 | Document indépendant, premières images directes, délai, reprise indépendante, anciennes réponses et JavaScript désactivé vérifiés. Navigation interne, vraie restauration et écoute restant ouvertes. |

Surfaces présentes et exercées : `/espace`, `GET /api/workspace/profile`, action `changeLocale`, les deux dictionnaires, composants d’état et sélecteur, fonctions SQL de lecture et d’écriture du profil. Aucune surface spécifiée manquante ni migration non appliquée n’est constatée dans l’environnement local. La case globale de vérification et le dernier jalon de construction restent ouverts.

## Couverture des sources de valeurs

| Source définie par la spec | Contrôle |
| --- | --- |
| Identité vérifiée par Supabase Auth | Groupes 2, 4, 6 et 8 : anonyme, expiration, identité courante et isolement |
| État et langue du profil du titulaire | Groupes 1, 4 et 6 : français initial, anglais, profil absent, suspension et suppression |
| Valeur du bouton validée par le serveur | Groupes 2 et 5 : valeurs permises et refus des valeurs invalides ; activation clavier vérifiée au navigateur |
| Langue renvoyée après mise à jour | Groupes 5 et 7 : deux sessions, confirmation perdue et dernière écriture ; focus et maintien visuel vérifiés au navigateur |
| Dictionnaire de la langue confirmée ou les deux dictionnaires | Groupe 4 et contrôle des types ; premières images directes et statuts vérifiés ; écoute des annonces encore ouverte |
| Français et titre bilingue fixés par AC-8 | Groupe 4 et navigateur pour le document initial et une nouvelle visite ; vraie restauration depuis le cache encore ouverte |
| Message sans JavaScript fixé par AC-8 | Groupe 4 pour le HTML et navigateur avec JavaScript désactivé pour le rendu |
| Délai de 15 secondes et identifiant de tentative courante | Scénarios A retenue puis B indépendante, réponse tardive, sortie et nouvelle visite vérifiés au navigateur |

Le détail ci dessus distingue les preuves acquises et les contrôles ouverts. Aucun contrôle d’écoute, de zoom natif, de navigation interne ou de vraie restauration depuis le cache n’est déclaré réussi par les tests HTTP, axe ou les captures seules.
