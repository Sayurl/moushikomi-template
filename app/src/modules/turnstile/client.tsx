import { useEffect, useRef } from "react";
import type { ClientModule } from "../client-types";

type TurnstileWidgetId = string | number;

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      language: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => TurnstileWidgetId;
  reset: (widgetId: TurnstileWidgetId) => void;
  remove: (widgetId: TurnstileWidgetId) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SCRIPT_SELECTOR = 'script[data-turnstile-api="true"]';
let turnstileApiPromise: Promise<TurnstileApi> | undefined;

function loadTurnstileApi(): Promise<TurnstileApi> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Turnstile is only available in a browser"));
  }
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileApiPromise) return turnstileApiPromise;

  turnstileApiPromise = new Promise<TurnstileApi>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(SCRIPT_SELECTOR);
    if (!script) {
      script = document.createElement("script");
      script.src = SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.dataset.turnstileApi = "true";
    }

    const onLoad = () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("Turnstile API did not initialize"));
    };
    const onError = () => reject(new Error("Turnstile API failed to load"));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!script.isConnected) document.head.appendChild(script);
    else {
      // すでに置かれているスクリプトは load を終えている場合があり、イベントを待つと止まる。少しの間だけ様子を見る
      const startedAt = Date.now();
      const timer = setInterval(() => {
        if (window.turnstile) {
          clearInterval(timer);
          resolve(window.turnstile);
        } else if (Date.now() - startedAt > 10_000) {
          clearInterval(timer);
          reject(new Error("Turnstile API did not initialize"));
        }
      }, 200);
    }
  }).catch((error: unknown) => {
    turnstileApiPromise = undefined;
    throw error;
  });

  return turnstileApiPromise;
}

function FormExtra({ config, setValue, pending }: { config: unknown; setValue: (key: string, value: string) => void; pending: boolean }) {
  const siteKey =
    typeof config === "object" && config !== null && "siteKey" in config && typeof config.siteKey === "string"
      ? config.siteKey
      : null;
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<TurnstileWidgetId | null>(null);
  const setValueRef = useRef(setValue);
  const previousPendingRef = useRef(pending);
  setValueRef.current = setValue;

  useEffect(() => {
    if (!siteKey || !containerRef.current) return;
    let mounted = true;
    let api: TurnstileApi | null = null;

    void loadTurnstileApi()
      .then((loadedApi) => {
        if (!mounted || !containerRef.current) return;
        api = loadedApi;
        widgetIdRef.current = loadedApi.render(containerRef.current, {
          sitekey: siteKey,
          language: "ja",
          callback: (token) => setValueRef.current("cf-turnstile-response", token),
          "expired-callback": () => setValueRef.current("cf-turnstile-response", ""),
          "error-callback": () => setValueRef.current("cf-turnstile-response", ""),
        });
      })
      .catch(() => setValueRef.current("cf-turnstile-response", ""));

    return () => {
      mounted = false;
      if (api && widgetIdRef.current !== null) {
        api.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  useEffect(() => {
    if (previousPendingRef.current && !pending) {
      if (widgetIdRef.current !== null && window.turnstile) window.turnstile.reset(widgetIdRef.current);
      setValueRef.current("cf-turnstile-response", "");
    }
    previousPendingRef.current = pending;
  }, [pending]);

  if (!siteKey) return null;
  return <div ref={containerRef} />;
}

const client: ClientModule = {
  id: "turnstile",
  extraFields: ["cf-turnstile-response"],
  FormExtra,
};

export default client;
