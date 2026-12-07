import type { Metadata } from "next";
import { readWorkspaceProfile } from "./profile";
import { messages } from "./messages";
import "./workspace.css";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const state = await readWorkspaceProfile();
  const title =
    state.status === "active"
      ? messages[state.locale].title
      : `${messages.fr[state.status]} / ${messages.en[state.status]}`;
  return {
    title: `${title} | CV à jour`,
    robots: { index: false, follow: false },
  };
}
export default async function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const state = await readWorkspaceProfile();
  return (
    <html lang={state.status === "active" ? state.locale : "fr"}>
      <body>{children}</body>
    </html>
  );
}
