# Fondations

Le [périmètre général](index.md) définit l’ordre, les choix produit et le niveau GA commun.

### 1. Architecture et socle exécutable · done

Construire le socle retenu : Next.js et un processus de traitement sur Railway, Supabase pour PostgreSQL, Auth et Queues, et R2 pour les fichiers privés. Une tâche technique démontre le circuit complet avant les fonctionnalités CV.

**Spec:** [0001. Architecture et socle exécutable](../specs/0001-architecture-socle-executable/index.md), contenu validé le 2026-11-04 après relecture indépendante et corrections.

**Done when:** une décision documente les composants et leurs responsabilités, le socle démarre et sa construction réussit, les environnements et secrets sont séparés.

- [x] Concevoir le socle (spec) : `/architect architecture et socle exécutable`
- [x] Construire le socle depuis la décision : `/develop architecture et socle exécutable`
  - [x] Initialiser le workspace et compiler le web et le worker, avec contrôle TypeScript et lint
  - [x] Implémenter les routes, l’écran technique, le worker et les procédures d’administration ; contrôler les refus HTTP anonymes
  - [x] Appliquer et inspecter la migration sur Supabase, puis générer les types depuis la base
  - [x] Configurer les ressources de validation isolées et valider le circuit nominal sur Railway, Supabase et R2
- [x] Vérifier dans l’application : `/check verify architecture et socle exécutable`
- [x] Tester : `/test architecture et socle exécutable`
  - 2026-11-15 : 23 tests permanents sur la configuration et la pause du worker, puis 4 tests des scripts de revue avec CLI simulée, réussis via `node --import tsx --test tests/*.test.ts`. Couverture partielle détaillée dans [tests/README.md](../../tests/README.md) ; la phase test est close sur décision du porteur du projet, les autres critères étant vérifiés par `/check verify`.
- [x] Revue indépendante : `/check review architecture et socle exécutable`
- [x] Documenter : `/document architecture et socle exécutable` (description de PR rédigée le 2026-11-15)

**Code :** [web](../../apps/web/src/), [worker](../../apps/worker/src/), [migrations](../../supabase/migrations/), [configuration et exploitation](../../README.md).

**État au 2026-11-16 :** les critères AC-1 à AC-7 et la [vérification détaillée](../specs/0001-architecture-socle-executable/verify.md) sont validés sur les environnements local et de validation. La coupure du Worker après écriture R2, les trois refus R2 distants, l'isolation de deux comptes, la comparaison des secrets déployés et la purge administrative complète ont été observés. `/test`, la revue indépendante et la description de PR sont terminés ; la couverture permanente partielle est acceptée. La révocation de l'ancien jeton R2 partagé reste une recommandation reportée, hors critères AC. Le correctif du runtime Web a été intégré à `main` ; Railway a construit ce commit et `/api/health/live` a répondu HTTP 200.

### 2. Conventions et outils de qualité · done

Capturer les conventions à partir du socle réel, puis mettre en place les contrôles communs avant de multiplier les fonctionnalités.

**Done when:** les conventions reflètent le projet réel et les contrôles de format, qualité et validation automatique fonctionnent.

- [x] Capturer les conventions du socle : `/audit` (fichiers `AGENTS.md` à la racine et dans les quatre workspaces)

