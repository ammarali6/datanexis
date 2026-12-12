import type { Timeframe } from "../api/types";

export type DrawingToolName =
  | "segment"
  | "rayLine"
  | "horizontalStraightLine"
  | "verticalStraightLine"
  | "parallelStraightLine"
  | "fibonacciLine"
  | "dnRectangle"
  | "simpleAnnotation"
  | "dnMeasure"
  | "dnLongPosition"
  | "dnShortPosition";

export type ActiveDrawingTool = "cursor" | DrawingToolName;

export type DrawingPoint = {
  timestamp?: number;
  value?: number;
};

export type DrawingLineStyle = "solid" | "dashed";

export type DrawingRecord = {
  id: string;
  tool: DrawingToolName;
  points: DrawingPoint[];
  color: string;
  lineWidth: number;
  lineStyle: DrawingLineStyle;
  visible: boolean;
  locked: boolean;
  magnet: boolean;
  text?: string;
};

export type DrawingToolDescriptor = {
  id: ActiveDrawingTool;
  shortLabel: string;
  label: string;
  hint: string;
};

export const DRAWING_TOOLS: DrawingToolDescriptor[] = [
  { id: "cursor", shortLabel: "SEL", label: "Select / Pan", hint: "Select or pan chart" },
  { id: "segment", shortLabel: "LINE", label: "Trend line", hint: "Click 2 points for trend line" },
  { id: "rayLine", shortLabel: "RAY", label: "Ray", hint: "Click origin and direction" },
  {
    id: "horizontalStraightLine",
    shortLabel: "H-LINE",
    label: "Horizontal line",
    hint: "Click 1 price level",
  },
  {
    id: "verticalStraightLine",
    shortLabel: "V-LINE",
    label: "Vertical line",
    hint: "Click 1 timestamp bar",
  },
  {
    id: "parallelStraightLine",
    shortLabel: "CHAN",
    label: "Parallel channel",
    hint: "Click 2 baseline points then channel width",
  },
  {
    id: "fibonacciLine",
    shortLabel: "FIB",
    label: "Fibonacci retracement",
    hint: "Click swing high/low anchor points",
  },
  {
    id: "dnRectangle",
    shortLabel: "RECT",
    label: "Rectangle",
    hint: "Click 2 opposite corners",
  },
  {
    id: "simpleAnnotation",
    shortLabel: "TEXT",
    label: "Text note",
    hint: "Click 1 anchor point for text note",
  },
  {
    id: "dnMeasure",
    shortLabel: "MEAS",
    label: "Measure / ruler",
    hint: "Click 2 points to measure delta, %, and bars",
  },
  {
    id: "dnLongPosition",
    shortLabel: "LONG",
    label: "Long annotation (geometry)",
    hint: "Click Entry, Stop, then Target (anchors, distances & R:R only)",
  },
  {
    id: "dnShortPosition",
    shortLabel: "SHORT",
    label: "Short annotation (geometry)",
    hint: "Click Entry, Stop, then Target (anchors, distances & R:R only)",
  },
];

export const DRAWING_SWATCHES = [
  "#3b82f6",
  "#22c55e",
  "#ef4444",
  "#f59e0b",
  "#a855f7",
  "#e2e8f0",
];

export const MAX_DRAWINGS_COUNT = 200;
export const MAX_DRAWING_IMPORT_BYTES = 200 * 1024; // Within 256 KiB backend item limit

const VALID_TOOLS = new Set<string>(
  DRAWING_TOOLS.filter((t) => t.id !== "cursor").map((t) => t.id),
);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function drawingStorageItemId(
  symbol: string,
  timeframe: Timeframe,
): string {
  return `${symbol.replace(/[^A-Za-z0-9._-]/g, "")}-${timeframe}`;
}

export function drawingToolLabel(tool: DrawingToolName): string {
  return DRAWING_TOOLS.find((t) => t.id === tool)?.label ?? tool;
}

