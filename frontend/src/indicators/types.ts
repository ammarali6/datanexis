import type { IndicatorDefinition, IndicatorSelection } from "../api/types";

export type IndicatorCategory = "Trend" | "Momentum" | "Volatility" | "Volume";

export type IndicatorOutputRenderStyle = {
  color: string;
  render?: "line" | "histogram" | "area" | "points";
  lineWidth?: number;
  baseValue?: number;
};

export type IndicatorAdapter = {
  /** Stable indicator ID matching backend registry (`GET /indicators`). */
  id: string;
  category: IndicatorCategory;
  defaultPlacement: "overlay" | "pane";
  precision: number;
  shouldFormatBigNumber?: boolean;
  minValue?: number;
  maxValue?: number;
  outputs: Record<string, IndicatorOutputRenderStyle>;
  formatSummary: (selection: IndicatorSelection) => string;
};

export type ActiveIndicatorConfig = IndicatorSelection & {
  visible: boolean;
  placement: "overlay" | "pane";
};

export function validateIndicatorParams(
  definition: IndicatorDefinition,
  params: Record<string, number | string | boolean>,
): string | null {
  for (const schema of definition.parameters) {
    const raw = params[schema.id];
    if (raw === undefined) {
      return `Parameter "${schema.id}" is required.`;
    }
    if (schema.type === "integer" || schema.type === "number") {
      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        return `Parameter "${schema.id}" must be a valid number.`;
      }
      if (schema.type === "integer" && !Number.isInteger(raw)) {
        return `Parameter "${schema.id}" must be a whole integer.`;
      }
      if (schema.min !== undefined && raw < schema.min) {
        return `Parameter "${schema.id}" must be at least ${schema.min}.`;
      }
      if (schema.max !== undefined && raw > schema.max) {
        return `Parameter "${schema.id}" must be at most ${schema.max}.`;
      }
    } else if (schema.type === "boolean") {
      if (typeof raw !== "boolean") {
        return `Parameter "${schema.id}" must be true or false.`;
      }
    } else if (schema.type === "enum") {
      if (
        typeof raw !== "string" ||
        (schema.options && !schema.options.includes(raw))
      ) {
        return `Parameter "${schema.id}" must be one of: ${schema.options?.join(", ") ?? "valid options"}.`;
      }
    }
  }
  return null;
}

export function buildDefaultParams(
  definition: IndicatorDefinition,
): Record<string, number | string | boolean> {
  const params: Record<string, number | string | boolean> = {};
  for (const schema of definition.parameters) {
    params[schema.id] = schema.default;
  }
  return params;
}
