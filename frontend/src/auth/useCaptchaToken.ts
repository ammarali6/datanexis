import { useEffect, useRef, useState, type RefObject } from "react";

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme: "auto";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_ID = "datanexis-turnstile-api";
const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export function useCaptchaToken(
  containerRef: RefObject<HTMLDivElement | null>,
) {
  const siteKey = import.meta.env.VITE_CAPTCHA_SITE_KEY?.trim() ?? "";
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState("");
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    setToken(null);
    setError("");
    if (!siteKey) return;

    let active = true;
    const renderWidget = () => {
      if (!active || !containerRef.current || !window.turnstile) return;
      widgetId.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: "auto",
        callback: (nextToken) => setToken(nextToken),
        "expired-callback": () => setToken(null),
        "error-callback": () => {
          setToken(null);
          setError("CAPTCHA could not be verified. Check your connection and retry.");
        },
      });
    };

    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as
      | HTMLScriptElement
      | null;
    if (window.turnstile) {
      renderWidget();
    } else if (existing) {
      existing.addEventListener("load", renderWidget, { once: true });
      existing.addEventListener(
        "error",
        () => setError("CAPTCHA could not load. Check your connection and retry."),
        { once: true },
      );
    } else {
      const script = document.createElement("script");
      script.id = TURNSTILE_SCRIPT_ID;
      script.src = TURNSTILE_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.addEventListener("load", renderWidget, { once: true });
      script.addEventListener(
        "error",
        () => setError("CAPTCHA could not load. Check your connection and retry."),
        { once: true },
      );
      document.head.appendChild(script);
    }

    return () => {
      active = false;
      if (widgetId.current && window.turnstile) {
        window.turnstile.remove(widgetId.current);
        widgetId.current = null;
      }
    };
  }, [containerRef, siteKey]);

  function resetCaptcha() {
    setToken(null);
    setError("");
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
    }
  }

  return { enabled: Boolean(siteKey), token: token ?? undefined, error, resetCaptcha };
}
