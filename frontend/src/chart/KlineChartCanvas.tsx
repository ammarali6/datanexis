import { useEffect, useMemo, useRef, useState } from "react";
import {
  dispose,
  init,
  registerIndicator,
  registerOverlay,
  type Chart,
  type Crosshair,
  type IndicatorFigure,
  type KLineData,
  type Period,
} from "klinecharts";
import type {
  Candle,
  IndicatorSeriesResponse,
  Timeframe,
} from "../api/types";
import { getIndicatorAdapter } from "../indicators/registry";
import type { ActiveIndicatorConfig } from "../indicators/types";
import type { LiveCandleUpdate } from "./binanceLive";

let customPrimitivesRegistered = false;

const BACKEND_SERIES_INDICATOR = "DNX_BACKEND_SERIES";

function ensureCustomPrimitivesRegistered(): void {
  if (customPrimitivesRegistered) return;
  customPrimitivesRegistered = true;

  registerOverlay({
    name: "dnLiveFormingMarker",
    totalStep: 2,
    lock: true,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (!coordinates.length) return [];
      const point = coordinates[0];
      const text =
        typeof overlay.extendData === "string"
          ? overlay.extendData
          : "LIVE FORMING (DISPLAY-ONLY)";
      return [
        {
          type: "circle",
          attrs: { x: point.x, y: point.y, r: 4 },
          styles: { style: "fill", color: "#a855f7" },
        },
        {
          type: "text",
          attrs: {
            x: point.x - 10,
            y: Math.max(18, point.y - 14),
            text,
            align: "right",
          },
          styles: {
            color: "#e9d5ff",
            backgroundColor: "rgba(88, 28, 135, 0.88)",
            borderColor: "#a855f7",
            borderSize: 1,
            borderRadius: 4,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
            size: 11,
          },
        },
      ];
    },
  });

  // Backend-driven indicator renderer: zero client calculation formulas.
  registerIndicator<
    Record<string, number | null>,
    unknown,
    Map<number, Record<string, number | null>> | undefined
  >({
    name: BACKEND_SERIES_INDICATOR,
    shortName: "Indicator",
    series: "normal",
    precision: 2,
    calc: (dataList, indicator) => {
      const lookup = indicator.extendData;
      if (!(lookup instanceof Map)) {
        return dataList.map(() => ({}));
      }
      return dataList.map((bar) => lookup.get(bar.timestamp) ?? {});
    },
    shouldUpdate: (prev, current) => ({
      calc:
        prev.extendData !== current.extendData ||
        prev.figures.length !== current.figures.length,
      draw: true,
    }),
  });
}

const PERIOD_MAP: Record<Timeframe, Period> = {
  "5m": { type: "minute", span: 5 },
  "15m": { type: "minute", span: 15 },
  "1h": { type: "hour", span: 1 },
  "4h": { type: "hour", span: 4 },
  "1d": { type: "day", span: 1 },
};

export type OhlcvHoverSnapshot = {
  timestampUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isLiveForming: boolean;
};

type KlineChartCanvasProps = {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  liveBar: LiveCandleUpdate | null;
  liveActive: boolean;
  asOfUtc: string;
  activeIndicators: ActiveIndicatorConfig[];
  indicatorSeries: IndicatorSeriesResponse | null;
};

