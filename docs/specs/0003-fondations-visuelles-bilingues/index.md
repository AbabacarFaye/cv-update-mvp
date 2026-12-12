# 0003. Fondations visuelles et bilingues

**Status**: In Progress

Date de proposition : 7 décembre 2026.
Révision du chargement validée le 12 décembre 2026 après relecture indépendante et corrections.

## Summary

Sur téléphone et ordinateur, une personne connectée retrouve « Mon espace » ou « My workspace » à la même adresse, `/espace`. Le bandeau lui permet de choisir sa langue et de retrouver ce choix depuis un autre appareil.

La page présente d’abord un chargement bilingue sans attendre Auth ni la base. JavaScript appelle ensuite le serveur et applique la langue du profil avant de montrer l’accueil. Sans JavaScript, un message bilingue explique comment l’activer.

## Requirements

1. **AC-1.** Un profil actif voit un bandeau « CV à jour », le choix « Français / English », un titre et une phrase de bienvenue. Le profil détermine la langue dès le premier affichage de cet accueil, après le chargement bilingue. Le français est la valeur initiale du profil.
2. **AC-2.** Choisir l’autre langue actualise le texte, le titre du document, les noms accessibles et la langue du document à la même adresse après confirmation du serveur. Un nouveau chargement sur un deuxième appareil retrouve le choix du compte.
3. **AC-3.** Pendant l’écriture, le choix en cours est annoncé et un second envoi est empêché. Si la confirmation manque, l’écran garde sa langue et propose de réessayer le choix demandé.
4. **AC-4.** Une session absente ou expirée voit « Connexion requise / Sign in required ». Une session valide dont le profil manque voit « Votre espace n’est pas encore prêt / Your workspace is not ready yet » et « Réessayer / Try again ». Réessayer relit le profil. Ces lectures ne créent aucun compte et ne déclenchent aucun crédit.
5. **AC-5.** Seul le titulaire actif peut changer sa préférence. Une autre personne connectée conserve son propre choix. Un compte suspendu ou en suppression voit un message d’indisponibilité.
6. **AC-6.** Les deux langues sont utilisables au clavier et à 320 pixels CSS de largeur. Le bandeau garde les choix visibles, sur deux lignes au besoin. Les états de chargement, de sélection et d’erreur sont perceptibles avec un lecteur d’écran.
7. **AC-7.** Les deux dictionnaires TypeScript couvrent exactement les mêmes clés. Un texte manquant fait échouer le contrôle des types.
8. **AC-8.** Le premier document de `/espace` contient « Chargement / Loading », porte `lang="fr"` et le titre « Chargement / Loading | CV à jour », sans attendre Auth ni le profil. Avant de révéler l’accueil, appliquer sa langue à la racine HTML et son titre au document. Sans JavaScript, remplacer le chargement par « Activez JavaScript pour ouvrir votre espace. / Enable JavaScript to open your workspace. ». Une lecture sans réponse pendant 15 secondes donne l’état temporairement indisponible avec reprise. Une réponse tardive ou provenant d’une visite quittée ne remplace jamais l’état courant.

## Decision

Utiliser Next.js App Router et le client Supabase du serveur Web. La session identifie le compte. Le champ obligatoire `profiles.locale` vaut `fr` ou `en`. La clé primaire `profiles.user_id` référence `auth.users.id`. Les dictionnaires fournissent tous les textes, y compris ceux du lien d’évitement, des boutons et des états. Les libellés des deux langues gardent leurs noms propres.

Pour le chargement, retenir un document initial bilingue et une lecture par GET authentifié indépendant après activation de JavaScript. Garder l’action serveur pour l’écriture. Le profil reste la seule source de langue de l’accueil. Cette révision remplace l’obligation de produire l’accueil et sa langue dans le premier HTML du serveur. Le raisonnement figure dans `rationale.md`, section « Révision du chargement ».

## Feature design

| Valeur affichée ou écrite | Source |
|---|---|
| Compte courant | Identité vérifiée par Supabase Auth |
| Accès et langue au chargement | État et langue du profil de ce compte |
| Nouvelle langue | Valeur du bouton activé, validée par le serveur |
| Langue après enregistrement | Valeur renvoyée après la mise à jour en base |
| Texte affiché ou annoncé | Clé du dictionnaire de la langue confirmée, ou les deux dictionnaires pour un état bilingue |
| Langue et titre du document initial | Français et titre bilingue fixés par AC-8 |
| Message sans JavaScript | Nouvelle clé identique dans les deux dictionnaires, texte fixé par AC-8 |
| Délai de lecture et validité d’une réponse | 15 secondes depuis le lancement côté navigateur et identifiant local de la tentative courante |

