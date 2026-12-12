import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  dispose,
  init,
  registerIndicator,
  registerOverlay,
  type Chart,
  type Crosshair,
  type IndicatorFigure,
  type KLineData,
  type OverlayCreate,
  type Period,
} from "klinecharts";
import type {
  Candle,
  IndicatorSeriesResponse,
  Timeframe,
  Zone,
} from "../api/types";
import {
  computePositionGeometry,
  formatAnchorPrice,
  formatRewardToRisk,
  formatSignedDelta,
  type PositionDirection,
  type PositionDrawingToolName,
} from "../drawings/geometry";
import {
  type ActiveDrawingTool,
  DRAWING_TOOLS,
  type DrawingPoint,
  type DrawingRecord,
  type DrawingToolName,
} from "../drawings/types";
import { getIndicatorAdapter } from "../indicators/registry";
import type { ActiveIndicatorConfig } from "../indicators/types";
import {
  type CandlePresetDescriptor,
  type CanvasThemeDescriptor,
  resolveCandleColors,
} from "../themes/types";
import {
  type BackendIndicatorLookup,
  buildBackendIndicatorLookup,
  resolveBackendIndicatorCalc,
} from "./indicatorLookup";
import type { LiveCandleUpdate } from "./binanceLive";
import {
  CANDLE_Y_AXIS_GAP,
  CHART_BAR_SPACE_LIMIT,
  clampZoomStep,
  computeFitAllViewport,
  computeRecentViewport,
} from "./viewport";

let customPrimitivesRegistered = false;

const BACKEND_SERIES_INDICATOR = "DNX_BACKEND_SERIES";
const USER_DRAWING_GROUP = "dn-user-drawings";

