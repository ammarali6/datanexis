import { describe, expect, it } from "vitest";
import {
  computePositionGeometry,
  computePositionGeometryFromPoints,
  formatPositionGeometrySummary,
  formatRewardToRisk,
  isPositionDrawingTool,
} from "../drawings/geometry";
import {
  canRedoDrawing,
  canUndoDrawing,
  createDrawingHistory,
  currentDrawings,
  MAX_DRAWING_HISTORY,
  pushDrawingSnapshot,
  redoDrawingSnapshot,
  undoDrawingSnapshot,
} from "../drawings/history";
import {
  drawingStorageItemId,
  MAX_DRAWINGS_COUNT,
  validateDrawingsPayload,
  type DrawingRecord,
} from "../drawings/types";

function sampleDrawing(id: string): DrawingRecord {
  return {
    id,
    tool: "horizontalStraightLine",
    points: [{ value: 95000 }],
    color: "#3b82f6",
    lineWidth: 2,
    lineStyle: "solid",
    visible: true,
    locked: false,
    magnet: false,
  };
}

describe("Drawing validation and bounded undo/redo history", () => {
  it("validates valid drawings and rejects malformed or oversized arrays", () => {
    const valid = validateDrawingsPayload({
      drawings: [sampleDrawing("d1")],
    });
    expect(valid.ok).toBe(true);

    const badTool = validateDrawingsPayload([
      { id: "x", tool: "buyOrder", points: [{ value: 1 }] },
    ]);
    expect(badTool.ok).toBe(false);

    const dupIds = validateDrawingsPayload([
      sampleDrawing("dup"),
      sampleDrawing("dup"),
    ]);
    expect(dupIds.ok).toBe(false);

    const tooMany = validateDrawingsPayload(
      Array.from({ length: MAX_DRAWINGS_COUNT + 1 }, (_, i) =>
        sampleDrawing(`id-${i}`),
      ),
    );
    expect(tooMany.ok).toBe(false);
  });

  it("bounds undo/redo history to MAX_DRAWING_HISTORY", () => {
    let history = createDrawingHistory([]);
    for (let i = 1; i <= MAX_DRAWING_HISTORY + 10; i += 1) {
      history = pushDrawingSnapshot(history, [sampleDrawing(`d-${i}`)]);
    }
    expect(history.past).toHaveLength(MAX_DRAWING_HISTORY);
    expect(canUndoDrawing(history)).toBe(true);
    expect(canRedoDrawing(history)).toBe(false);

    history = undoDrawingSnapshot(history);
    expect(canRedoDrawing(history)).toBe(true);
    expect(currentDrawings(history)[0]?.id).toBe(
      `d-${MAX_DRAWING_HISTORY + 9}`,
    );

    history = redoDrawingSnapshot(history);
    expect(currentDrawings(history)[0]?.id).toBe(
      `d-${MAX_DRAWING_HISTORY + 10}`,
    );
  });

  it("formats storage keys compatible with backend item_id pattern", () => {
    expect(drawingStorageItemId("BTC/USDT", "1h")).toBe("BTCUSDT-1h");
  });

  it("validates geometry-only Long/Short annotations and computes distances & R:R without sizing/order fields", () => {
    const validLong: DrawingRecord = {
      id: "pos-long-1",
      tool: "dnLongPosition",
      points: [
        { timestamp: 1700000000000, value: 100 },
        { timestamp: 1700003600000, value: 95 },
        { timestamp: 1700007200000, value: 115 },
      ],
      color: "#22c55e",
      lineWidth: 2,
      lineStyle: "solid",
      visible: true,
      locked: false,
      magnet: false,
    };

    const validated = validateDrawingsPayload([validLong]);
    expect(validated.ok).toBe(true);
    expect(isPositionDrawingTool("dnLongPosition")).toBe(true);
    expect(isPositionDrawingTool("dnShortPosition")).toBe(true);
    expect(isPositionDrawingTool("segment")).toBe(false);

    const longGeo = computePositionGeometryFromPoints(
      validLong.tool,
      validLong.points,
    );
    expect(longGeo).not.toBeNull();
    expect(longGeo?.isValidGeometry).toBe(true);
    expect(longGeo?.stopDistance).toBe(5);
    expect(longGeo?.targetDistance).toBe(15);
    expect(longGeo?.stopDistancePct).toBeCloseTo(5, 5);
    expect(longGeo?.targetDistancePct).toBeCloseTo(15, 5);
    expect(longGeo?.rewardToRiskRatio).toBeCloseTo(3, 5);
    expect(formatRewardToRisk(longGeo?.rewardToRiskRatio ?? null)).toBe("3.00 : 1");
    expect(formatPositionGeometrySummary(longGeo!)).toContain("R:R 3.00 : 1");
    // Geometry-only: no quantity, order, sizing, or advice fields
    expect(Object.keys(longGeo!)).not.toContain("quantity");
    expect(Object.keys(longGeo!)).not.toContain("positionSize");
    expect(Object.keys(longGeo!)).not.toContain("orderType");

    const shortGeo = computePositionGeometry("short", 200, 210, 180);
    expect(shortGeo?.isValidGeometry).toBe(true);
    expect(shortGeo?.stopDistance).toBe(10);
    expect(shortGeo?.targetDistance).toBe(20);
    expect(shortGeo?.rewardToRiskRatio).toBeCloseTo(2, 5);

    const invertedLong = computePositionGeometry("long", 100, 105, 95);
    expect(invertedLong?.isValidGeometry).toBe(false);
    expect(invertedLong?.rewardToRiskRatio).toBeNull();
    expect(invertedLong?.validationNote).toContain("Target above Entry");

    const missingPoint = validateDrawingsPayload([
      {
        ...validLong,
        id: "pos-bad-pts",
        points: [
          { timestamp: 1700000000000, value: 100 },
          { timestamp: 1700003600000, value: 95 },
        ],
      },
    ]);
    expect(missingPoint.ok).toBe(false);

    const nonPositivePrice = validateDrawingsPayload([
      {
        ...validLong,
        id: "pos-neg",
        points: [{ value: 100 }, { value: -5 }, { value: 120 }],
      },
    ]);
    expect(nonPositivePrice.ok).toBe(false);
  });
});
