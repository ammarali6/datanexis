import { useEffect, useRef, useState } from "react";
import type { Timeframe } from "../api/types";
import type { CanvasThemeDescriptor } from "../themes/types";
import { getTradingViewInterval, getTradingViewSymbol } from "./tradingview";

const EMBED_SCRIPT_URL =
  "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
const SCRIPT_LOAD_TIMEOUT_MS = 12_000;

type TradingViewAdvancedChartProps = {
  symbol: string;
  timeframe: Timeframe;
  canvasTheme: CanvasThemeDescriptor;
  heightPx?: number;
};

type EmbedStatus = "loading" | "ready" | "unavailable";

function getSymbolUrl(symbol: string): string {
  const ticker = symbol.split(":")[1];
  return `https://www.tradingview.com/symbols/${ticker}/?exchange=BINANCE`;
}

/**
 * One-way display integration: only the selected symbol, interval, and
 * light/dark preference are passed to TradingView. DATANEXIS candles,
 * evidence, indicators, drawings, and account data are never supplied to or
 * read from this widget.
 */
export function TradingViewAdvancedChart({
  symbol,
  timeframe,
  canvasTheme,
  heightPx,
}: TradingViewAdvancedChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [embedStatus, setEmbedStatus] = useState<EmbedStatus>("loading");
  const tradingViewSymbol = getTradingViewSymbol(symbol);
  const chartHeight = Math.max(360, heightPx ?? 500);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !tradingViewSymbol) return;

    let disposed = false;
    let loadTimer: number | undefined;
    setEmbedStatus("loading");

    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";

    const attribution = document.createElement("div");
    attribution.className = "tradingview-widget-copyright";
    const attributionLink = document.createElement("a");
    attributionLink.href = getSymbolUrl(tradingViewSymbol);
    attributionLink.target = "_blank";
    attributionLink.rel = "noopener nofollow";
    attributionLink.textContent = `${symbol} chart`;
    attribution.append(attributionLink, " by TradingView");

    const script = document.createElement("script");
    script.type = "text/javascript";
    script.async = true;
    script.src = EMBED_SCRIPT_URL;
    script.textContent = JSON.stringify({
      autosize: true,
      symbol: tradingViewSymbol,
      interval: getTradingViewInterval(timeframe),
      timezone: "Etc/UTC",
      theme: canvasTheme.colorScheme,
      style: "1",
      locale: "en",
      allow_symbol_change: false,
      hide_side_toolbar: false,
      hide_top_toolbar: false,
      withdateranges: true,
      details: false,
      calendar: false,
    });

    const markUnavailable = () => {
      if (!disposed) {
        window.clearTimeout(loadTimer);
        setEmbedStatus("unavailable");
      }
    };
    script.onload = () => {
      if (!disposed) {
        window.clearTimeout(loadTimer);
        setEmbedStatus("ready");
      }
    };
    script.onerror = markUnavailable;
    loadTimer = window.setTimeout(markUnavailable, SCRIPT_LOAD_TIMEOUT_MS);

    container.replaceChildren(widget, attribution, script);

    return () => {
      disposed = true;
      window.clearTimeout(loadTimer);
      container.replaceChildren();
    };
  }, [canvasTheme.colorScheme, symbol, timeframe, tradingViewSymbol]);

  if (!tradingViewSymbol) {
    return (
      <div className="chart-placeholder" role="status">
        TradingView exploration is available only for BTC/USDT and ETH/USDT.
      </div>
    );
  }

  return (
    <section className="tradingview-chart-stage" aria-label="TradingView chart">
      <p className="chart-boundary-note">
        TradingView chart for free exploration. Not part of the Datanexis
        evidence.
      </p>
      {embedStatus === "loading" && (
        <p className="panel-meta" role="status">
          Loading independent TradingView chart...
        </p>
      )}
      {embedStatus === "unavailable" && (
        <div className="chart-placeholder" role="alert">
          <strong>TradingView chart unavailable</strong>
          <span>
            The TradingView script could not load. Check your connection and
            try again; Datanexis evidence remains independent and available.
          </span>
        </div>
      )}
      <div
        ref={containerRef}
        className={`tradingview-widget-container${
          embedStatus === "unavailable" ? " is-unavailable" : ""
        }`}
        style={{ height: chartHeight }}
      />
    </section>
  );
}
