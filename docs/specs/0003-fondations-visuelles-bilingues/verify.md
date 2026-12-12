# Vérification : fondations visuelles et bilingues, spec 0003

Mise à jour le 12 décembre 2026, à la demande du porteur du projet. Ces contrôles viennent des critères et des sources de valeurs de la spécification. Ce compte rendu de construction ne clôt ni `/check verify`, ni `/test`.

## Preuves locales

La validation utilise Supabase local, trois comptes synthétiques nettoyés après exécution, deux sessions distinctes du premier compte et une session du deuxième. Aucune donnée distante ni aucun fichier R2 n’est utilisé. Un relais HTTP local permet de simuler les pannes sans arrêter Supabase.

1. [x] Lire le premier profil créé sans langue explicite, obtenir `fr`. Enregistrer `en`, relire ce profil et retrouver `en`. Relire l’autre compte, obtenir `fr`. Réenregistrer `en` sans changer `updated_at`. AC-1, AC-2, AC-5.
2. [x] Appeler la fonction SQL avec `es`, une chaîne vide et `null`, constater le refus et une langue inchangée. Refuser l’exécution anonyme et l’absence d’identité SQL. AC-5.
3. [x] Lire puis tenter une sauvegarde deux fois avec une session dont le profil manque. Retrouver `missing` sans création de profil ni de portefeuille, donc sans attribution de crédits. AC-4.
4. [x] Charger réellement `/espace` avec les comptes français et anglais. Contrôler la langue HTML, le titre, l’accueil et l’en tête de cache privé sans stockage. Charger la visite anonyme et le compte sans profil, retrouver les messages bilingues. AC-1, AC-4, AC-7.
5. [x] Appeler les actions serveur depuis les deux sessions du même compte. Contrôler la persistance au GET suivant et l’isolement de l’autre compte. Ignorer une réponse réussie, changer le choix depuis l’autre session, réessayer le premier choix, vérifier la dernière valeur en base. Refuser une langue invalide à la frontière serveur. AC-2, AC-3, AC-5.
6. [x] Suspendre puis placer en suppression le profil après affichage, tenter une écriture et retrouver `unavailable` sans changement de langue. Retirer le profil, constater `missing`, relire sans création, recréer uniquement la fixture et reprendre la lecture. Charger avec une session expirée dont le renouvellement est invalide, retrouver `signIn` sans écriture. AC-3, AC-4, AC-5.
7. [x] Simuler une panne Auth puis une panne de lecture SQL. Retrouver `temporary`, retirer la panne et relire le profil par l’action de reprise. Laisser une écriture réussir en base puis remplacer sa confirmation par une erreur ; retrouver `temporary`, lire la valeur réellement enregistrée depuis la deuxième session, y changer la langue puis réessayer le premier choix. AC-2, AC-3, AC-4.
8. [x] Faire confirmer par Auth un renouvellement invalide avec HTTP 400 et `refresh_token_not_found`. Retrouver l’écran de connexion et le résultat `signIn` à l’écriture, sans modification de langue. AC-4, AC-5.

## Commandes

Vous pouvez lancer ces commandes depuis la racine après démarrage de Supabase local et application des migrations.

- [x] `pnpm typecheck` : contrôle des types réussi, dont la correspondance exacte des clés des dictionnaires. AC-7.
- [x] `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm validate:offline` et `pnpm validate:http` : réussis, dont les 27 tests existants et la démonstration technique. Ces tests ne constituent pas une suite permanente spécifique à cette fonctionnalité.
- [x] `node scripts/validate-workspace.mjs` : les huit groupes ci dessus passent. Le script rappelle que le chargement et les contrôles au navigateur restent ouverts.
- [ ] `node scripts/validate-workspace.mjs --check-loading` : échec constaté. Avec une lecture de profil ralentie de deux secondes, le premier fragment reçu contient déjà l’accueil au lieu du chargement bilingue. AC-4, AC-6.

## Problème restant : chargement initial

