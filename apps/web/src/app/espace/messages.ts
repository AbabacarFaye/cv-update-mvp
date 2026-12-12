export type Locale = "fr" | "en";

const fr = {
  skip: "Aller au contenu",
  title: "Mon espace",
  welcome: "Bienvenue dans votre espace CV à jour.",
  language: "Langue",
  saving: "Enregistrement du choix de langue…",
  saved: "Langue enregistrée.",
  saveError: "Le choix de langue n’a pas pu être confirmé.",
  retry: "Réessayer",
  signIn: "Connexion requise",
  missing: "Votre espace n’est pas encore prêt",
  unavailable: "Espace indisponible",
  temporary: "Accès temporairement indisponible",
  loading: "Chargement",
  noScript: "Activez JavaScript pour ouvrir votre espace.",
};
const en: Record<keyof typeof fr, string> = {
  skip: "Skip to content",
  title: "My workspace",
  welcome: "Welcome to your CV à jour workspace.",
  language: "Language",
  saving: "Saving your language choice…",
  saved: "Language saved.",
  saveError: "Your language choice could not be confirmed.",
  retry: "Try again",
  signIn: "Sign in required",
  missing: "Your workspace is not ready yet",
  unavailable: "Workspace unavailable",
  temporary: "Workspace temporarily unavailable",
  loading: "Loading",
  noScript: "Enable JavaScript to open your workspace.",
};
export const messages = { fr, en } satisfies Record<
  Locale,
  Record<keyof typeof fr, string>
>;
export type MessageKey = keyof typeof fr;
