import { useLayoutEffect, useRef, useState } from "react";
import type { Timeframe } from "../api/types";
import type { CanvasThemeDescriptor } from "../themes/types";
import {
  createBrowserTradingViewHost,
  getTradingViewSymbol,
  mountTradingViewEmbed,
  TRADINGVIEW_BOUNDARY_LABEL,
  type TradingViewEmbedStatus,
} from "./tradingview";

type TradingViewAdvancedChartProps = {
  symbol: string;
  timeframe: Timeframe;
  canvasTheme: CanvasThemeDescriptor;
  heightPx?: number;
};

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
  const [embedStatus, setEmbedStatus] =
    useState<TradingViewEmbedStatus>("loading");
  const [reloadSeq, setReloadSeq] = useState(0);
  const tradingViewSymbol = getTradingViewSymbol(symbol);
  const chartHeight = Math.max(360, heightPx ?? 500);

  // Cleanup must park an in-flight script before React removes this host from
  // the DOM. A passive useEffect cleanup can run after the parent is detached.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !tradingViewSymbol) return;

    return mountTradingViewEmbed({
      symbol,
      timeframe,
      colorScheme: canvasTheme.colorScheme,
      host: createBrowserTradingViewHost(container),
      onStatusChange: setEmbedStatus,
    });
  }, [canvasTheme.colorScheme, symbol, timeframe, tradingViewSymbol, reloadSeq]);

  if (!tradingViewSymbol) {
    return (
      <section className="tradingview-chart-stage" aria-label="TradingView chart">
        <p className="chart-boundary-note">{TRADINGVIEW_BOUNDARY_LABEL}</p>
        <div className="chart-placeholder" role="status">
          TradingView exploration is available only for BTC/USDT and ETH/USDT.
        </div>
      </section>
    );
  }

  return (
    <section className="tradingview-chart-stage" aria-label="TradingView chart">
      <p className="chart-boundary-note">{TRADINGVIEW_BOUNDARY_LABEL}</p>
      {embedStatus === "loading" && (
        <p className="panel-meta" role="status">
          Loading independent TradingView chart...
        </p>
      )}
      {embedStatus === "unavailable" && (
        <div className="chart-placeholder" role="alert">
          <div className="chart-summary-box">
            <strong>TradingView chart unavailable</strong>
            <span className="panel-meta">
              The external TradingView widget script could not load (offline or
              blocked). Datanexis historical candles and evidence remain
              independent and available on the Datanexis chart tab.
            </span>
            <div>
              <button
                type="button"
                className="mini-btn"
                onClick={() => setReloadSeq((n) => n + 1)}
              >
                Retry TradingView widget
              </button>
            </div>
          </div>
        </div>
      )}
      <div
        ref={containerRef}
        className={`tradingview-widget-host${
          embedStatus === "unavailable" ? " is-unavailable" : ""
        }`}
        style={{ height: chartHeight }}
      />
    </section>
  );
}
