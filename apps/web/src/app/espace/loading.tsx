import { messages } from "./messages";
export default function Loading() {
  return (
    <main className="product-main" id="main">
      <p role="status">
        {messages.fr.loading} / <span lang="en">{messages.en.loading}</span>
      </p>
    </main>
  );
}
