import { describe, expect, it } from "vitest";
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
});
