import type { DrawingPoint, DrawingToolName } from "./types";

export type PositionDirection = "long" | "short";
export type PositionDrawingToolName = "dnLongPosition" | "dnShortPosition";

/**
 * Pure geometric summary for an approved Long/Short chart annotation.
 * Contains only entry/stop/target anchors, distances, and reward-to-risk ratio.
 * Never includes order execution, quantities, position sizing, or trading advice.
 */
export type PositionGeometryResult = {
  direction: PositionDirection;
  entry: number;
  stop: number;
  target: number;
  stopDistance: number;
  targetDistance: number;
  stopDistancePct: number | null;
  targetDistancePct: number | null;
  rewardToRiskRatio: number | null;
  isValidGeometry: boolean;
  validationNote: string | null;
};

export function isPositionDrawingTool(
  tool: DrawingToolName,
): tool is PositionDrawingToolName {
  return tool === "dnLongPosition" || tool === "dnShortPosition";
}

export function positionDirectionForTool(
  tool: PositionDrawingToolName,
): PositionDirection {
  return tool === "dnLongPosition" ? "long" : "short";
}

export function computePositionGeometry(
  direction: PositionDirection,
  entry: number,
  stop: number,
  target: number,
): PositionGeometryResult | null {
  if (
    !Number.isFinite(entry) ||
    !Number.isFinite(stop) ||
    !Number.isFinite(target) ||
    entry <= 0 ||
    stop <= 0 ||
    target <= 0
  ) {
    return null;
  }

  const stopDistance = direction === "long" ? entry - stop : stop - entry;
  const targetDistance = direction === "long" ? target - entry : entry - target;
  const stopDistancePct = (stopDistance / entry) * 100;
  const targetDistancePct = (targetDistance / entry) * 100;

  const isValidGeometry = stopDistance > 0 && targetDistance > 0;
  const rewardToRiskRatio = isValidGeometry
    ? targetDistance / stopDistance
    : null;

  let validationNote: string | null = null;
  if (!isValidGeometry) {
    validationNote =
      direction === "long"
        ? "Long geometry expects Target above Entry and Stop below Entry."
        : "Short geometry expects Stop above Entry and Target below Entry.";
  }

  return {
    direction,
    entry,
    stop,
    target,
    stopDistance,
    targetDistance,
    stopDistancePct,
    targetDistancePct,
    rewardToRiskRatio,
    isValidGeometry,
    validationNote,
  };
}

export function computePositionGeometryFromPoints(
  tool: DrawingToolName,
  points: DrawingPoint[],
): PositionGeometryResult | null {
  if (!isPositionDrawingTool(tool) || points.length < 3) {
    return null;
  }
  const entry = points[0]?.value;
  const stop = points[1]?.value;
  const target = points[2]?.value;
  if (
    typeof entry !== "number" ||
    typeof stop !== "number" ||
    typeof target !== "number"
  ) {
    return null;
  }
  return computePositionGeometry(
    positionDirectionForTool(tool),
    entry,
    stop,
    target,
  );
}

export function formatAnchorPrice(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatSignedDelta(value: number): string {
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRewardToRisk(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "N/A";
  return `${ratio.toFixed(2)} : 1`;
}

export function formatPositionGeometrySummary(
  geometry: PositionGeometryResult,
): string {
  const rr = formatRewardToRisk(geometry.rewardToRiskRatio);
  return `E ${formatAnchorPrice(geometry.entry)} · S ${formatAnchorPrice(geometry.stop)} · T ${formatAnchorPrice(geometry.target)} · R:R ${rr}`;
}