Le layout racine lit le profil pour choisir `html.lang` dès le rendu serveur. Cette attente précède la limite de chargement de la page. Une limite Suspense autour du document complet a été essayée puis retirée : le même contrôle HTTP échouait. La page anglaise conserve son bon attribut `lang` au rendu serveur ; aucune valeur issue d’un cookie de préférence ou d’une langue arbitraire n’a été substituée au profil.

Avant de clôturer le dernier jalon, vous pouvez faire préciser par `/architect fondations visuelles et bilingues` comment diffuser le chargement bilingue tout en garantissant la langue du document dès l’apparition de l’accueil. La correction devra être contrôlée avec une lecture lente, puis avec un compte anglais et un compte français, en accès direct et en navigation interne.

## Contrôles au navigateur restant à faire

L’hôte de l’outil navigateur était indisponible dans la session du 12 décembre 2026. Les contrôles HTTP ci dessus ne prouvent ni l’apparence ni le comportement de focus après hydratation.

- [ ] À 320 pixels CSS et sur ordinateur, charger les deux langues. Vérifier que les choix restent visibles, sans débordement horizontal, y compris avec zoom. AC-1, AC-6.
- [ ] Naviguer au clavier depuis le lien d’évitement jusqu’aux deux langues. Vérifier l’ordre, le focus visible, la marque de sélection et les états pressés. Mesurer les contrastes du texte et des commandes. AC-6.
- [ ] Activer l’autre langue avec une réponse lente. Entendre le choix en cours au lecteur d’écran, empêcher un second envoi et conserver le focus dans le sélecteur. Après confirmation, contrôler titre, langue HTML, noms accessibles et annonce du succès. AC-2, AC-3, AC-6.
- [ ] Couper le réseau du navigateur après un clic. Garder la dernière langue confirmée, obtenir une erreur et une reprise. Réessayer deux fois en provoquant deux erreurs, vérifier que le bouton de reprise garde le focus. Reprendre avec succès, vérifier le focus sur le choix confirmé. AC-3, AC-6.
- [ ] Depuis le compte sans profil, activer la reprise et entendre le chargement bilingue. Conserver le focus sur la reprise si l’erreur persiste ; après accès rétabli, le placer sur le choix confirmé. Vérifier en SQL l’absence de création de profil et de crédits par cette action. AC-4, AC-6.
- [ ] Expirer la session, retirer le profil ou suspendre le compte entre affichage et clic. Vérifier le message bilingue, son titre, la racine en français et les passages anglais marqués `lang="en"`. Si le sélecteur disparaît, vérifier le focus sur le titre obtenu. AC-4, AC-5, AC-6.
- [ ] Passer par une navigation interne et par un GET direct dans chaque langue, puis après un changement depuis l’autre appareil. Contrôler les valeurs réellement relues, la langue et le titre dès l’affichage. AC-1, AC-2, AC-6.

## Couverture des sources de valeurs

| Source définie par la spec | Contrôle |
| --- | --- |
| Identité vérifiée par Supabase Auth | Groupes 2, 4, 6 et 8 : anonyme, expiration, identité courante et isolement |
| État et langue du profil du titulaire | Groupes 1, 4 et 6 : français initial, anglais, profil absent, suspension et suppression |
| Valeur du bouton validée par le serveur | Groupes 2 et 5 : valeurs permises et refus des valeurs invalides ; activation clavier encore à contrôler |
| Langue renvoyée après mise à jour | Groupes 5 et 7 : deux sessions, confirmation perdue et dernière écriture ; focus et maintien visuel encore à contrôler |
| Dictionnaire de la langue confirmée ou les deux dictionnaires | Groupe 4 et contrôle des types ; annonces réelles, chargement et navigation encore à contrôler |

AC-1, AC-2, AC-4 et AC-5 ont des preuves SQL et HTTP locales. AC-3 est contrôlé côté serveur, le transport navigateur et le focus restent à vérifier. AC-6 reste ouvert et comporte un échec reproductible. AC-7 passe au contrôle des types et sur les rendus des deux langues.