**Accès aux données.** La migration du modèle limite la lecture directe aux profils actifs du titulaire (politique `own_profile`). Un résultat vide est donc ambigu. Ajouter deux fonctions SQL appelées par le serveur Web avec la session de la personne : `read_workspace_profile()` et `set_workspace_locale(p_locale text)`. Elles prennent l’identité exclusivement dans `auth.uid()`, contrôlent sa présence, et ne renvoient que le résultat ci-dessous et la langue pour un profil actif. Pour pouvoir distinguer les états, ces fonctions utilisent `security definer`, un chemin de recherche vide et des noms de table qualifiés. Révoquer l’exécution publique et anonyme et l’accorder à `authenticated`. Conserver la politique de lecture existante et réserver la modification de la langue à la fonction dédiée.

**Résultats communs à la visite et au changement de langue.** Vérifier la session avant l’appel. Pour une écriture, verrouiller la ligne du titulaire puis vérifier son état dans la même transaction. Un changement de situation après l’affichage conduit ainsi au même écran qu’une nouvelle visite.

| Résultat | Comportement |
|---|---|
| Session absente ou confirmée invalide | Écran bilingue « Connexion requise / Sign in required ». |
| Profil absent | Écran bilingue « Votre espace n’est pas encore prêt / Your workspace is not ready yet ». Réessayer relit uniquement le profil. |
| Profil suspendu ou en suppression | Écran bilingue « Espace indisponible / Workspace unavailable ». |
| Profil actif | À la lecture, afficher la langue du profil. À l’écriture, confirmer la langue enregistrée. |
| Auth ou base temporairement indisponible | En lecture, écran bilingue « Accès temporairement indisponible / Workspace temporarily unavailable » avec reprise. En écriture, conserver la langue affichée et proposer de renvoyer le choix. |
| Langue demandée invalide | Refuser la demande et conserver la valeur en base. Le sélecteur permet un nouveau choix valide. |

**Lecture et document initial.** Le GET de `/espace` rend uniquement le chargement bilingue et le message `noscript`, sans lecture de session ni de profil. Le layout et les métadonnées ne font aucun appel Auth ou SQL. Le proxy conserve la politique privée `Cache-Control: private, no-store, max-age=0`, mais n’appelle plus Auth pour `/espace`, y compris sur les requêtes d’action serveur. Le document conserve les valeurs `Vary` natives de Next.js, sans exiger `Cookie`, car son contenu bilingue initial ne dépend pas de la session. Le GET authentifié du profil exige toujours `Vary: Cookie`. Cette précision a été acceptée le 12 décembre 2026 après observation du remplacement de cet en tête par Next.js dans le rendu du document. Les contrôles des routes techniques restent inchangés. Conserver la route dynamique et l’exclusion des moteurs de recherche. Le bandeau et le pied de page techniques restent propres à `/foundation`.

Après hydratation (activation des composants par JavaScript), appeler `GET /api/workspace/profile` pour la lecture initiale comme pour la reprise. Ce Route Handler (fonction HTTP du serveur Next.js) réutilise `workspaceProfile()` sans argument. Il vérifie lui même l’identité auprès de Supabase Auth, renouvelle les cookies si nécessaire, puis appelle `read_workspace_profile()`. Ne transmettre ni identité ni langue depuis le navigateur pour cette lecture. Les résultats sont les états du tableau existant. Les écritures restent dans `changeLocale(value)`, avec les mêmes contrôles. Remplacer les appels de lecture à `retryWorkspace()` par ce GET et retirer cette action devenue inutile. Aucun nouveau secret, dépendance ou changement SQL n’est nécessaire.

| Point HTTP | Entrée | Réponse JSON | Statut HTTP |
|---|---|---|---|
| `GET /api/workspace/profile` | Cookies de session, aucun paramètre métier | `{ status: "active", locale: "fr" ou "en" }`, ou `{ status: "missing" ou "unavailable" }` | 200 |
| Même lecture, identité absente ou confirmée invalide | Cookies de session | `{ status: "signIn" }` | 401 |
| Même lecture, panne temporaire | Cookies de session | `{ status: "temporary" }` | 503 |

Cette route dynamique répond avec `Cache-Control: private, no-store, max-age=0` et `Vary: Cookie`, y compris pour les erreurs. Le navigateur utilise `cache: "no-store"` et les cookies de même origine. Aucun accès CORS supplémentaire n’est ouvert. Le proxy ne vérifie pas Auth pour cette route, le Route Handler assure ce contrôle et l’écriture des cookies renouvelés. La lecture ne crée ni profil ni crédit et ne modifie aucune préférence. Un refus réseau, un statut inattendu ou une réponse JSON invalide donnent `temporary` dans l’interface. Les statuts 401 et 503 documentés sont interprétés avec leur corps JSON. Seuls les états et langues du contrat sont acceptés.

