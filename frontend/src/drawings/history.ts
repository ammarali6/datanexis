import type { DrawingRecord } from "./types";

export const MAX_DRAWING_HISTORY = 50;

export type DrawingHistoryState = {
  past: DrawingRecord[][];
  index: number;
};

function cloneDrawings(items: DrawingRecord[]): DrawingRecord[] {
  return items.map((d) => ({
    ...d,
    points: d.points.map((p) => ({ ...p })),
  }));
}

export function createDrawingHistory(
  initial: DrawingRecord[] = [],
): DrawingHistoryState {
  return {
    past: [cloneDrawings(initial)],
    index: 0,
  };
}

export function currentDrawings(history: DrawingHistoryState): DrawingRecord[] {
  return history.past[history.index] ?? [];
}

export function canUndoDrawing(history: DrawingHistoryState): boolean {
  return history.index > 0;
}

export function canRedoDrawing(history: DrawingHistoryState): boolean {
  return history.index < history.past.length - 1;
}

export function pushDrawingSnapshot(
  history: DrawingHistoryState,
  next: DrawingRecord[],
): DrawingHistoryState {
  const sliced = history.past.slice(0, history.index + 1);
  sliced.push(cloneDrawings(next));
  if (sliced.length > MAX_DRAWING_HISTORY) {
    const trimmed = sliced.slice(sliced.length - MAX_DRAWING_HISTORY);
    return {
      past: trimmed,
      index: trimmed.length - 1,
    };
  }
  return {
    past: sliced,
    index: sliced.length - 1,
  };
}

export function undoDrawingSnapshot(
  history: DrawingHistoryState,
): DrawingHistoryState {
  if (!canUndoDrawing(history)) return history;
  return { ...history, index: history.index - 1 };
}

export function redoDrawingSnapshot(
  history: DrawingHistoryState,
): DrawingHistoryState {
  if (!canRedoDrawing(history)) return history;
  return { ...history, index: history.index + 1 };
}