function fmtPrice(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtVolume(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function KlineChartCanvas({
  symbol,
  timeframe,
  candles,
  liveBar,
  liveActive,
  asOfUtc,
  activeIndicators,
  indicatorSeries,
}: KlineChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const subscribeCallbackRef = useRef<((data: KLineData) => void) | null>(null);
  const candlesRef = useRef<KLineData[]>([]);
  const [hovered, setHovered] = useState<OhlcvHoverSnapshot | null>(null);

  const klineBars = useMemo<KLineData[]>(
    () =>
      candles.map((c) => ({
        timestamp: Date.parse(c.timestamp),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
    [candles],
  );

  candlesRef.current = klineBars;
  const lastClosedTimestamp = useMemo(
    () => (klineBars.length > 0 ? klineBars[klineBars.length - 1].timestamp : 0),
    [klineBars],
  );

  // Initialize chart instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    ensureCustomPrimitivesRegistered();

    const chart = init(el, {
      timezone: "UTC",
      locale: "en-US",
      zoomAnchor: "cursor",
    });
    if (!chart) return;
    chartRef.current = chart;

    chart.setTimezone("UTC");
    chart.setStyles({
      grid: {
        show: true,
        horizontal: {
          show: true,
          color: "rgba(148, 163, 184, 0.12)",
          size: 1,
          style: "dashed",
        },
        vertical: {
          show: true,
          color: "rgba(148, 163, 184, 0.08)",
          size: 1,
          style: "dashed",
        },
      },
      candle: {
        type: "candle_solid",
        bar: {
          upColor: "#22c55e",
          downColor: "#ef4444",
          noChangeColor: "#94a3b8",
          upBorderColor: "#22c55e",
          downBorderColor: "#ef4444",
          noChangeBorderColor: "#94a3b8",
          upWickColor: "#22c55e",
          downWickColor: "#ef4444",
          noChangeWickColor: "#94a3b8",
        },
        tooltip: {
          showRule: "none",
        },
      },
      xAxis: {
        show: true,
        axisLine: { color: "#263348" },
        tickLine: { color: "#263348" },
        tickText: { color: "#9aa9bf" },
      },
      yAxis: {
        show: true,
        axisLine: { color: "#263348" },
        tickLine: { color: "#263348" },
        tickText: { color: "#9aa9bf" },
      },
      crosshair: {
        show: true,
        horizontal: {
          line: { color: "#64748b", style: "dashed" },
          text: { backgroundColor: "#1e293b", color: "#f8fafc" },
        },
        vertical: {
          line: { color: "#64748b", style: "dashed" },
          text: { backgroundColor: "#1e293b", color: "#f8fafc" },
        },
      },
      separator: {
        color: "#263348",
      },
    });

    chart.setDataLoader({
      getBars: ({ type, callback }) => {
        if (type === "init") {
          callback(candlesRef.current, { backward: false, forward: false });
        } else {
          callback([], false);
        }
      },
      subscribeBar: ({ callback }) => {
        subscribeCallbackRef.current = callback;
      },
      unsubscribeBar: () => {
        subscribeCallbackRef.current = null;
      },
    });

    const onCrosshair = (raw?: unknown) => {
      const ch = raw as Crosshair | undefined;
      if (!ch || ch.x === undefined) {
        setHovered(null);
        return;
      }
      let d = ch.kLineData;
      if (!d) {
        const converted = chart.convertFromPixel(
          [{ x: ch.x, y: ch.y ?? 0 }],
          { paneId: ch.paneId ?? "candle_pane" },
        );
        const point = Array.isArray(converted) ? converted[0] : converted;
        const ts = point?.timestamp;
        if (typeof ts === "number") {
          const dataList = chart.getDataList();
          d =
            dataList.find((bar) => bar.timestamp === ts) ??
            candlesRef.current.find((bar) => bar.timestamp === ts);
        }
      }
      if (!d) {
        setHovered(null);
        return;
      }
      const isLiveForming = Boolean(d.isLiveForming);
      setHovered({
        timestampUtc: new Date(d.timestamp).toISOString(),
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
        volume: d.volume ?? 0,
        isLiveForming,
      });
    };

    chart.subscribeAction("onCrosshairChange", onCrosshair);

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.unsubscribeAction("onCrosshairChange", onCrosshair);
      subscribeCallbackRef.current = null;
      chartRef.current = null;
      dispose(el);
    };
  }, []);

  // Reload closed historical bars when symbol, timeframe, or candles change
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setSymbol({
      ticker: symbol,
      pricePrecision: 2,
      volumePrecision: 2,
    });
    chart.setPeriod(PERIOD_MAP[timeframe]);
    chart.resetData();
    chart.removeOverlay({ groupId: "dn-live-marker" });
  }, [symbol, timeframe, klineBars]);

  // Synchronize backend-computed indicator series onto overlay or sub-panes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    // Clear previously rendered backend indicator instances so pane/visibility changes stay exact
    const existing = chart.getIndicators({ name: BACKEND_SERIES_INDICATOR });
    for (const item of existing) {
      chart.removeIndicator({ id: item.id, paneId: item.paneId });
    }

    if (!indicatorSeries || activeIndicators.length === 0) {
      return;
    }

    const seriesByInstance = new Map(
      indicatorSeries.series.map((s) => [s.instance_id, s]),
    );

    for (const config of activeIndicators) {
      const seriesItem = seriesByInstance.get(config.instance_id);
      if (!seriesItem || seriesItem.outputs.length === 0) continue;

      const adapter = getIndicatorAdapter(config.id);
      const lookup = new Map<number, Record<string, number | null>>();

      for (const output of seriesItem.outputs) {
        for (const pt of output.points) {
          const ts = Date.parse(pt.timestamp);
          if (Number.isNaN(ts)) continue;
          let row = lookup.get(ts);
          if (!row) {
            row = {};
            lookup.set(ts, row);
          }
          row[output.output_id] = pt.value;
        }
      }

      const figures: IndicatorFigure<unknown>[] =
        seriesItem.outputs.map((output) => {
          const outStyle = adapter?.outputs[output.output_id];
          const color = outStyle?.color ?? "#60a5fa";
          const isBar = outStyle?.render === "histogram";
          return {
            key: output.output_id,
            title: `${output.output_id}: `,
            type: isBar ? "bar" : "line",
            baseValue: outStyle?.baseValue,
            styles: ({ data }) => {
              if (isBar) {
                const row = data.current as
                  | Record<string, number | null>
                  | null
                  | undefined;
                const val = row?.[output.output_id];
                const barColor =
                  typeof val === "number" && val < 0 ? "#ef4444" : color;
                return { style: "fill", color: barColor };
              }
              return {
                style: "solid",
                color,
                size: outStyle?.lineWidth ?? 1.5,
              };
            },
          };
        });

      const paneId =
        config.placement === "overlay"
          ? "candle_pane"
          : `dnx-pane-${config.instance_id}`;

      chart.createIndicator(
        {
          id: config.instance_id,
          name: BACKEND_SERIES_INDICATOR,
          paneId,
          shortName: adapter ? adapter.formatSummary(config) : config.id,
          series: config.placement === "overlay" ? "price" : "normal",
          precision: adapter?.precision ?? 2,
          shouldFormatBigNumber: adapter?.shouldFormatBigNumber ?? false,
          minValue: adapter?.minValue ?? null,
          maxValue: adapter?.maxValue ?? null,
          visible: config.visible,
          figures,
          extendData: lookup,
        },
        config.placement === "overlay",
      );
    }
  }, [activeIndicators, indicatorSeries, klineBars]);

  // Apply display-only live forming candle without mutating historical closed candles
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "dn-live-marker" });

    if (!liveActive || !liveBar) {
      return;
    }

    if (liveBar.timestamp < lastClosedTimestamp) {
      return;
    }

    const cb = subscribeCallbackRef.current;
    if (cb) {
      cb({
        timestamp: liveBar.timestamp,
        open: liveBar.open,
        high: liveBar.high,
        low: liveBar.low,
        close: liveBar.close,
        volume: liveBar.volume,
        isLiveForming: true,
      });
    }

    chart.createOverlay({
      name: "dnLiveFormingMarker",
      groupId: "dn-live-marker",
      lock: true,
      points: [{ timestamp: liveBar.timestamp, value: liveBar.close }],
      extendData: liveBar.isClosed
        ? "LIVE CLOSED BAR (UNVERIFIED BY BACKEND)"
        : "LIVE FORMING (DISPLAY-ONLY)",
    });
  }, [liveActive, liveBar, lastClosedTimestamp]);

  const fallbackLatest = useMemo<OhlcvHoverSnapshot | null>(() => {
    if (liveActive && liveBar && liveBar.timestamp >= lastClosedTimestamp) {
      return {
        timestampUtc: new Date(liveBar.timestamp).toISOString(),
        open: liveBar.open,
        high: liveBar.high,
        low: liveBar.low,
        close: liveBar.close,
        volume: liveBar.volume,
        isLiveForming: true,
      };
    }
    const last = candles[candles.length - 1];
    if (!last) return null;
    return {
      timestampUtc: last.timestamp,
      open: last.open,
      high: last.high,
      low: last.low,
      close: last.close,
      volume: last.volume,
      isLiveForming: false,
    };
  }, [candles, lastClosedTimestamp, liveActive, liveBar]);

  const activeHud = hovered ?? fallbackLatest;

  return (
    <div className="chart-stage">
      <div className="chart-hud" aria-label="OHLCV readout">
        <div className="chart-hud-values">
          <span className="hud-symbol">
            {symbol} · {timeframe} (UTC)
          </span>
          {activeHud ? (
            <>
              <span>T {activeHud.timestampUtc}</span>
              <span>O {fmtPrice(activeHud.open)}</span>
              <span>H {fmtPrice(activeHud.high)}</span>
              <span>L {fmtPrice(activeHud.low)}</span>
              <span>C {fmtPrice(activeHud.close)}</span>
              <span>V {fmtVolume(activeHud.volume)}</span>
              {activeHud.isLiveForming && (
                <span className="hud-live-pill">LIVE DISPLAY-ONLY</span>
              )}
            </>
          ) : (
            <span>No bar selected</span>
          )}
        </div>
        <div className="chart-nav-actions">
          <button
            type="button"
            className="mini-btn"
            aria-label="Zoom in chart"
            onClick={() => chartRef.current?.zoomAtCoordinate(1.15)}
          >
            +
          </button>
          <button
            type="button"
            className="mini-btn"
            aria-label="Zoom out chart"
            onClick={() => chartRef.current?.zoomAtCoordinate(0.85)}
          >
            −
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => chartRef.current?.scrollToRealTime(150)}
          >
            Reset view
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="kline-canvas"
        role="img"
        aria-label={`${symbol} ${timeframe} candlestick chart as of ${asOfUtc} UTC`}
      />

      <p className="chart-boundary-note">
        Closed historical bars come from the DATANEXIS backend (`GET /candles`,
        as-of {asOfUtc} UTC). Optional Binance Spot live updates are
        display-only and never alter historical candles, indicators, zones,
        analogs, or model predictions.
      </p>
    </div>
  );
}
