"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { changeLocale } from "./actions";
import { messages, type Locale, type MessageKey } from "./messages";
import type { WorkspaceState } from "./profile";

function Bilingual({ label }: { label: MessageKey }) {
  return (
    <>
      {messages.fr[label]} / <span lang="en">{messages.en[label]}</span>
    </>
  );
}

type Screen = WorkspaceState | { status: "loading" };

function documentLanguage(state: Screen) {
  const locale = state.status === "active" ? state.locale : "fr";
  document.documentElement.lang = locale;
  document.title = `${state.status === "active" ? messages[locale].title : `${messages.fr[state.status]} / ${messages.en[state.status]}`} | CV à jour`;
}

async function readProfile(signal: AbortSignal): Promise<WorkspaceState> {
  const response = await fetch("/api/workspace/profile", {
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  const data: unknown = await response.json();
  if (data && typeof data === "object" && "status" in data) {
    if (response.status === 200) {
      if (
        data.status === "active" &&
        "locale" in data &&
        (data.locale === "fr" || data.locale === "en")
      )
        return { status: "active", locale: data.locale };
      if (data.status === "missing" || data.status === "unavailable")
        return { status: data.status };
    }
    if (response.status === 401 && data.status === "signIn")
      return { status: "signIn" };
    if (response.status === 503 && data.status === "temporary")
      return { status: "temporary" };
  }
  return { status: "temporary" };
}

export function Workspace() {
  const [state, setState] = useState<Screen>({ status: "loading" });
  const [failed, setFailed] = useState<Locale | null>(null);
  const [announcement, setAnnouncement] = useState<MessageKey | "">("");
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const attempt = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buttons = useRef<Partial<Record<Locale, HTMLButtonElement | null>>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const focus = useRef<"heading" | "language" | null>(null);
  useLayoutEffect(() => {
    // Layout effects run before paint, including before focus and live announcements.
    documentLanguage(state);
    if (focus.current === "language" && state.status === "active")
      buttons.current[state.locale]?.focus();
    else if (focus.current) heading.current?.focus();
    focus.current = null;
  }, [state]);

  const invalidate = useCallback(() => {
    attempt.current++;
    controller.current?.abort();
    controller.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    inFlight.current = false;
    focus.current = null;
  }, []);

  const read = useCallback(
    async (retry: boolean) => {
      if (inFlight.current) return;
      invalidate();
      const id = attempt.current;
      const abort = new AbortController();
      controller.current = abort;
      inFlight.current = true;
      function finish(result: WorkspaceState) {
        if (id !== attempt.current) return;
        invalidate();
        focus.current =
          !retry ||
          (result.status !== "missing" && result.status !== "temporary")
            ? "heading"
            : null;
        setState(result);
        setPending(false);
        setAnnouncement(
          retry &&
            (result.status === "missing" || result.status === "temporary")
            ? result.status
            : "",
        );
      }
      timer.current = setTimeout(() => finish({ status: "temporary" }), 15_000);
      try {
        finish(await readProfile(abort.signal));
      } catch {
        finish({ status: "temporary" });
      }
    },
    [invalidate],
  );

  useEffect(() => {
    // Each page mount reads again, even when Next retains the parent layout.
    void read(false);
    function hide() {
      invalidate();
      documentLanguage({ status: "loading" });
      // Commit before the browser takes its back/forward cache snapshot.
      flushSync(() => {
        setState({ status: "loading" });
        setFailed(null);
        setAnnouncement("");
        setPending(false);
      });
    }
    function show(event: PageTransitionEvent) {
      if (event.persisted) void read(false);
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      invalidate();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [read, invalidate]);

  function retry() {
    if (inFlight.current) return;
    setPending(true);
    setAnnouncement("loading");
    void read(true);
  }

  async function submit(locale: Locale) {
    if (inFlight.current) return;
    inFlight.current = true;
    const id = attempt.current;
    setPending(true);
    setAnnouncement("saving");
    let result: WorkspaceState;
    try {
      result = await changeLocale(locale);
    } catch {
      result = { status: "temporary" };
    }
    if (id !== attempt.current) return;
    inFlight.current = false;
    setPending(false);
    if (result.status === "temporary") {
      setFailed(locale);
      setAnnouncement("saveError");
    } else {
      setFailed(null);
      focus.current = result.status === "active" ? "language" : "heading";
      setState(result);
      setAnnouncement(result.status === "active" ? "saved" : "");
    }
  }
  const active = state.status === "active";
  const copy = active ? messages[state.locale] : messages.fr;
  return (
    <>
      <noscript>
        <style>{`.product-shell { display: none; }`}</style>
        <main className="product-main">
          <p>
            <Bilingual label="noScript" />
          </p>
        </main>
      </noscript>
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
              <h1 ref={heading} tabIndex={-1}>
                {copy.title}
              </h1>
              <p>{copy.welcome}</p>
            </section>
          ) : state.status === "loading" ? (
            <p role="status">
              <Bilingual label="loading" />
            </p>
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
            {announcement &&
              (active ? (
                copy[announcement]
              ) : (
                <Bilingual label={announcement} />
              ))}
          </p>
          {active && failed && (
            <div className="product-error">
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
    </>
  );
}