export function validateDrawingsPayload(
  raw: unknown,
): { ok: true; drawings: DrawingRecord[] } | { ok: false; error: string } {
  const candidateList =
    Array.isArray(raw)
      ? raw
      : typeof raw === "object" &&
          raw !== null &&
          Array.isArray((raw as { drawings?: unknown }).drawings)
        ? (raw as { drawings: unknown[] }).drawings
        : null;

  if (!candidateList) {
    return {
      ok: false,
      error:
        "Invalid drawing payload: expected an array or an object with a `drawings` array.",
    };
  }

  if (candidateList.length > MAX_DRAWINGS_COUNT) {
    return {
      ok: false,
      error: `Too many drawings (${candidateList.length}). Maximum allowed is ${MAX_DRAWINGS_COUNT}.`,
    };
  }

  const parsed: DrawingRecord[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < candidateList.length; i += 1) {
    const item = candidateList[i];
    if (typeof item !== "object" || item === null) {
      return { ok: false, error: `Drawing #${i + 1} is not an object.` };
    }
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== "string" || obj.id.trim().length === 0 || obj.id.length > 100) {
      return { ok: false, error: `Drawing #${i + 1} has an invalid id.` };
    }
    if (seenIds.has(obj.id)) {
      return { ok: false, error: `Duplicate drawing id "${obj.id}".` };
    }
    seenIds.add(obj.id);

    if (typeof obj.tool !== "string" || !VALID_TOOLS.has(obj.tool)) {
      return {
        ok: false,
        error: `Drawing #${i + 1} uses unsupported tool "${String(obj.tool)}".`,
      };
    }

    if (!Array.isArray(obj.points) || obj.points.length === 0 || obj.points.length > 6) {
      return { ok: false, error: `Drawing #${i + 1} has invalid points.` };
    }

    const points: DrawingPoint[] = [];
    for (const pt of obj.points) {
      if (typeof pt !== "object" || pt === null) {
        return { ok: false, error: `Drawing #${i + 1} has a malformed point.` };
      }
      const p = pt as Record<string, unknown>;
      const timestamp =
        p.timestamp === undefined
          ? undefined
          : typeof p.timestamp === "number" && Number.isFinite(p.timestamp)
            ? p.timestamp
            : null;
      const value =
        p.value === undefined
          ? undefined
          : typeof p.value === "number" && Number.isFinite(p.value)
            ? p.value
            : null;

      if (timestamp === null || value === null || (timestamp === undefined && value === undefined)) {
        return {
          ok: false,
          error: `Drawing #${i + 1} contains non-finite coordinates.`,
        };
      }
      points.push({ timestamp, value });
    }

    if (
      (obj.tool === "dnLongPosition" || obj.tool === "dnShortPosition") &&
      (points.length !== 3 ||
        points.some(
          (pt) =>
            typeof pt.value !== "number" ||
            !Number.isFinite(pt.value) ||
            pt.value <= 0,
        ))
    ) {
      return {
        ok: false,
        error: `Drawing #${i + 1} (${obj.tool}) requires exactly 3 positive price anchors (entry, stop, target).`,
      };
    }

    const color =
      typeof obj.color === "string" && HEX_COLOR_RE.test(obj.color)
        ? obj.color
        : "#3b82f6";
    const lineWidth =
      typeof obj.lineWidth === "number" &&
      Number.isFinite(obj.lineWidth) &&
      obj.lineWidth >= 1 &&
      obj.lineWidth <= 8
        ? Math.round(obj.lineWidth)
        : 2;
    const lineStyle: DrawingLineStyle =
      obj.lineStyle === "dashed" ? "dashed" : "solid";
    const visible = typeof obj.visible === "boolean" ? obj.visible : true;
    const locked = typeof obj.locked === "boolean" ? obj.locked : false;
    const magnet = typeof obj.magnet === "boolean" ? obj.magnet : false;
    const text =
      typeof obj.text === "string" ? obj.text.slice(0, 500) : undefined;

    parsed.push({
      id: obj.id,
      tool: obj.tool as DrawingToolName,
      points,
      color,
      lineWidth,
      lineStyle,
      visible,
      locked,
      magnet,
      text,
    });
  }

  return { ok: true, drawings: parsed };
}