À chaque entrée dans `/espace`, lancer une nouvelle lecture, même si le layout a été conservé par la navigation. Ne conserver aucun résultat entre visites. À la sortie, invalider la tentative et abandonner la requête navigateur avec `AbortController`. Sur `pagehide`, masquer l’accueil, remettre la langue française, le titre et le chargement bilingues avant que le navigateur capture la page. Sur `pageshow` avec `persisted === true`, conserver ce chargement et relancer une lecture. Une véritable restauration depuis ce cache doit donc montrer le chargement en premier, sans réafficher l’ancien accueil.

Après 15 secondes sans résultat, afficher `temporary`, invalider la tentative et abandonner la requête navigateur. Une reprise manuelle lance immédiatement un GET indépendant avec un nouvel identifiant, même si le serveur traite encore la première lecture. Ignorer toute réponse tardive ou issue d’une visite quittée. L’abandon navigateur ne garantit pas l’annulation du traitement serveur. Appliquer ces règles aux lectures initiales et aux reprises de lecture. Les garanties existantes de confirmation des écritures restent valables.

**Publication de l’écran.** Pendant la première lecture, garder uniquement le chargement dans la zone principale et son statut accessible. Pendant une reprise de lecture, conserver le titre bilingue de l’erreur et le bouton de reprise dans le document, avec `aria-disabled="true"`, et annoncer le chargement sans retirer le bouton focalisé. Dès le résultat valide reçu, appliquer `document.documentElement.lang` et `document.title` avant d’exposer le contenu et ses annonces. Utiliser une mise à jour synchrone avant peinture, par exemple `useLayoutEffect`, plutôt qu’un effet qui peut suivre l’affichage. Le rendu initial du composant navigateur doit rester identique au HTML bilingue du serveur. Ne rendre aucun accueil français provisoire pour un profil anglais. Les mises à jour ultérieures de langue, de titre et d’écran suivent le même ordre. La racine HTML est rendue par le serveur puis ajustée par le composant de l’espace ; tenir compte de cette propriété lors de l’hydratation, sans masquer des erreurs générales de rendu.

Sans JavaScript, un élément `noscript` affiche le texte AC-8 avec le passage anglais marqué `lang="en"`. Masquer alors le chargement et son statut pour éviter une attente infinie. Si le chargement du code échoue malgré JavaScript activé, un rechargement complet reste le recours ; aucun second système de chargement de code n’est prévu dans ce jalon.

**Écriture et reprise.** L’action serveur reçoit uniquement `fr` ou `en`. Si la valeur est déjà enregistrée, la fonction la renvoie sans mettre à jour la ligne. Si la réponse se perd, l’écran ouvert conserve sa dernière langue confirmée. La lecture déclenchée après une nouvelle visite retrouve la valeur effectivement enregistrée. « Réessayer » soumet à nouveau la langue demandée, même si un autre appareil a changé la préférence depuis. La dernière écriture validée détermine la prochaine lecture.

**Textes, langue et focus.** L’accueil affiche « Bienvenue dans votre espace CV à jour. » ou « Welcome to your CV à jour workspace. ». Son titre de document reprend « Mon espace » ou « My workspace », suivi de « | CV à jour ». Pour chaque écran bilingue du tableau et pour le chargement, reprendre les deux libellés dans le titre du document, suivis de « | CV à jour ». La racine HTML porte `lang="fr"` sur ces écrans et chaque passage anglais porte `lang="en"`. Sur l’accueil actif, titre et langue de la racine suivent la préférence dès son apparition, en navigation interne et après confirmation. Identifier la langue propre de chaque bouton. À la première résolution du chargement et après une reprise de lecture réussie, placer le focus sur le titre principal de l’écran obtenu, rendu focalisable avec `tabIndex={-1}`. À la bascule, conserver le focus sur le sélecteur et annoncer le résultat. Après une reprise d’écriture réussie, rendre le focus au bouton de la langue confirmée. Si le sélecteur disparaît après un refus d’accès, déplacer le focus vers le titre de l’écran obtenu. Une reprise de lecture qui retrouve `missing` ou `temporary` conserve le focus sur son bouton, réactive ce bouton et annonce chaque nouvel échec. Si elle obtient `signIn` ou `unavailable`, le bouton disparaît et le focus rejoint le titre.

**Composants et apparence.** Prévoir un bandeau, un sélecteur à deux boutons avec état pressé, une zone principale ciblée par le lien d’évitement et un message d’état réutilisable avec action de reprise. Utiliser le fond blanc, le texte encre `#111827`, le violet `#862fe7` pour l’action principale, un rayon de 12 px pour les boutons et des espacements multiples de 4 px. Limiter la largeur à 1200 px. Bricolage Grotesque sert aux titres dès 20 px et Inter aux contrôles et au texte courant. Servir localement les polices avec une police système de secours. La page reste lisible pendant leur chargement.

