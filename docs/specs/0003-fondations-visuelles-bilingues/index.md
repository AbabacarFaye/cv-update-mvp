# 0003. Fondations visuelles et bilingues

**Status**: In Progress

Date de proposition : 7 décembre 2026.

## Summary

Sur téléphone et ordinateur, une personne connectée retrouve « Mon espace » ou « My workspace » à la même adresse, `/espace`. Le bandeau lui permet de choisir sa langue et de retrouver ce choix depuis un autre appareil.

## Requirements

1. **AC-1.** Un profil actif voit un bandeau « CV à jour », le choix « Français / English », un titre et une phrase de bienvenue. Le profil détermine la langue dès le premier affichage. Le français est la valeur initiale.
2. **AC-2.** Choisir l’autre langue actualise le texte, le titre du document, les noms accessibles et la langue du document à la même adresse après confirmation du serveur. Un nouveau chargement sur un deuxième appareil retrouve le choix du compte.
3. **AC-3.** Pendant l’écriture, le choix en cours est annoncé et un second envoi est empêché. Si la confirmation manque, l’écran garde sa langue et propose de réessayer le choix demandé.
4. **AC-4.** Une session absente ou expirée voit « Connexion requise / Sign in required ». Une session valide dont le profil manque voit « Votre espace n’est pas encore prêt / Your workspace is not ready yet » et « Réessayer / Try again ». Réessayer relit le profil. Ces lectures ne créent aucun compte et ne déclenchent aucun crédit.
5. **AC-5.** Seul le titulaire actif peut changer sa préférence. Une autre personne connectée conserve son propre choix. Un compte suspendu ou en suppression voit un message d’indisponibilité.
6. **AC-6.** Les deux langues sont utilisables au clavier et à 320 pixels CSS de largeur. Le bandeau garde les choix visibles, sur deux lignes au besoin. Les états de chargement, de sélection et d’erreur sont perceptibles avec un lecteur d’écran.
7. **AC-7.** Les deux dictionnaires TypeScript couvrent exactement les mêmes clés. Un texte manquant fait échouer le contrôle des types.

## Decision

Utiliser Next.js App Router et le client Supabase du serveur Web. La session identifie le compte. Le champ obligatoire `profiles.locale` vaut `fr` ou `en`. La clé primaire `profiles.user_id` référence `auth.users.id`. Les dictionnaires fournissent tous les textes, y compris ceux du lien d’évitement, des boutons et des états. Les libellés des deux langues gardent leurs noms propres.

## Feature design

| Valeur affichée ou écrite | Source |
|---|---|
| Compte courant | Identité vérifiée par Supabase Auth |
| Accès et langue au chargement | État et langue du profil de ce compte |
| Nouvelle langue | Valeur du bouton activé, validée par le serveur |
| Langue après enregistrement | Valeur renvoyée après la mise à jour en base |
| Texte affiché ou annoncé | Clé du dictionnaire de la langue confirmée, ou les deux dictionnaires pour un état bilingue |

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

**Lecture.** Chaque GET de `/espace` lit l’état courant sans cache partagé. Pendant la lecture initiale, annoncer « Chargement / Loading ». Le bandeau et le pied de page techniques restent propres à la démonstration sous `/foundation`.

**Écriture et reprise.** L’action serveur reçoit uniquement `fr` ou `en`. Si la valeur est déjà enregistrée, la fonction la renvoie sans mettre à jour la ligne. Si la réponse se perd, l’écran ouvert conserve sa dernière langue confirmée. Un nouveau GET lit la valeur effectivement enregistrée. « Réessayer » soumet à nouveau la langue demandée, même si un autre appareil a changé la préférence depuis. La dernière écriture validée détermine la prochaine lecture.

**Textes, langue et focus.** L’accueil affiche « Bienvenue dans votre espace CV à jour. » ou « Welcome to your CV à jour workspace. ». Son titre de document reprend « Mon espace » ou « My workspace », suivi de « | CV à jour ». Pour chaque écran bilingue du tableau et pour le chargement, reprendre les deux libellés dans le titre du document, suivis de « | CV à jour ». La racine HTML porte `lang="fr"` sur ces écrans et chaque passage anglais porte `lang="en"`. Sur l’accueil actif, titre et langue de la racine suivent la préférence dès le rendu initial, en navigation interne et après confirmation. Identifier la langue propre de chaque bouton. À la bascule, conserver le focus sur le sélecteur et annoncer le résultat. Si le bouton de reprise disparaît après succès, rendre le focus au choix confirmé. Si le sélecteur disparaît après un refus d’accès, déplacer le focus vers le titre de l’écran obtenu.

**Composants et apparence.** Prévoir un bandeau, un sélecteur à deux boutons avec état pressé, une zone principale ciblée par le lien d’évitement et un message d’état réutilisable avec action de reprise. Utiliser le fond blanc, le texte encre `#111827`, le violet `#862fe7` pour l’action principale, un rayon de 12 px pour les boutons et des espacements multiples de 4 px. Limiter la largeur à 1200 px. Bricolage Grotesque sert aux titres dès 20 px et Inter aux contrôles et au texte courant. Servir localement les polices avec une police système de secours. La page reste lisible pendant leur chargement.

**Accessibilité.** Le choix actif porte un signe visible en plus de la couleur. Utiliser un contour de focus contrasté sur chaque fond. Vérifier les contrastes du texte courant (4,5:1) et des repères de commande nécessaires (3:1), l’ordre du clavier, le zoom et les annonces de statut au regard de WCAG 2.2 AA. La bordure claire du guide est décorative. Les contrôles restent identifiables sans elle.

## Build plan

1. Relier une première visite réelle de `/espace` au profil et aux deux dictionnaires. Vérifier les rendus français et anglais avec deux comptes et la visite anonyme (AC-1, AC-4, AC-7).
2. Relier le sélecteur à l’écriture restreinte. Régénérer les types SQL. Vérifier le changement sur deux appareils, l’isolement entre comptes et le refus d’un compte inactif (AC-2, AC-5).
3. Compléter les états de lecture et d’écriture. Simuler une panne Auth et une panne de lecture, puis reprendre. Refuser une langue invalide et vérifier que la ligne est intacte. Expirer la session, retirer le profil ou le rendre inactif entre affichage et clic. Simuler une écriture réussie dont la réponse se perd, relire depuis un deuxième appareil, y changer la langue puis réessayer le premier choix depuis l’écran initial. Vérifier la dernière valeur en base. Ouvrir la page avec une session valide sans profil, réessayer et vérifier l’absence de création de profil et de mouvement de crédits (AC-2 à AC-5).
4. Vérifier les composants sur téléphone et ordinateur, au clavier et avec lecteur d’écran dans les deux langues. Contrôler titre, langue HTML et focus en accès direct, en navigation interne, après bascule et après expiration. Vérifier aussi la démonstration existante et les contrôles du dépôt (AC-1 à AC-7).

## Consequences

Le premier affichage dépend de la lecture du profil. Une connexion lente peut retarder la bascule de langue. Les dictionnaires restent simples à contrôler, mais la qualité des traductions demande une relecture humaine.

## Follow-up

La première tranche CV pourra relier « Connexion requise » au parcours de connexion et créer le profil lors de l’inscription.

## Rationale

Les choix et leurs sources figurent dans [le dossier de décision](rationale.md).