**État au 2026-11-16 :** Prettier et `eslint-config-prettier` sont configurés sans reformatage global. Le hook avant commit vérifie lint, format des fichiers indexés et types. La CI de la [PR #2](https://github.com/AbabacarFaye/cv-update-mvp/pull/2) a réussi avec lint, format des fichiers modifiés, types, 27 tests, build et validations ciblées `validate:offline` et `validate:http`, sans secret.

### 3. Modèle de données · in-progress

Définir les relations entre comptes, documents, versions, analyses, traitements, modèles, crédits, packs et transactions. Prévoir les candidatures futures sans les réaliser maintenant.

**Spec:** [0002. Modèle de données](../specs/0002-modele-donnees/index.md), contenu validé le 2026-11-16 après relecture indépendante et intégration des six corrections approuvées.

**Done when:** les données sont isolées par utilisateur, les mouvements de crédits sont traçables, un paiement ou traitement répété ne crée pas de doublon, les règles de suppression sont représentables.

- [x] Concevoir les données (spec) : `/architect modèle de données`
- [x] Construire la fondation de persistance : `/develop modèle de données`
  - [x] Valider le parcours compte, CV, réservation, traitement et débit avec isolation des utilisateurs (AC-1, AC-5, AC-6, AC-7, AC-8, AC-12)
  - [x] Compléter variantes, brouillons, imports, versions, présentation et conflits de modification (AC-2, AC-3, AC-4, AC-12)
  - [x] Construire les contrats du catalogue, des achats, des remboursements et de l’audit (AC-5, AC-6, AC-7, AC-10, AC-11)
  - [x] Vérifier suppression, purge, reprises et événements financiers tardifs (AC-1, AC-8, AC-9, AC-11)
  - [x] Générer les types et valider les contrats PostgreSQL sans régression du socle (AC-1 à AC-12)
- [ ] Vérifier : `/check verify modèle de données`
- [ ] Tester : `/test modèle de données`
- [ ] Revue indépendante : `/check review modèle de données`
- [ ] Documenter : `/document modèle de données`

**État au 2026-11-17 :** les cinq jalons de construction sont réalisés. Huit migrations sont appliquées dans PostgreSQL local et les types sont régénérés. La purge retire l’accès dès la demande, attend l’expiration des uploads, supprime les objets inventoriés et orphelins sous le préfixe R2, puis efface le contenu SQL ; elle se relance après une interruption. Les dix groupes du modèle, treize groupes financiers et deux groupes de suppression réussissent avec des données synthétiques. Types, lint, format, 27 tests, build et validations du socle réussissent. L’exécution de la purge sur un bucket R2 de validation, le déploiement et les prestataires réels restent à vérifier. La spécification reste `In Progress` ; la [checklist locale](../specs/0002-modele-donnees/verify.md) distingue les preuves et les scénarios restants.

**Code :** [migrations](../../supabase/migrations/), [contrat CV](../../packages/contracts/src/cv.ts), [traitement synthétique](../../apps/worker/src/model.ts), [purge](../../scripts/purge-model.ts), [validation PostgreSQL locale](../../scripts/validate-model.mjs).

### 4. Fondations visuelles et bilingues · in-progress

Définir les composants, la navigation et les états communs en français et en anglais, sur téléphone et ordinateur.

**Done when:** les écrans disposent de composants cohérents, les textes sont traduisibles, les états de chargement et d’erreur sont prévus, le clavier, le focus et les contrastes répondent à l’objectif WCAG 2.2 AA.

**Spec:** [0003. Fondations visuelles et bilingues](../specs/0003-fondations-visuelles-bilingues/index.md), contenu initial validé le 7 décembre 2026, révision du chargement validée le 12 décembre 2026 après relecture indépendante et corrections.

- [x] Concevoir l’interface commune (spec) : `/architect fondations visuelles et bilingues`
- [ ] Construire : `/develop fondations visuelles et bilingues`
  - [x] Afficher l’accueil depuis le profil avec les deux dictionnaires (AC-1, AC-4, AC-7).
  - [x] Enregistrer le choix de langue et vérifier l’isolement des comptes (AC-2, AC-5).
  - [x] Traiter les erreurs de session, de lecture et de sauvegarde, puis vérifier la reprise (AC-3, AC-4, AC-5).
  - [x] Construire le chargement bilingue sans appel Auth ou SQL, le GET indépendant du profil et les protections de reprise ; contrôler les contrats HTTP et les services ralentis (AC-1, AC-4, AC-8).
  - [ ] Vérifier au navigateur le premier accueil, les 15 secondes, les réponses tardives, le cache de retour, la navigation, la langue, le focus et les annonces sur téléphone et ordinateur (AC-1, AC-4, AC-6, AC-8).
- [ ] Vérifier dans l’application : `/check verify fondations visuelles et bilingues`
- [ ] Tester : `/test fondations visuelles et bilingues`
- [ ] Revue indépendante : `/check review fondations visuelles et bilingues`
- [ ] Documenter : `/document fondations visuelles et bilingues`

**État au 2026-12-12 :** `/check verify` reste `BLOCKED`. L’accès intégré au navigateur est indisponible ; Playwright a été utilisé après accord explicite, dans un processus Chrome séparé. Les dix groupes SQL et HTTP et quinze groupes navigateur réussissent. Les deux langues à 320 et 1280 pixels, le clavier, le focus, les contrastes, la bascule, les reprises, les services lents, le délai de 15 secondes, les réponses tardives, une nouvelle visite et JavaScript désactivé sont observés. Le titre anglais débordait à 200 % de taille de texte ; une coupure des mots corrige ce défaut, puis le build et les scénarios passent. Les contrôles acquis sont cochés dans la [checklist détaillée](../specs/0003-fondations-visuelles-bilingues/verify.md). L’écoute au lecteur d’écran, le zoom natif, la navigation interne et une vraie restauration `pageshow.persisted === true` restent ouverts. Chrome exclut ici le cache de retour en raison des réponses `no-store` du document et du profil ; ces protections sont conservées. Le dernier jalon de construction et la case globale de vérification restent donc vides. Types, lint, format, 27 tests, build et validations du socle réussissent. Aucun service distant n’est modifié.

**Code :** [espace bilingue](../../apps/web/src/app/espace/), [GET du profil](../../apps/web/src/app/api/workspace/profile/route.ts), [fonctions de profil](../../supabase/migrations/202612070001_workspace_locale.sql), [validation locale de l’espace](../../scripts/validate-workspace.mjs).
