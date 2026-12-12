import { messages } from "./messages";
export default function Loading() {
  return (
    <main className="product-main" id="main">
      <title>{`${messages.fr.loading} / ${messages.en.loading} | CV à jour`}</title>
      <p role="status">
        {messages.fr.loading} / <span lang="en">{messages.en.loading}</span>
      </p>
    </main>
  );
}
