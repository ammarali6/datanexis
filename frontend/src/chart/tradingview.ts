import type { Timeframe } from "../api/types";

export const TRADINGVIEW_EMBED_SCRIPT_URL =
  "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";

export const TRADINGVIEW_BOUNDARY_LABEL =
  "TradingView chart for free exploration. Not part of the Datanexis evidence.";

export const TRADINGVIEW_SCRIPT_TIMEOUT_MS = 12_000;

export const TRADINGVIEW_PARKING_ATTR = "data-datanexis-tv-parking";

const symbols = {
  "BTC/USDT": "BINANCE:BTCUSDT",
  "ETH/USDT": "BINANCE:ETHUSDT",
} as const;

const intervals: Record<Timeframe, string> = {
  "5m": "5",
  "15m": "15",
  "1h": "60",
  "4h": "240",
  "1d": "D",
};

export type TradingViewWidgetConfig = {
  autosize: true;
  symbol: string;
  interval: string;
  timezone: "Etc/UTC";
  theme: "light" | "dark";
  style: "1";
  locale: "en";
  allow_symbol_change: false;
  hide_side_toolbar: false;
  hide_top_toolbar: false;
  withdateranges: true;
  details: false;
  calendar: false;
};

export type TradingViewEmbedStatus = "loading" | "ready" | "unavailable";

export type TradingViewMountInstance = {
  /** Attaches the embed subtree into the visible chart host container. */
  attach: () => void;
  /**
   * Moves an in-flight embed subtree intact into a connected hidden staging
   * node so a still-evaluating external async script never sees a null or
   * disconnected parentNode.
   */
  park: () => void;
  /** Clears load/error listeners without removing an already-ready chart. */
  clearScriptHandlers: () => void;
  /**
   * Permanently removes the embed subtree and clears its children. Only call
   * after the external script has definitively settled (onload/onerror).
   */
  destroy: () => void;
};

