export const DEFAULT_RECENT_BARS = 100;
export const MIN_RECENT_BARS = 20;

export const CHART_BAR_SPACE_LIMIT = {
  min: 0.6,
  max: 60,
} as const;

export const CANDLE_Y_AXIS_GAP = {
  top: 0.08,
  bottom: 0.08,
} as const;

export const RECENT_RIGHT_OFFSET_RATIO = 0.06;
export const MAX_RECENT_RIGHT_OFFSET_PX = 48;
export const FIT_ALL_RIGHT_OFFSET_PX = 12;

export function clampBarSpace(barSpace: number): number {
  if (!Number.isFinite(barSpace)) return 8;
  return Math.max(
    CHART_BAR_SPACE_LIMIT.min,
    Math.min(CHART_BAR_SPACE_LIMIT.max, barSpace),
  );
}

/**
 * Computes a readable recent viewport (~100 closed bars when available) for
 * the given canvas plot width. Leaves a small right margin for the latest bar
 * and clamps bar spacing within KLineCharts' configured limits.
 */
export function computeRecentViewport(
  mainWidthPx: number,
  totalBars: number,
  targetBars = DEFAULT_RECENT_BARS,
): { barSpace: number; rightOffsetPx: number; targetVisibleBars: number } {
  const safeWidth =
    Number.isFinite(mainWidthPx) && mainWidthPx > 0 ? mainWidthPx : 720;
  const safeTotal = Math.max(1, Math.floor(totalBars));
  const desired = Math.max(1, Math.min(targetBars, safeTotal));
  const targetVisibleBars = Math.max(
    Math.min(MIN_RECENT_BARS, safeTotal),
    desired,
  );
  const rightOffsetPx = Math.min(
    MAX_RECENT_RIGHT_OFFSET_PX,
    Math.max(16, Math.round(safeWidth * RECENT_RIGHT_OFFSET_RATIO)),
  );
  const usableWidth = Math.max(120, safeWidth - rightOffsetPx);
  const rawBarSpace = usableWidth / targetVisibleBars;

  return {
    barSpace: clampBarSpace(rawBarSpace),
    rightOffsetPx,
    targetVisibleBars,
  };
}

/**
 * Computes bar spacing so all currently loaded historical bars fit inside the
 * visible canvas width with minimal right padding.
 */
export function computeFitAllViewport(
  mainWidthPx: number,
  totalBars: number,
): { barSpace: number; rightOffsetPx: number } {
  const safeWidth =
    Number.isFinite(mainWidthPx) && mainWidthPx > 0 ? mainWidthPx : 720;
  const safeTotal = Math.max(1, Math.floor(totalBars));
  const rightOffsetPx = FIT_ALL_RIGHT_OFFSET_PX;
  const usableWidth = Math.max(120, safeWidth - rightOffsetPx);
  const rawBarSpace = usableWidth / safeTotal;

  return {
    barSpace: clampBarSpace(rawBarSpace),
    rightOffsetPx,
  };
}

export function clampZoomStep(currentBarSpace: number, factor: number): number {
  const safeCurrent =
    Number.isFinite(currentBarSpace) && currentBarSpace > 0
      ? currentBarSpace
      : 8;
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return clampBarSpace(safeCurrent * safeFactor);
}