const TIMEFRAME_MS: Record<Timeframe, number> = {
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
};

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

  registerOverlay({
    name: "dnRectangle",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates }) => {
      if (coordinates.length < 2) return [];
      const x = Math.min(coordinates[0].x, coordinates[1].x);
      const y = Math.min(coordinates[0].y, coordinates[1].y);
      const width = Math.abs(coordinates[1].x - coordinates[0].x);
      const height = Math.abs(coordinates[1].y - coordinates[0].y);
      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: { style: "stroke_fill" },
        },
      ];
    },
  });

  registerOverlay({
    name: "dnMeasure",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const pts = overlay.points ?? [];
      const p0 = Number(pts[0]?.value);
      const p1 = Number(pts[1]?.value);
      const t0 = Number(pts[0]?.timestamp);
      const t1 = Number(pts[1]?.timestamp);
      const tfMs =
        typeof overlay.extendData === "number" && overlay.extendData > 0
          ? overlay.extendData
          : 3600000;
      const delta = Number.isFinite(p0) && Number.isFinite(p1) ? p1 - p0 : 0;
      const pct =
        Number.isFinite(p0) && p0 !== 0 ? (delta / p0) * 100 : 0;
      const bars =
        Number.isFinite(t0) && Number.isFinite(t1)
          ? Math.round(Math.abs(t1 - t0) / tfMs)
          : 0;

      const x = Math.min(coordinates[0].x, coordinates[1].x);
      const y = Math.min(coordinates[0].y, coordinates[1].y);
      const width = Math.abs(coordinates[1].x - coordinates[0].x);
      const height = Math.abs(coordinates[1].y - coordinates[0].y);
      const midX = (coordinates[0].x + coordinates[1].x) / 2;
      const midY = Math.max(20, Math.min(coordinates[0].y, coordinates[1].y) - 10);
      const sign = delta >= 0 ? "+" : "";
      const label = `${sign}${delta.toFixed(2)} (${sign}${pct.toFixed(2)}%) · ${bars} bars`;

      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: "rgba(59, 130, 246, 0.14)",
            borderColor: "#3b82f6",
            borderSize: 1,
            borderStyle: "dashed",
          },
        },
        {
          type: "line",
          attrs: { coordinates },
        },
        {
          type: "text",
          attrs: { x: midX, y: midY, text: label, align: "center" },
          styles: {
            color: "#f8fafc",
            backgroundColor: "rgba(15, 23, 42, 0.9)",
            borderColor: "#3b82f6",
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

  const registerPositionAnnotationOverlay = (
    name: PositionDrawingToolName,
    direction: PositionDirection,
  ) => {
    const dirLabel = direction === "long" ? "LONG" : "SHORT";
    const accentColor = direction === "long" ? "#22c55e" : "#ef4444";

    registerOverlay({
      name,
      totalStep: 4,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ coordinates, overlay }) => {
        if (coordinates.length === 0) return [];
        const pts = overlay.points ?? [];
        const pEntry = Number(pts[0]?.value);
        const pStop = Number(pts[1]?.value);
        const pTarget = Number(pts[2]?.value);

        if (coordinates.length === 1) {
          const c0 = coordinates[0];
          const entryText = Number.isFinite(pEntry)
            ? `${dirLabel} ENTRY ${formatAnchorPrice(pEntry)}`
            : `${dirLabel} ENTRY`;
          return [
            {
              type: "line",
              attrs: {
                coordinates: [
                  { x: c0.x, y: c0.y },
                  { x: c0.x + 96, y: c0.y },
                ],
              },
              styles: { style: "solid", color: accentColor, size: 2 },
            },
            {
              type: "text",
              attrs: { x: c0.x + 4, y: Math.max(18, c0.y - 8), text: entryText },
              styles: {
                color: "#f8fafc",
                backgroundColor: "rgba(15, 23, 42, 0.9)",
                borderColor: accentColor,
                borderSize: 1,
                borderRadius: 4,
                paddingLeft: 5,
                paddingRight: 5,
                paddingTop: 2,
                paddingBottom: 2,
                size: 11,
              },
            },
          ];
        }

        if (coordinates.length === 2) {
          const xMin = Math.min(coordinates[0].x, coordinates[1].x);
          const boxWidth = Math.max(96, Math.abs(coordinates[1].x - coordinates[0].x));
          const yEntry = coordinates[0].y;
          const yStop = coordinates[1].y;
          const stopDelta =
            Number.isFinite(pEntry) && Number.isFinite(pStop)
              ? pStop - pEntry
              : null;
          const stopText =
            Number.isFinite(pStop) && stopDelta !== null
              ? `STOP ${formatAnchorPrice(pStop)} (${formatSignedDelta(stopDelta)})`
              : "STOP";
          return [
            {
              type: "rect",
              attrs: {
                x: xMin,
                y: Math.min(yEntry, yStop),
                width: boxWidth,
                height: Math.max(1, Math.abs(yStop - yEntry)),
              },
              styles: {
                style: "stroke_fill",
                color: "rgba(239, 68, 68, 0.14)",
                borderColor: "#ef4444",
                borderSize: 1,
                borderStyle: "dashed",
              },
            },
            {
              type: "line",
              attrs: {
                coordinates: [
                  { x: xMin, y: yEntry },
                  { x: xMin + boxWidth, y: yEntry },
                ],
              },
              styles: { style: "solid", color: "#e2e8f0", size: 2 },
            },
            {
              type: "text",
              attrs: { x: xMin + 4, y: yStop, text: stopText },
              styles: {
                color: "#fecaca",
                backgroundColor: "rgba(15, 23, 42, 0.9)",
                borderColor: "#ef4444",
                borderSize: 1,
                borderRadius: 4,
                paddingLeft: 5,
                paddingRight: 5,
                paddingTop: 2,
                paddingBottom: 2,
                size: 10,
              },
            },
          ];
        }

        const xMin = Math.min(
          coordinates[0].x,
          coordinates[1].x,
          coordinates[2].x,
        );
        const xMax = Math.max(
          coordinates[0].x,
          coordinates[1].x,
          coordinates[2].x,
        );
        const boxWidth = Math.max(110, xMax - xMin);
        const xRight = xMin + boxWidth;
        const yEntry = coordinates[0].y;
        const yStop = coordinates[1].y;
        const yTarget = coordinates[2].y;
        const topY = Math.max(18, Math.min(yEntry, yStop, yTarget) - 10);

        const geometry = computePositionGeometry(
          direction,
          pEntry,
          pStop,
          pTarget,
        );

        const headerText = geometry
          ? `${dirLabel} · R:R ${formatRewardToRisk(geometry.rewardToRiskRatio)}${
              geometry.isValidGeometry ? "" : " (check anchors)"
            }`
          : `${dirLabel} · R:R N/A`;

        const targetText =
          geometry && geometry.targetDistancePct !== null
            ? `TARGET ${formatAnchorPrice(geometry.target)} (${formatSignedDelta(
                geometry.target - geometry.entry,
              )} / ${geometry.targetDistancePct >= 0 ? "+" : ""}${geometry.targetDistancePct.toFixed(2)}%)`
            : "TARGET";

        const entryText = geometry
          ? `ENTRY ${formatAnchorPrice(geometry.entry)}`
          : "ENTRY";

        const stopText =
          geometry && geometry.stopDistancePct !== null
            ? `STOP ${formatAnchorPrice(geometry.stop)} (${formatSignedDelta(
                geometry.stop - geometry.entry,
              )} / ${geometry.stopDistancePct >= 0 ? "-" : "+"}${Math.abs(geometry.stopDistancePct).toFixed(2)}%)`
            : "STOP";

        return [
          {
            type: "rect",
            attrs: {
              x: xMin,
              y: Math.min(yEntry, yTarget),
              width: boxWidth,
              height: Math.max(1, Math.abs(yTarget - yEntry)),
            },
            styles: {
              style: "stroke_fill",
              color: "rgba(34, 197, 94, 0.14)",
              borderColor: "#22c55e",
              borderSize: 1,
              borderStyle: "solid",
            },
          },
          {
            type: "rect",
            attrs: {
              x: xMin,
              y: Math.min(yEntry, yStop),
              width: boxWidth,
              height: Math.max(1, Math.abs(yStop - yEntry)),
            },
            styles: {
              style: "stroke_fill",
              color: "rgba(239, 68, 68, 0.14)",
              borderColor: "#ef4444",
              borderSize: 1,
              borderStyle: "dashed",
            },
          },
          {
            type: "line",
            attrs: {
              coordinates: [
                { x: xMin, y: yEntry },
                { x: xRight, y: yEntry },
              ],
            },
            styles: { style: "solid", color: accentColor, size: 2 },
          },
          {
            type: "text",
            attrs: {
              x: xMin + boxWidth / 2,
              y: topY,
              text: headerText,
              align: "center",
            },
            styles: {
              color: "#f8fafc",
              backgroundColor: "rgba(15, 23, 42, 0.92)",
              borderColor: accentColor,
              borderSize: 1,
              borderRadius: 4,
              paddingLeft: 6,
              paddingRight: 6,
              paddingTop: 3,
              paddingBottom: 3,
              size: 11,
            },
          },
          {
            type: "text",
            attrs: { x: xMin + 6, y: yTarget, text: targetText },
            styles: {
              color: "#bbf7d0",
              backgroundColor: "rgba(15, 23, 42, 0.88)",
              borderColor: "#22c55e",
              borderSize: 1,
              borderRadius: 4,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              size: 10,
            },
          },
          {
            type: "text",
            attrs: { x: xMin + 6, y: yEntry, text: entryText },
            styles: {
              color: "#f8fafc",
              backgroundColor: "rgba(15, 23, 42, 0.88)",
              borderColor: "#94a3b8",
              borderSize: 1,
              borderRadius: 4,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              size: 10,
            },
          },
          {
            type: "text",
            attrs: { x: xMin + 6, y: yStop, text: stopText },
            styles: {
              color: "#fecaca",
              backgroundColor: "rgba(15, 23, 42, 0.88)",
              borderColor: "#ef4444",
              borderSize: 1,
              borderRadius: 4,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              size: 10,
            },
          },
        ];
      },
    });
  };

  registerPositionAnnotationOverlay("dnLongPosition", "long");
  registerPositionAnnotationOverlay("dnShortPosition", "short");

  registerOverlay({
    name: "dnZoneBand",
    totalStep: 3,
    lock: true,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const yTop = Math.min(coordinates[0].y, coordinates[1].y);
      const yBottom = Math.max(coordinates[0].y, coordinates[1].y);
      const height = Math.max(2, yBottom - yTop);
      const meta = overlay.extendData as
        | { type?: string; touchCount?: number }
        | undefined;
      const isSupport = meta?.type === "support";
      const color = isSupport ? "#22c55e" : "#ef4444";
      const fill = isSupport
        ? "rgba(34, 197, 94, 0.10)"
        : "rgba(239, 68, 68, 0.10)";
      const label = `${(meta?.type ?? "zone").toUpperCase()} (${meta?.touchCount ?? 0} touches)`;
      return [
        {
          type: "rect",
          attrs: { x: 0, y: yTop, width: bounding.width, height },
          styles: {
            style: "stroke_fill",
            color: fill,
            borderColor: color,
            borderSize: 1,
            borderStyle: "dashed",
          },
          ignoreEvent: true,
        },
        {
          type: "text",
          attrs: { x: 8, y: yTop + 13, text: label },
          styles: { color, size: 10 },
          ignoreEvent: true,
        },
      ];
    },
  });

  // Backend-driven indicator renderer: zero client calculation formulas.
  registerIndicator<
    Record<string, number | null>,
    unknown,
    BackendIndicatorLookup | undefined
  >({
    name: BACKEND_SERIES_INDICATOR,
    shortName: "Indicator",
    series: "normal",
    precision: 2,
    calc: (dataList, indicator) =>
      resolveBackendIndicatorCalc(dataList, indicator.extendData),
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
  activeTool: ActiveDrawingTool;
  onCancelDrawingTool?: () => void;
  magnet: boolean;
  drawings: DrawingRecord[];
  onDrawingCreated: (drawing: DrawingRecord) => void;
  onDrawingMoved: (id: string, points: DrawingPoint[]) => void;
  onSelectDrawing: (id: string | null) => void;
  canvasTheme: CanvasThemeDescriptor;
  candlePreset: CandlePresetDescriptor;
  zones: Zone[];
  showZones: boolean;
  canvasHeightPx?: number;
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

function buildOverlayStyles(drawing: Pick<DrawingRecord, "color" | "lineWidth" | "lineStyle">) {
  const fillAlpha = `${drawing.color}24`;
  return {
    line: {
      color: drawing.color,
      size: drawing.lineWidth,
      style: drawing.lineStyle,
    },
    rect: {
      color: fillAlpha,
      borderColor: drawing.color,
      borderSize: drawing.lineWidth,
      borderStyle: drawing.lineStyle,
    },
    polygon: {
      color: fillAlpha,
      borderColor: drawing.color,
      borderSize: drawing.lineWidth,
      borderStyle: drawing.lineStyle,
    },
    text: {
      color: drawing.color,
      backgroundColor: "rgba(15, 23, 42, 0.85)",
      borderColor: drawing.color,
      borderSize: 1,
      borderRadius: 4,
      paddingLeft: 5,
      paddingRight: 5,
      paddingTop: 2,
      paddingBottom: 2,
    },
  };
}

function sanitizePoints(
  points: Array<{ timestamp?: number; value?: number }>,
): DrawingPoint[] {
  return points.map((p) => ({
    timestamp: typeof p.timestamp === "number" ? p.timestamp : undefined,
    value: typeof p.value === "number" ? p.value : undefined,
  }));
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
  activeTool,
  onCancelDrawingTool,
  magnet,
  drawings,
  onDrawingCreated,
  onDrawingMoved,
  onSelectDrawing,
  canvasTheme,
  candlePreset,
  zones,
  showZones,
  canvasHeightPx,
}: KlineChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const subscribeCallbackRef = useRef<((data: KLineData) => void) | null>(null);
  const candlesRef = useRef<KLineData[]>([]);
  const inProgressOverlayIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({
    onDrawingCreated,
    onDrawingMoved,
    onSelectDrawing,
    timeframe,
    magnet,
  });
  callbacksRef.current = {
    onDrawingCreated,
    onDrawingMoved,
    onSelectDrawing,
    timeframe,
    magnet,
  };

  const [hovered, setHovered] = useState<OhlcvHoverSnapshot | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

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

  const applyViewport = useCallback((mode: "recent" | "all") => {
    const chart = chartRef.current;
    if (!chart) return;
    const totalBars = candlesRef.current.length;
    if (totalBars === 0) return;

    const mainWidth =
      chart.getSize("candle_pane", "main")?.width ??
      containerRef.current?.clientWidth ??
      720;

    const next =
      mode === "all"
        ? computeFitAllViewport(mainWidth, totalBars)
        : computeRecentViewport(mainWidth, totalBars);

    chart.setBarSpace(next.barSpace);
    chart.setOffsetRightDistance(next.rightOffsetPx);
    chart.scrollToRealTime(0);
    chart.overrideYAxis({
      paneId: "candle_pane",
      scrollZoomEnabled: true,
      gap: CANDLE_Y_AXIS_GAP,
    });
  }, []);

  const handleZoomStep = useCallback((factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const current = chart.getBarSpace().bar;
    const next = clampZoomStep(current, factor);
    if (current <= 0 || next === current) return;
    const mainWidth = chart.getSize("candle_pane", "main")?.width ?? 720;
    chart.zoomAtCoordinate(next / current, { x: mainWidth / 2, y: 0 });
  }, []);

  // Initialize chart instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    ensureCustomPrimitivesRegistered();

    const chart = init(el, {
      timezone: "UTC",
      locale: "en-US",
      zoomAnchor: { main: "cursor", xAxis: "cursor" },
      layout: {
        barSpaceLimit: CHART_BAR_SPACE_LIMIT,
        pane: {
          height: 84,
          minHeight: 56,
          dragEnabled: true,
        },
        yAxis: {
          position: "right",
          scrollZoomEnabled: true,
          gap: CANDLE_Y_AXIS_GAP,
        },
      },
    });
    if (!chart) return;
    chartRef.current = chart;

    chart.setTimezone("UTC");
    chart.setScrollEnabled(true);
    chart.setZoomEnabled(true);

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

  // Apply active canvas theme & candle preset styles dynamically
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const colors = resolveCandleColors(candlePreset, canvasTheme.colorScheme);
    chart.setStyles({
      grid: {
        show: true,
        horizontal: {
          show: true,
          color: canvasTheme.chart.gridHorizontal,
          size: 1,
          style: "dashed",
        },
        vertical: {
          show: true,
          color: canvasTheme.chart.gridVertical,
          size: 1,
          style: "dashed",
        },
      },
      candle: {
        type: candlePreset.candleType,
        bar: {
          upColor: colors.upColor,
          downColor: colors.downColor,
          noChangeColor: canvasTheme.chart.noChangeColor,
          upBorderColor: colors.upBorderColor,
          downBorderColor: colors.downBorderColor,
          noChangeBorderColor: canvasTheme.chart.noChangeColor,
          upWickColor: colors.upWickColor,
          downWickColor: colors.downWickColor,
          noChangeWickColor: canvasTheme.chart.noChangeColor,
        },
        tooltip: {
          showRule: "none",
        },
      },
      xAxis: {
        show: true,
        axisLine: { color: canvasTheme.chart.axisLine },
        tickLine: { color: canvasTheme.chart.axisLine },
        tickText: { color: canvasTheme.chart.tickText },
      },
      yAxis: {
        show: true,
        axisLine: { color: canvasTheme.chart.axisLine },
        tickLine: { color: canvasTheme.chart.axisLine },
        tickText: { color: canvasTheme.chart.tickText },
      },
      crosshair: {
        show: true,
        horizontal: {
          line: { color: canvasTheme.chart.crosshairLine, style: "dashed" },
          text: {
            backgroundColor: canvasTheme.chart.crosshairTextBg,
            color: canvasTheme.chart.crosshairTextColor,
          },
        },
        vertical: {
          line: { color: canvasTheme.chart.crosshairLine, style: "dashed" },
          text: {
            backgroundColor: canvasTheme.chart.crosshairTextBg,
            color: canvasTheme.chart.crosshairTextColor,
          },
        },
      },
      separator: {
        color: canvasTheme.chart.separator,
      },
    });
  }, [canvasTheme, candlePreset]);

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

    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) {
        applyViewport("recent");
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [symbol, timeframe, klineBars, applyViewport]);

  // Synchronize backend-computed indicator series onto overlay or sub-panes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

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
      const lookup = buildBackendIndicatorLookup(seriesItem);

      const figures: IndicatorFigure<unknown>[] = seriesItem.outputs.map(
        (output) => {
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
        },
      );

      const paneId =
        config.placement === "overlay"
          ? "candle_pane"
          : `dnx-pane-${config.instance_id}`;

      const createdId = chart.createIndicator(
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
      if (createdId && config.placement === "pane") {
        chart.setPaneOptions({
          id: paneId,
          height: 84,
          minHeight: 56,
          dragEnabled: true,
        });
      }
    }
  }, [activeIndicators, indicatorSeries, klineBars]);

  // Synchronize React-managed drawings onto KLineCharts canvas
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    // Remove all managed overlays (keeping any unfinished interactive drawing intact)
    const existing = chart.getOverlays({ groupId: USER_DRAWING_GROUP });
    for (const overlay of existing) {
      if (overlay.id !== inProgressOverlayIdRef.current) {
        chart.removeOverlay({ id: overlay.id });
      }
    }

    const tfMs = TIMEFRAME_MS[timeframe];
    for (const drawing of drawings) {
      const overlayCreate: OverlayCreate<unknown> = {
        id: drawing.id,
        name: drawing.tool,
        groupId: USER_DRAWING_GROUP,
        paneId: "candle_pane",
        points: drawing.points,
        visible: drawing.visible,
        lock: drawing.locked,
        mode: drawing.magnet ? "strong_magnet" : "normal",
        styles: buildOverlayStyles(drawing),
        extendData:
          drawing.tool === "simpleAnnotation"
            ? drawing.text ?? "Note"
            : drawing.tool === "dnMeasure"
              ? tfMs
              : undefined,
        onSelected: (event) => {
          callbacksRef.current.onSelectDrawing(event.overlay.id);
        },
        onDeselected: () => {
          callbacksRef.current.onSelectDrawing(null);
        },
        onPressedMoveEnd: (event) => {
          const pts = sanitizePoints(event.overlay.points ?? []);
          callbacksRef.current.onDrawingMoved(event.overlay.id, pts);
        },
      };
      chart.createOverlay(overlayCreate);
    }
  }, [drawings, timeframe, klineBars]);

  // Isolate pan vs drawing tool gestures; keep cursor-anchored wheel zoom active
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setScrollEnabled(activeTool === "cursor");
    chart.setZoomEnabled(true);
  }, [activeTool]);

  // Manage fullscreen body lock, Escape handling, and canvas resize
  useEffect(() => {
    const chart = chartRef.current;
    if (chart) {
      const rafId = window.requestAnimationFrame(() => {
        chart.resize();
      });
      if (!isFullscreen) {
        return () => window.cancelAnimationFrame(rafId);
      }
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        window.cancelAnimationFrame(rafId);
        document.body.style.overflow = prevOverflow;
      };
    }
    return undefined;
  }, [isFullscreen]);

  useEffect(() => {
    if (!isFullscreen && activeTool === "cursor") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (activeTool !== "cursor" && onCancelDrawingTool) {
        onCancelDrawingTool();
      } else if (isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen, activeTool, onCancelDrawingTool]);

  // Start interactive drawing placement when activeTool !== "cursor"
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (inProgressOverlayIdRef.current) {
      chart.removeOverlay({ id: inProgressOverlayIdRef.current });
      inProgressOverlayIdRef.current = null;
    }

    if (activeTool === "cursor") {
      return;
    }

    const draftId = `dnx-${crypto.randomUUID()}`;
    const toolName: DrawingToolName = activeTool;
    const defaultColor =
      toolName === "dnLongPosition"
        ? "#22c55e"
        : toolName === "dnShortPosition"
          ? "#ef4444"
          : "#3b82f6";
    const defaultText = toolName === "simpleAnnotation" ? "Note" : undefined;

    inProgressOverlayIdRef.current = draftId;
    chart.createOverlay({
      id: draftId,
      name: toolName,
      groupId: USER_DRAWING_GROUP,
      paneId: "candle_pane",
      mode: magnet ? "strong_magnet" : "normal",
      styles: buildOverlayStyles({
        color: defaultColor,
        lineWidth: 2,
        lineStyle: "solid",
      }),
      extendData:
        toolName === "simpleAnnotation"
          ? defaultText
          : toolName === "dnMeasure"
            ? TIMEFRAME_MS[callbacksRef.current.timeframe]
            : undefined,
      onDrawEnd: (event) => {
        const pts = sanitizePoints(event.overlay.points ?? []);
        inProgressOverlayIdRef.current = null;
        chart.removeOverlay({ id: event.overlay.id });
        callbacksRef.current.onDrawingCreated({
          id: draftId,
          tool: toolName,
          points: pts,
          color: defaultColor,
          lineWidth: 2,
          lineStyle: "solid",
          visible: true,
          locked: false,
          magnet: callbacksRef.current.magnet,
          text: defaultText,
        });
      },
    });
  }, [activeTool, magnet]);

  // Render locked support/resistance zone bands from backend evidence
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "dn-zones" });
    if (!showZones || zones.length === 0 || klineBars.length === 0) return;

    const anchorTs = klineBars[0].timestamp;
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      chart.createOverlay({
        id: `dn-zone-${i}`,
        name: "dnZoneBand",
        groupId: "dn-zones",
        paneId: "candle_pane",
        lock: true,
        points: [
          { timestamp: anchorTs, value: z.lower },
          { timestamp: anchorTs, value: z.upper },
        ],
        extendData: { type: z.type, touchCount: z.touch_count },
      });
    }
  }, [zones, showZones, klineBars]);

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
  const activeToolMeta =
    activeTool !== "cursor"
      ? DRAWING_TOOLS.find((t) => t.id === activeTool) ?? null
      : null;

  return (
    <div
      className={`chart-stage${isFullscreen ? " is-fullscreen" : ""}`}
      data-fullscreen={isFullscreen ? "true" : "false"}
    >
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
            title="Zoom in"
            onClick={() => handleZoomStep(1.25)}
          >
            +
          </button>
          <button
            type="button"
            className="mini-btn"
            aria-label="Zoom out chart"
            title="Zoom out"
            onClick={() => handleZoomStep(0.8)}
          >
            −
          </button>
          <button
            type="button"
            className="mini-btn"
            aria-label="Fit recent 100 bars"
            title="Fit ~100 most recent bars and auto-scale price axis"
            onClick={() => applyViewport("recent")}
          >
            Fit recent
          </button>
          <button
            type="button"
            className="mini-btn"
            aria-label="Fit all loaded bars"
            title="Fit all loaded closed bars in view"
            onClick={() => applyViewport("all")}
          >
            Fit all
          </button>
          <button
            type="button"
            className="mini-btn"
            aria-label="Reset view to latest bar"
            title="Scroll to latest closed bar and auto-fit price scale"
            onClick={() => applyViewport("recent")}
          >
            Reset latest
          </button>
          <button
            type="button"
            className={`mini-btn${isFullscreen ? " primary-btn" : ""}`}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? "Exit fullscreen chart" : "Expand chart to fullscreen"}
            onClick={() => setIsFullscreen((v) => !v)}
          >
            {isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
          </button>
        </div>
      </div>

      {activeToolMeta && (
        <div className="active-tool-banner" role="status">
          <span>
            <strong>Drawing tool active: {activeToolMeta.label}</strong> ·{" "}
            {activeToolMeta.hint} (drag-pan paused while placing points)
          </span>
          {onCancelDrawingTool && (
            <button
              type="button"
              className="mini-btn"
              onClick={onCancelDrawingTool}
            >
              Cancel tool (Esc)
            </button>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        className={`kline-canvas ${activeTool === "cursor" ? "is-pan-mode" : "is-drawing-mode"}`}
        style={
          !isFullscreen && canvasHeightPx
            ? { height: `${canvasHeightPx}px` }
            : undefined
        }
        role="img"
        aria-label={`${symbol} ${timeframe} candlestick chart as of ${asOfUtc} UTC`}
      />

      <p className="chart-boundary-note">
        {candlePreset.directionCue} · Drag chart to pan · Scroll to zoom at
        cursor · Drag price axis to scale · Closed historical bars come from the
        DATANEXIS backend (`GET /candles`, as-of {asOfUtc} UTC). Optional
        Binance Spot live updates are display-only.
      </p>
    </div>
  );
}
