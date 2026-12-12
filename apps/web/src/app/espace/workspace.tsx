"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { changeLocale, retryWorkspace } from "./actions";
import { messages, type Locale, type MessageKey } from "./messages";
import type { WorkspaceState } from "./profile";

function Bilingual({ label }: { label: MessageKey }) {
  return (
    <>
      {messages.fr[label]} / <span lang="en">{messages.en[label]}</span>
    </>
  );
}

export function Workspace({ initial }: { initial: WorkspaceState }) {
  const [state, setState] = useState(initial);
  const [failed, setFailed] = useState<Locale | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const buttons = useRef<Partial<Record<Locale, HTMLButtonElement | null>>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  useEffect(() => {
    const lang = state.status === "active" ? state.locale : "fr";
    document.documentElement.lang = lang;
    document.title = `${state.status === "active" ? messages[lang].title : `${messages.fr[state.status]} / ${messages.en[state.status]}`} | CV à jour`;
    if (shouldFocus.current) {
      if (state.status === "active") buttons.current[state.locale]?.focus();
      else heading.current?.focus();
      shouldFocus.current = false;
    }
  }, [state]);
  function submit(locale: Locale) {
    if (inFlight.current) return;
    inFlight.current = true;
    setAnnouncement(
      state.status === "active" ? messages[state.locale].saving : "",
    );
    startTransition(async () => {
      let result: WorkspaceState;
      try {
        result = await changeLocale(locale);
      } catch {
        result = { status: "temporary" };
      } finally {
        inFlight.current = false;
      }
      if (result.status === "temporary") {
        setFailed(locale);
        setAnnouncement("");
      } else {
        setFailed(null);
        shouldFocus.current = true;
        setState(result);
        setAnnouncement(
          result.status === "active" ? messages[result.locale].saved : "",
        );
      }
    });
  }
  function retry() {
    if (inFlight.current) return;
    inFlight.current = true;
    startTransition(async () => {
      let result: WorkspaceState;
      try {
        result = await retryWorkspace();
      } catch {
        result = { status: "temporary" };
      } finally {
        inFlight.current = false;
      }
      shouldFocus.current =
        result.status !== "missing" && result.status !== "temporary";
      setState(result);
    });
  }
  const active = state.status === "active";
  const copy = active ? messages[state.locale] : messages.fr;
  return (
    <div className="product-shell">
      <a className="product-skip" href="#main">
        {active ? copy.skip : <Bilingual label="skip" />}
      </a>
      <header className="product-header">
        <div className="product-header-inner">
          <span className="product-brand">CV à jour</span>
          {active && (
            <div
              className="language-group"
              role="group"
              aria-label={copy.language}
            >
              {(["fr", "en"] as const).map((locale) => (
                <button
                  key={locale}
                  ref={(node) => {
                    buttons.current[locale] = node;
                  }}
                  type="button"
                  lang={locale}
                  aria-pressed={state.locale === locale}
                  aria-disabled={pending}
                  onClick={() => submit(locale)}
                >
                  <span aria-hidden="true">
                    {state.locale === locale ? "✓ " : ""}
                  </span>
                  {locale === "fr" ? "Français" : "English"}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      <main id="main" className="product-main" tabIndex={-1}>
        {active ? (
          <section className="product-intro">
            <div className="product-mark" aria-hidden="true" />
            <h1>{copy.title}</h1>
            <p>{copy.welcome}</p>
          </section>
        ) : (
          <section className="product-intro">
            <div className="product-mark" aria-hidden="true" />
            <h1 ref={heading} tabIndex={-1}>
              <Bilingual label={state.status} />
            </h1>
            {(state.status === "missing" || state.status === "temporary") && (
              <button
                className="product-retry"
                type="button"
                aria-disabled={pending}
                onClick={retry}
              >
                <Bilingual label="retry" />
              </button>
            )}
          </section>
        )}
        <p className="product-announcement" role="status" aria-live="polite">
          {pending && !active ? <Bilingual label="loading" /> : announcement}
        </p>
        {active && failed && (
          <div className="product-error" role="alert">
            <p>{copy.saveError}</p>
            <button
              className="product-retry"
              type="button"
              aria-disabled={pending}
              onClick={() => submit(failed)}
            >
              {copy.retry}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
