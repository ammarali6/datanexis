import type {
  IndicatorDefinition,
  IndicatorSelection,
  Timeframe,
} from "../api/types";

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

export const MAX_INDICATOR_INSTANCES = 24;
export const MAX_SAVED_INDICATORS = MAX_INDICATOR_INSTANCES;

export function validateIndicatorParams(
  definition: IndicatorDefinition,
  params: Record<string, number | string | boolean>,
): string | null {
  const allowedIds = new Set(definition.parameters.map((p) => p.id));
  const unknownKeys = Object.keys(params).filter((key) => !allowedIds.has(key));
  if (unknownKeys.length > 0) {
    return `Unsupported parameter(s) for ${definition.id}: ${unknownKeys.join(", ")}.`;
  }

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

  if (
    definition.id === "macd" &&
    typeof params.fast === "number" &&
    typeof params.slow === "number" &&
    params.fast >= params.slow
  ) {
    return 'MACD "fast" must be smaller than "slow".';
  }

  return null;
}

export function validateIndicatorSelections(
  definitions: IndicatorDefinition[],
  selections: IndicatorSelection[],
): { listError: string | null; itemErrors: Map<string, string> } {
  const itemErrors = new Map<string, string>();
  let listError: string | null = null;

  if (selections.length > MAX_INDICATOR_INSTANCES) {
    listError = `At most ${MAX_INDICATOR_INSTANCES} indicator instances may be selected.`;
  }

  const defById = new Map(definitions.map((d) => [d.id, d]));
  const seenInstances = new Set<string>();

  for (const item of selections) {
    if (!item.instance_id.trim()) {
      itemErrors.set(item.instance_id, "Indicator instance_id is required.");
      continue;
    }
    if (seenInstances.has(item.instance_id)) {
      itemErrors.set(
        item.instance_id,
        `Duplicate instance_id "${item.instance_id}".`,
      );
      if (!listError) {
        listError = `Duplicate indicator instance_id "${item.instance_id}".`;
      }
      continue;
    }
    seenInstances.add(item.instance_id);

    const def = defById.get(item.id);
    if (!def) {
      if (definitions.length > 0) {
        itemErrors.set(
          item.instance_id,
          `Unsupported indicator "${item.id}" (not in server registry).`,
        );
      }
      continue;
    }
    const err = validateIndicatorParams(def, item.params);
    if (err) {
      itemErrors.set(item.instance_id, err);
    }
  }

  return { listError, itemErrors };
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

export function indicatorSetStorageItemId(
  symbol: string,
  timeframe: Timeframe,
): string {
  return `${symbol.replace(/[^A-Za-z0-9._:-]/g, "")}-${timeframe}`;
}

export function parseSavedIndicatorSet(
  raw: unknown,
): { ok: true; indicators: ActiveIndicatorConfig[] } | { ok: false; error: string } {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "object" &&
        raw !== null &&
        "indicators" in raw &&
        Array.isArray((raw as { indicators?: unknown }).indicators)
      ? (raw as { indicators: unknown[] }).indicators
      : null;

  if (!list) {
    return { ok: false, error: "Expected an indicators array." };
  }
  if (list.length > MAX_SAVED_INDICATORS) {
    return {
      ok: false,
      error: `Saved indicator set exceeds maximum of ${MAX_SAVED_INDICATORS} entries.`,
    };
  }

  const parsed: ActiveIndicatorConfig[] = [];
  const seenInstances = new Set<string>();

  for (const entry of list) {
    if (typeof entry !== "object" || entry === null) {
      return { ok: false, error: "Indicator entry must be an object." };
    }
    const obj = entry as Record<string, unknown>;
    if (typeof obj.id !== "string" || !obj.id.trim()) {
      return { ok: false, error: "Indicator entry missing valid id." };
    }
    if (typeof obj.instance_id !== "string" || !obj.instance_id.trim()) {
      return { ok: false, error: "Indicator entry missing valid instance_id." };
    }
    if (seenInstances.has(obj.instance_id)) {
      return {
        ok: false,
        error: `Duplicate instance_id "${obj.instance_id}".`,
      };
    }
    seenInstances.add(obj.instance_id);

    const rawParams = obj.params;
    if (
      typeof rawParams !== "object" ||
      rawParams === null ||
      Array.isArray(rawParams)
    ) {
      return { ok: false, error: "Indicator params must be an object." };
    }
    const params: Record<string, number | string | boolean> = {};
    for (const [k, v] of Object.entries(rawParams as Record<string, unknown>)) {
      if (
        (typeof v === "number" && Number.isFinite(v)) ||
        typeof v === "string" ||
        typeof v === "boolean"
      ) {
        params[k] = v;
      } else {
        return {
          ok: false,
          error: `Unsupported parameter value for "${k}".`,
        };
      }
    }

    const placement = obj.placement === "pane" ? "pane" : "overlay";
    const visible = typeof obj.visible === "boolean" ? obj.visible : true;
    parsed.push({
      id: obj.id,
      instance_id: obj.instance_id,
      params,
      placement,
      visible,
    });
  }

  return { ok: true, indicators: parsed };
}