**Accessibilité.** Le choix actif porte un signe visible en plus de la couleur. Utiliser un contour de focus contrasté sur chaque fond. Vérifier les contrastes du texte courant (4,5:1) et des repères de commande nécessaires (3:1), l’ordre du clavier, le zoom et les annonces de statut au regard de WCAG 2.2 AA. La bordure claire du guide est décorative. Les contrôles restent identifiables sans elle.

## Build plan

1. Relier une première visite réelle de `/espace` au profil et aux deux dictionnaires. Vérifier les rendus français et anglais avec deux comptes et la visite anonyme (AC-1, AC-4, AC-7).
2. Relier le sélecteur à l’écriture restreinte. Régénérer les types SQL. Vérifier le changement sur deux appareils, l’isolement entre comptes et le refus d’un compte inactif (AC-2, AC-5).
3. Compléter les états de lecture et d’écriture. Simuler une panne Auth et une panne de lecture, puis reprendre. Refuser une langue invalide et vérifier que la ligne est intacte. Expirer la session, retirer le profil ou le rendre inactif entre affichage et clic. Simuler une écriture réussie dont la réponse se perd, relire depuis un deuxième appareil, y changer la langue puis réessayer le premier choix depuis l’écran initial. Vérifier la dernière valeur en base. Ouvrir la page avec une session valide sans profil, réessayer et vérifier l’absence de création de profil et de mouvement de crédits (AC-2 à AC-5).
4. Vérifier les composants sur téléphone et ordinateur, au clavier et avec lecteur d’écran dans les deux langues. Contrôler titre, langue HTML et focus en accès direct, en navigation interne, après bascule et après expiration. Vérifier aussi la démonstration existante et les contrôles du dépôt (AC-1 à AC-7).

**Complément au jalon 4, approche Tracer Bullet.** Les trois premiers jalons restent acquis, leur validation HTTP doit être adaptée au nouveau contrat.

1. Relier le document bilingue à une première lecture réelle par `GET /api/workspace/profile`, puis à l’accueil d’un profil anglais. Retirer les attentes du proxy, du layout et des métadonnées pour `/espace`. Prouver le chargement sans Auth et la langue correcte à la première apparition de l’accueil (AC-1, AC-4, AC-8).
2. Adapter `validate-workspace.mjs` : le GET du document prouve désormais le chargement bilingue, le GET du profil et les actions d’écriture prouvent les résultats du compte. Compter les appels Auth et SQL du GET initial seul, avec zéro attendu, avant de déclencher séparément le GET du profil. Ralentir séparément Auth et SQL de deux secondes, conserver la simulation de lenteur dans `--check-loading` et prouver que le document reste disponible. Couvrir les statuts JSON, les en têtes privés sans stockage du document et du profil, le `Vary` natif du document et `Vary: Cookie` du profil, les cookies renouvelés, la session expirée, les deux comptes et les reprises sans création ni crédit (AC-1 à AC-5, AC-8).
3. Au navigateur, retarder Auth puis SQL, observer les premiers affichages dans les deux langues et en navigation interne. Retenir la réponse A au delà des 15 secondes, déclencher la reprise B et prouver qu’elle atteint le serveur et aboutit avant libération de A. Libérer ensuite A et garder le résultat B. Vérifier une sortie avant réponse, le retour dans la page, une véritable restauration avec `pageshow.persisted === true` et JavaScript désactivé. Un retour qui recharge le document ne valide pas la restauration depuis le cache. Vérifier les annonces, le focus après lecture et écriture, les erreurs répétées et les contrôles visuels déjà ouverts. L’absence de navigateur disponible laisse ces preuves ouvertes (AC-1 à AC-8).

## Consequences

Le chargement ne dépend plus de la disponibilité d’Auth ou de la base. L’accueil attend toujours une lecture réelle du profil et un aller retour supplémentaire après activation de JavaScript. JavaScript devient nécessaire pour accéder à l’espace privé, ce compromis a été choisi le 12 décembre 2026. La langue de l’accueil ne figure plus dans le HTML initial, les contrôles HTTP seuls ne prouvent donc plus la langue de son premier affichage. Aucun cookie de préférence ni cache de profil n’est introduit. Les dictionnaires restent simples à contrôler, mais la qualité des traductions demande une relecture humaine.

La modification peut être livrée en un changement Web et annulée en rétablissant le rendu précédent, sans migration de données. Ce retour réintroduirait l’attente initiale connue.

## Follow-up

La première tranche CV pourra relier « Connexion requise » au parcours de connexion et créer le profil lors de l’inscription.

## Rationale

Les choix et leurs sources figurent dans [le dossier de décision](rationale.md).
