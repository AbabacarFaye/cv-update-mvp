# Vérification du modèle de données, premier jalon

Mise à jour le 2026-11-17. Cette checklist suit les opérations du premier jalon de construction. Les cases cochées indiquent leur réussite locale, sans valider les douze critères de la spécification ni clôturer `/check verify`.

## Preuves de construction locale

Les migrations `202611170001` à `202611170004` sont appliquées dans Supabase local et enregistrées dans son historique. Les types ont été générés depuis cette base. `validate:model` réussit ses dix groupes de scénarios avec PostgreSQL et Queues réels, dont les scénarios ajoutés au deuxième jalon. Le code du worker est exécuté sous `SET LOCAL ROLE foundation_worker`. Les utilisateurs sont synthétiques ; aucun mot de passe worker distant n’est utilisé.

Les contrôles de types, lint, format, les 27 tests existants, le build, `validate:offline`, `validate:http` et l’inspection locale du socle par `scripts/validate-db.mjs` réussissent. Aucune preuve distante nouvelle n’est revendiquée. Le cycle complet du processus Railway et sa périodicité de réconciliation ne sont pas éprouvés par le script local.

## Commandes et observations à reprendre

Vous pouvez utiliser les [prérequis et limites de la validation locale](../../../scripts/MODEL-VALIDATION.md).

- [x] Exécuter `pnpm validate:model` avec les quatre migrations présentes ; attendre dix groupes réussis et le nettoyage des seules données synthétiques. AC-12.
- [x] Vérifier dans le même script les deux initialisations concurrentes et l’absence de lot avant vérification email ; attendre un seul lot de 20 crédits après confirmation. AC-5, AC-7.
- [x] Répéter création et lancement avec la même clé ; attendre le même résultat. Changer les paramètres de création ; attendre `idempotency_conflict`. AC-7.
- [x] Lire et modifier un CV depuis le deuxième compte, puis forger une référence composite ; attendre zéro ligne, `not_found` ou violation de clé étrangère. Attribuer `support` au deuxième compte ; aucun contenu privé ne devient visible. AC-1.
- [x] Publier le brouillon et exécuter le code du worker sous son rôle SQL ; attendre une analyse liée à la version d’entrée et un seul débit. Répéter la confirmation ; aucun débit supplémentaire. AC-6, AC-7, AC-12.
- [x] Lancer vingt demandes concurrentes après une première consommation ; attendre dix neuf réservations, un refus `insufficient_credits` et disponible zéro. AC-6.
- [x] Remplacer un bail expiré ; refuser son ancien jeton. Épuiser trois tentatives ; attendre `failed` et réservation `released`. Supprimer un message actif dans la fixture ; attendre sa réparation, puis sa clôture après échéance. AC-8.
- [x] Suspendre le profil ; attendre refus des nouvelles mutations et absence de contenu en lecture, tout en permettant la finalisation des tâches engagées. AC-1, AC-6.
- [x] Exécuter `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`, `pnpm validate:offline` et `pnpm validate:http` ; attendre leur succès. Inspecter également le socle avec `scripts/validate-db.mjs` sur la base locale. AC-12.

## Origine des valeurs à vérifier

| Valeur de la spécification | Vérification du premier jalon ou suite prévue |
|---|---|
| Propriétaire, état, email confirmé | Identité de session simulée par rôle SQL, `profiles.state`, `auth.users.email_confirmed_at` ; scénarios d’isolation et de suspension ci dessus |
| Langue de l’interface | Relire `profiles.locale` après `ensure_account` pour `fr` et `en` ; l’interface reste hors périmètre |
| Langue de variante, nom, offre | Relire langue et nom fournis à `create_document` ; offre synthétique et variante d’adaptation exercées au jalon 2 |
| Contenu et présentation | Comparer brouillon et version publiée ; révision synthétique publiée, réglages vides validés ; restauration et décision sur proposition exercées au jalon 2 |
| Présentation et adoption d’import | Jalon 2 : présentation figée, adoption automatique ou différée et répétition sans écrasement exercées avec un import synthétique |
| Score et constats | Contrat `validation_ats_v1`, méthode `validation_v1`, score 0 et limitation synthétique ; aucune méthode ATS commerciale |
| Tarif et limites | Révision synthétique 1 crédit, 3 tentatives, 300 secondes, 20 secondes par essai, bail 60 secondes ; ancien tarif refusé |
| Prix, monnaie, quantité d’achat | Jalon 3, non construit ici |
| Solde et disponible | Mouvements moins allocations encore réservées ; assertions de concurrence et de débit |
| Lot et débit | Allocation du lot de bienvenue, capture unique ; ordre entre plusieurs origines à compléter au jalon 3 |
| Clés R2 | Jalon 2 : clé d’original construite en base et métadonnées vérifiées ; objet R2 réel et purge au jalon 4 |
| Paiement et authenticité | Jalon 3, non construit ici |
| Quantité à reprendre lors d’un remboursement | Jalon 3, non construit ici |
| Auteur et motif d’un remboursement | Jalon 3, non construit ici |
| Auteur et motif d’administration | Jalon 3, non construit ici |

## Couverture restante

AC-1 à AC-8 et AC-12 sont exercés sur les fils synthétiques des deux premiers jalons, sans clôturer leurs extensions aux paiements, suppressions, modèles commerciaux ou services réels. AC-9, AC-10 et AC-11 restent aux jalons 3 et 4. Le jalon 5 consolidera les types, les contrats et les preuves de l’ensemble. Les cases de vérification et de tests de la fonctionnalité restent ouvertes dans le périmètre.
