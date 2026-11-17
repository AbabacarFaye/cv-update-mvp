# Vérification locale du modèle de données

Mise à jour le 2026-11-17. Cette checklist suit les opérations de construction. Les cases cochées indiquent leur réussite locale, sans valider les douze critères de la spécification ni clôturer `/check verify`.

## Preuves de construction locale

Les migrations `202611170001` à `202611170008` sont appliquées dans Supabase local et enregistrées dans son historique. Les types ont été générés depuis cette base. `validate:model` réussit ses dix groupes de scénarios avec PostgreSQL et Queues réels. `validate:commerce` réussit treize groupes et `validate:purge` deux groupes sur des données synthétiques annulées ou nettoyées en fin de validation. Le code du worker est exécuté sous `SET LOCAL ROLE foundation_worker`. Les utilisateurs sont synthétiques ; aucun mot de passe worker distant n’est utilisé.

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

## Opérations financières locales du troisième jalon

- [x] Publier puis désactiver un pack depuis le rôle `catalog` ; refuser un achat du pack désactivé. AC-7, AC-10, AC-11.
- [x] Créer un achat avec prix, monnaie et quantité figés ; répéter sa clé et refuser un prix obsolète. AC-7, AC-10.
- [x] Recevoir une confirmation avant son rattachement, puis enregistrer la tentative ; attendre un seul lot et un seul mouvement. AC-7, AC-10.
- [x] Refuser un montant incohérent, garder un paiement confirmé malgré un échec tardif, et conserver un second paiement dans un incident sans second lot. AC-7, AC-10.
- [x] Rembourser intégralement le paiement créditant et répéter l’action ; attendre une seule reprise et un seul audit. Rembourser le paiement excédentaire sans retirer de crédits. AC-7, AC-10, AC-11.
- [x] Laisser un remboursement partiel en revue sans retrait automatique ; simuler une consommation antérieure puis vérifier l’incident et le blocage du portefeuille. AC-10, AC-11.
- [x] Ajuster les crédits, résoudre un incident avec motif, et refuser les lectures ou actions de paiement depuis le rôle utilisateur. AC-1, AC-11.
- [x] Éprouver une réservation active pendant le remboursement, sa libération puis la réconciliation. AC-6, AC-10.
- [x] Simuler la capture d’une réservation pendant un remboursement en attente ; constater et résoudre le manque de crédits. AC-6, AC-10, AC-11.
- [x] Confirmer simultanément deux paiements distincts du même achat ; attendre un seul lot et un incident de double paiement. AC-7, AC-10.
- [x] Confirmer un paiement après suppression du compte, puis répéter l’événement ; attendre un seul lot, un seul incident `late_payment`, un portefeuille fermé et aucun compte recréé. AC-7, AC-9, AC-11.

## Suppression et purge locales du quatrième jalon

- [x] Refuser la suppression d’un CV avec une tâche active ; attendre aucune modification. AC-8, AC-9.
- [x] Demander la suppression d’un CV ; attendre zéro lecture propriétaire dès l’état `deleting`, y compris avec la même session. AC-1, AC-9.
- [x] Refuser la purge tant qu’un upload signé est encore valide et tant qu’un objet R2 inventorié n’est pas confirmé supprimé. AC-9.
- [x] Interrompre la confirmation des objets après le premier, reprendre avec le même identifiant, puis terminer la purge SQL ; attendre aucune ligne de contenu, une trace de création empêchant la répétition de la clé et une demande terminée. AC-7, AC-9.
- [x] Répéter la demande de suppression du compte ; attendre le même identifiant. Purger, puis vérifier que Auth et les CV ont disparu, que le portefeuille est détaché, et que l’autre compte est intact. AC-1, AC-9, AC-11.
- [ ] Sur un bucket R2 de validation, créer un original et un objet orphelin sous le préfixe du CV, puis exécuter `pnpm purge:model` avec la connexion et le bucket correspondants ; attendre la disparition des deux objets avant l’effacement SQL. AC-9.
- [ ] Interrompre la commande entre suppression R2 et confirmation SQL, puis la relancer ; attendre une seule purge terminée et aucune fuite d’objet. AC-9.

## Origine des valeurs à vérifier

| Valeur de la spécification | Vérification locale ou suite prévue |
|---|---|
| Propriétaire, état, email confirmé | Identité de session simulée par rôle SQL, `profiles.state`, `auth.users.email_confirmed_at` ; scénarios d’isolation et de suspension ci dessus |
| Langue de l’interface | Relire `profiles.locale` après `ensure_account` pour `fr` et `en` ; l’interface reste hors périmètre |
| Langue de variante, nom, offre | Relire langue et nom fournis à `create_document` ; offre synthétique et variante d’adaptation exercées au jalon 2 |
| Contenu et présentation | Comparer brouillon et version publiée ; révision synthétique publiée, réglages vides validés ; restauration et décision sur proposition exercées au jalon 2 |
| Présentation et adoption d’import | Jalon 2 : présentation figée, adoption automatique ou différée et répétition sans écrasement exercées avec un import synthétique |
| Score et constats | Contrat `validation_ats_v1`, méthode `validation_v1`, score 0 et limitation synthétique ; aucune méthode ATS commerciale |
| Tarif et limites | Révision synthétique 1 crédit, 3 tentatives, 300 secondes, 20 secondes par essai, bail 60 secondes ; ancien tarif refusé |
| Prix, monnaie, quantité d’achat | Jalon 3 : révision de pack copiée dans l’achat ; tarif obsolète refusé |
| Solde et disponible | Mouvements moins allocations encore réservées ; assertions de concurrence et de débit |
| Lot et débit | Allocation du lot de bienvenue, lot acheté unique et capture unique ; ordre entre plusieurs origines à confirmer lors de la consolidation |
| Clés R2 | Clé d’original construite en base ; la purge locale confirme son inventaire, mais la liste et la suppression effectives restent à éprouver sur le bucket de validation |
| Paiement et authenticité | Jalon 3 : adaptateur SQL de confiance, tentative liée et événement normalisé ; vérification cryptographique du prestataire réel hors périmètre |
| Quantité à reprendre lors d’un remboursement | Jalon 3 : lot du paiement créditant pour un total, zéro pour un paiement excédentaire ; partiel en revue |
| Auteur et motif d’un remboursement | Jalon 3 : session finance ou identité de service configurée, audit obligatoire et unique |
| Auteur et motif d’administration | Jalon 3 : session finance et motif obligatoire pour ajustement et résolution |

## Couverture restante

Les fils synthétiques couvrent les principaux parcours d’AC-1 à AC-12, y compris suppression, reprises et paiement tardif. La liste et la suppression R2, le déploiement et les prestataires réels n’ont pas été éprouvés. Les cases de vérification et de tests de la fonctionnalité restent ouvertes dans le périmètre.