export type TradingViewEmbedHost = {
  isOnline: () => boolean;
  createMount: (params: {
    symbol: string;
    symbolUrl: string;
    scriptUrl: string;
    configJson: string;
    onLoad: () => void;
    onError: () => void;
  }) => TradingViewMountInstance;
  setTimeout: (callback: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
};

export function getTradingViewSymbol(symbol: string): string | null {
  return symbols[symbol as keyof typeof symbols] ?? null;
}

export function getTradingViewInterval(timeframe: Timeframe): string {
  return intervals[timeframe];
}

export function getTradingViewSymbolUrl(tradingViewSymbol: string): string {
  const ticker = tradingViewSymbol.split(":")[1] ?? tradingViewSymbol;
  return `https://www.tradingview.com/symbols/${encodeURIComponent(ticker)}/?exchange=BINANCE`;
}

/**
 * Builds the strictly isolated TradingView Advanced Chart embed payload.
 * Only selected symbol, mapped timeframe interval, and light/dark theme enter
 * from DATANEXIS state.
 */
export function buildTradingViewWidgetConfig(
  symbol: string,
  timeframe: Timeframe,
  colorScheme: "light" | "dark",
): TradingViewWidgetConfig | null {
  const tradingViewSymbol = getTradingViewSymbol(symbol);
  if (!tradingViewSymbol) return null;

  return {
    autosize: true,
    symbol: tradingViewSymbol,
    interval: getTradingViewInterval(timeframe),
    timezone: "Etc/UTC",
    theme: colorScheme,
    style: "1",
    locale: "en",
    allow_symbol_change: false,
    hide_side_toolbar: false,
    hide_top_toolbar: false,
    withdateranges: true,
    details: false,
    calendar: false,
  };
}

function getOrCreateParkingRoot(doc: Document): HTMLDivElement | null {
  const body = doc.body;
  if (!body) return null;

  const existing = body.querySelector<HTMLDivElement>(
    `div[${TRADINGVIEW_PARKING_ATTR}="true"]`,
  );
  if (existing) return existing;

  const parking = doc.createElement("div");
  parking.setAttribute(TRADINGVIEW_PARKING_ATTR, "true");
  parking.setAttribute("aria-hidden", "true");
  parking.style.position = "fixed";
  parking.style.width = "0";
  parking.style.height = "0";
  parking.style.overflow = "hidden";
  parking.style.visibility = "hidden";
  parking.style.pointerEvents = "none";
  body.appendChild(parking);
  return parking;
}

function pruneParkingRootIfEmpty(doc: Document): void {
  const body = doc.body;
  if (!body) return;
  const parking = body.querySelector<HTMLDivElement>(
    `div[${TRADINGVIEW_PARKING_ATTR}="true"]`,
  );
  if (parking && parking.childNodes.length === 0) {
    parking.remove();
  }
}

export function createBrowserTradingViewHost(
  container: HTMLElement,
): TradingViewEmbedHost {
  const doc = container.ownerDocument;

  return {
    isOnline: () =>
      typeof navigator === "undefined" || navigator.onLine !== false,
    createMount: ({
      symbol,
      symbolUrl,
      scriptUrl,
      configJson,
      onLoad,
      onError,
    }) => {
      const mountRoot = doc.createElement("div");
      mountRoot.className = "tradingview-widget-container";

      const widget = doc.createElement("div");
      widget.className = "tradingview-widget-container__widget";

      const attribution = doc.createElement("div");
      attribution.className = "tradingview-widget-copyright";
      const attributionLink = doc.createElement("a");
      attributionLink.href = symbolUrl;
      attributionLink.target = "_blank";
      attributionLink.rel = "noopener noreferrer nofollow";
      attributionLink.textContent = `${symbol} chart`;
      attribution.append(attributionLink, " by TradingView");

      const script = doc.createElement("script");
      script.type = "text/javascript";
      script.async = true;
      script.src = scriptUrl;
      script.textContent = configJson;
      script.onload = () => onLoad();
      script.onerror = () => onError();

      mountRoot.append(widget, attribution, script);

      return {
        attach: () => {
          container.appendChild(mountRoot);
        },
        park: () => {
          const parking = getOrCreateParkingRoot(doc);
          if (parking) {
            // Moves mountRoot intact (keeping widget + script attached to a
            // connected parentNode) out of the visible host container.
            parking.appendChild(mountRoot);
          }
        },
        clearScriptHandlers: () => {
          script.onload = null;
          script.onerror = null;
        },
        destroy: () => {
          script.onload = null;
          script.onerror = null;
          mountRoot.replaceChildren();
          mountRoot.remove();
          pruneParkingRootIfEmpty(doc);
        },
      };
    },
    setTimeout: (callback, ms) => window.setTimeout(callback, ms),
    clearTimeout: (id) => window.clearTimeout(id),
  };
}

/**
 * Mounts an isolated TradingView embed instance with race-safe settlement and
 * connected-parking disposal:
 * - While the external async script is still in flight (`!scriptSettled`),
 *   timeout or component dispose parks `mountRoot` intact inside a connected
 *   hidden staging node rather than detaching the script from its parent.
 * - When the external script actually finishes (`onload` or `onerror`), a
 *   parked mount is destroyed cleanly without updating UI state.
 * - If the script already settled before unmount/re-render, `dispose()`
 *   destroys `mountRoot` immediately without clobbering any newer mount.
 */
export function mountTradingViewEmbed(params: {
  symbol: string;
  timeframe: Timeframe;
  colorScheme: "light" | "dark";
  host: TradingViewEmbedHost;
  onStatusChange: (status: TradingViewEmbedStatus) => void;
  timeoutMs?: number;
}): () => void {
  const {
    symbol,
    timeframe,
    colorScheme,
    host,
    onStatusChange,
    timeoutMs = TRADINGVIEW_SCRIPT_TIMEOUT_MS,
  } = params;

  const tradingViewSymbol = getTradingViewSymbol(symbol);
  const config = buildTradingViewWidgetConfig(symbol, timeframe, colorScheme);
  if (!tradingViewSymbol || !config) {
    return () => {};
  }

  if (!host.isOnline()) {
    onStatusChange("unavailable");
    return () => {};
  }

  let uiDisposed = false;
  let uiSettled = false;
  let scriptSettled = false;
  let parked = false;
  let destroyed = false;
  let loadTimer: number | undefined;

  const clearTimer = () => {
    if (loadTimer !== undefined) {
      host.clearTimeout(loadTimer);
      loadTimer = undefined;
    }
  };

  const destroyOnce = () => {
    if (destroyed) return;
    destroyed = true;
    clearTimer();
    mount.destroy();
  };

  const parkWhileInFlight = () => {
    if (parked || destroyed) return;
    parked = true;
    clearTimer();
    mount.park();
  };

  onStatusChange("loading");

  const mount = host.createMount({
    symbol,
    symbolUrl: getTradingViewSymbolUrl(tradingViewSymbol),
    scriptUrl: TRADINGVIEW_EMBED_SCRIPT_URL,
    configJson: JSON.stringify(config),
    onLoad: () => {
      if (scriptSettled) return;
      scriptSettled = true;
      clearTimer();

      if (uiDisposed || uiSettled) {
        // Script finished after unmount or timeout; now safe to destroy the
        // parked mount without touching UI state.
        destroyOnce();
        return;
      }

      uiSettled = true;
      mount.clearScriptHandlers();
      onStatusChange("ready");
    },
    onError: () => {
      if (scriptSettled) return;
      scriptSettled = true;
      clearTimer();

      if (uiDisposed || uiSettled) {
        destroyOnce();
        return;
      }

      uiSettled = true;
      destroyOnce();
      onStatusChange("unavailable");
    },
  });

  const handleTimeout = () => {
    if (uiDisposed || uiSettled) return;
    uiSettled = true;
    clearTimer();

    if (scriptSettled) {
      destroyOnce();
    } else {
      // Keep the pending script and its parent connected in the hidden staging
      // node until actual load/error so late evaluation cannot hit a null parent.
      parkWhileInFlight();
    }
    onStatusChange("unavailable");
  };

  loadTimer = host.setTimeout(handleTimeout, timeoutMs);
  mount.attach();

  return () => {
    if (uiDisposed) return;
    uiDisposed = true;
    uiSettled = true;
    clearTimer();

    if (scriptSettled) {
      destroyOnce();
    } else {
      parkWhileInFlight();
    }
  };
}
