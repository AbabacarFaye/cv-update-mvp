import type { Metadata } from "next";
import { messages } from "./messages";
import "./workspace.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${messages.fr.loading} / ${messages.en.loading} | CV à jour`,
  robots: { index: false, follow: false },
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
