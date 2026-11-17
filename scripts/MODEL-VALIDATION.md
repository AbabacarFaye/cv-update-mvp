# Validation locale du modèle de données

`pnpm validate:model` utilise exclusivement Supabase local sur `127.0.0.1:54322`, avec les identifiants par défaut de la base locale. Il ne charge aucun fichier de secrets et ne peut pas cibler la validation distante. Il crée des comptes et un catalogue synthétiques, puis nettoie uniquement les lignes de cette exécution. Il refuse de démarrer si un service ATS ou import, ou une tâche active, existe déjà, pour préserver un catalogue ou un traitement en cours.

Les migrations `202611170001_model_core.sql` à `202611170008_model_purge.sql` doivent être appliquées. Sur une base locale existante, vous pouvez appliquer les nouvelles migrations dans une transaction avec `psql`, sans réinitialiser les données, puis enregistrer leur version dans l’historique Supabase. La commande `pnpm db:reset` efface les données locales et n’est pas nécessaire pour cette validation.

Pour vérifier les droits du worker sans utiliser son mot de passe, le compte local `postgres` doit pouvoir endosser `foundation_worker`. Cette préparation est réservée au conteneur local :

```sh
docker exec supabase_db_CV-a-jour psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c 'GRANT foundation_worker TO postgres WITH INHERIT FALSE, SET TRUE;'
pnpm validate:model
```

Le script utilise `SET LOCAL ROLE authenticated` avec une identité synthétique pour les appels utilisateur, et `SET LOCAL ROLE foundation_worker` pour les fonctions du worker. Il exécute les fonctions TypeScript réelles de `apps/worker/src/model.ts`, avec PostgreSQL et Queues réels. Il ne simule pas un appel fournisseur, un déploiement Railway ou un processus distant.

Les dix groupes couvrent le bonus après vérification email, la concurrence d’initialisation, les requêtes répétées, les liens entre propriétaires, le contenu et la publication, les variantes, offres, propositions, restaurations, fichiers originaux, imports et adoptions, le débit unique, les baux périmés, trois tentatives au maximum, la réparation d’un message absent, l’échéance absolue, vingt demandes concurrentes pour dix neuf crédits et les permissions. Une suspension interdit les nouvelles mutations et les lectures privées, mais laisse terminer une tâche déjà réservée.

Le catalogue temporaire définit coût 1, trois tentatives, échéance 300 secondes, délai d’essai 20 secondes et bail 60 secondes. Le résultat ATS est explicitement synthétique, avec score zéro et avertissement de validation. Aucun service commercial ni modèle commercial n’est installé par les migrations. Le worker du socle appelle la réconciliation au démarrage puis toutes les 30 secondes. Le traitement synthétique est refusé en production.

`pnpm validate:commerce` utilise la même base locale pour exercer des achats et paiements synthétiques. Il annule sa première transaction et supprime ensuite les lignes du scénario concurrent. Il ne charge aucun secret de prestataire. Les treize groupes couvrent la publication du catalogue, l’achat figé, l’événement arrivé avant le rattachement, le crédit unique, le montant faux, le second paiement, les remboursements intégraux et partiels, les ajustements et audits, une réservation libérée ou capturée avant réconciliation, les crédits déjà consommés, les droits de l’adaptateur et deux confirmations simultanées. Le compte local `postgres` doit pouvoir endosser `model_payment_adapter`, droit posé par la migration. Aucun prestataire réel ni webhook public n’est configuré.

`pnpm validate:purge` utilise la même base locale. Ses deux groupes annulent les données synthétiques en fin de transaction. Ils couvrent le refus pendant une tâche active, le retrait immédiat d’accès, l’attente d’un upload encore valide, la reprise après une suppression d’objet interrompue, la clé de création protégée, la suppression du compte et la confirmation de paiement tardive sans réouverture du portefeuille. Ils simulent la confirmation R2 en base. La liste et la suppression effectives des objets R2 restent à vérifier avec un bucket de validation.

Ces validations accompagnent la construction. Elles ne clôturent pas `/check verify`, `/test` ou la revue indépendante. L’adaptateur réel et la purge R2 sur un bucket de validation restent à éprouver. Le moteur d’import reste synthétique.
