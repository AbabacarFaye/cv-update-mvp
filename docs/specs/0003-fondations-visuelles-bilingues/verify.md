# Vérification : fondations visuelles et bilingues, spec 0003

Mise à jour le 12 décembre 2026, à la demande du porteur du projet. Ces contrôles viennent des critères et des sources de valeurs de la spécification. Ce compte rendu de construction ne clôt ni `/check verify`, ni `/test`.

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

## Contrôles au navigateur restant à faire

Le contrôle des onglets par l’outil navigateur est indisponible. L’accès natif à Chrome a permis d’observer l’écran anonyme, son apparence sur ordinateur et le focus initial sur son titre. Un relais temporaire a ensuite ouvert un vrai compte synthétique, avec un GET du profil HTTP 200 et un titre d’onglet anglais, mais l’outil natif ne rendait plus le contenu de page et produisait une image grise inexploitable. Les scénarios connectés restent donc ouverts. Le relais et les comptes ont été nettoyés. Ces observations ne prouvent pas une première peinture correcte, l’usage à 320 pixels, les annonces ou le cache de retour.

- [ ] À 320 pixels CSS et sur ordinateur, charger les deux langues. Vérifier que les choix restent visibles, sans débordement horizontal, y compris avec zoom. AC-1, AC-6.
- [ ] Naviguer au clavier depuis le lien d’évitement jusqu’aux deux langues. Vérifier l’ordre, le focus visible, la marque de sélection et les états pressés. Mesurer les contrastes du texte et des commandes. AC-6.
- [ ] Activer l’autre langue avec une réponse lente. Entendre le choix en cours au lecteur d’écran, empêcher un second envoi et conserver le focus dans le sélecteur. Après confirmation, contrôler titre, langue HTML, noms accessibles et annonce du succès. AC-2, AC-3, AC-6.
- [ ] Couper le réseau du navigateur après un clic. Garder la dernière langue confirmée, obtenir une erreur et une reprise. Réessayer deux fois en provoquant deux erreurs, vérifier que le bouton de reprise garde le focus. Reprendre avec succès, vérifier le focus sur le choix confirmé. AC-3, AC-6.
- [ ] Depuis le compte sans profil, activer la reprise et entendre le chargement bilingue. Conserver le focus sur la reprise si l’erreur persiste ; après accès rétabli, le placer sur le titre de l’accueil. Vérifier en SQL l’absence de création de profil et de crédits par cette lecture. AC-4, AC-6.
- [ ] Expirer la session, retirer le profil ou suspendre le compte entre affichage et clic. Vérifier le message bilingue, son titre, la racine en français et les passages anglais marqués `lang="en"`. Si le sélecteur disparaît, vérifier le focus sur le titre obtenu. AC-4, AC-5, AC-6.
- [ ] Passer par une navigation interne et par un GET direct dans chaque langue, puis après un changement depuis l’autre appareil. Contrôler les valeurs réellement relues, la langue et le titre dès l’affichage. AC-1, AC-2, AC-6.

- [ ] Retarder Auth puis SQL au navigateur. Observer uniquement le chargement bilingue initial, puis l’accueil dans la langue relue, avec titre et `html.lang` corrects avant sa première peinture. Vérifier aussi la navigation interne. AC-1, AC-8.
- [ ] Retenir A plus de 15 secondes, attendre l’erreur temporaire et lancer B. Prouver que B atteint le serveur et réussit avant de libérer A. Libérer A, garder le résultat B. Vérifier une sortie avant réponse puis une nouvelle visite, avec une nouvelle lecture et aucun ancien résultat affiché. AC-4, AC-8.
- [ ] Provoquer une vraie restauration avec `pageshow.persisted === true`. Vérifier le masquage de l’accueil à `pagehide`, la racine française et le titre bilingue avant capture, puis un nouveau chargement et une nouvelle lecture au retour. Un rechargement ordinaire ne valide pas ce cas. AC-8.
- [ ] Désactiver JavaScript et recharger. Voir uniquement le message d’activation bilingue, avec passage anglais marqué, sans statut de chargement infini. Réactiver JavaScript après le contrôle. AC-8.
- [ ] Sur une erreur de lecture, reprendre deux fois sans succès. Garder le bouton focalisé et présent pendant chaque attente, exposer `aria-disabled`, entendre chaque chargement et chaque nouvel échec. Après réussite, focaliser le titre de l’accueil ; après `signIn` ou `unavailable`, focaliser le titre bilingue obtenu. AC-4, AC-6, AC-8.

## Couverture des sources de valeurs

| Source définie par la spec | Contrôle |
| --- | --- |
| Identité vérifiée par Supabase Auth | Groupes 2, 4, 6 et 8 : anonyme, expiration, identité courante et isolement |
| État et langue du profil du titulaire | Groupes 1, 4 et 6 : français initial, anglais, profil absent, suspension et suppression |
| Valeur du bouton validée par le serveur | Groupes 2 et 5 : valeurs permises et refus des valeurs invalides ; activation clavier encore à contrôler |
| Langue renvoyée après mise à jour | Groupes 5 et 7 : deux sessions, confirmation perdue et dernière écriture ; focus et maintien visuel encore à contrôler |
| Dictionnaire de la langue confirmée ou les deux dictionnaires | Groupe 4 et contrôle des types ; annonces et première peinture encore à contrôler |
| Français et titre bilingue fixés par AC-8 | Groupe 4 pour le document initial, contrôles du retour et du cache encore ouverts |
| Message sans JavaScript fixé par AC-8 | Groupe 4 pour le HTML, affichage sans JavaScript encore à contrôler |
| Délai de 15 secondes et identifiant de tentative courante | Code construit, scénario A retenue puis B indépendante, sortie et retour encore à contrôler |

AC-1, AC-2, AC-4 et AC-5 ont des preuves SQL et HTTP locales. AC-3 est contrôlé côté serveur, le transport navigateur et le focus restent à vérifier. AC-6 reste ouvert. AC-7 passe au contrôle des types. AC-8 dispose de preuves HTTP pour le chargement et les services lents ; les garanties de peinture, de délai et de cycle de visite restent ouvertes.
