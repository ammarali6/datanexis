import { describe, expect, it, vi } from "vitest";

vi.mock("klinecharts", () => ({
  init: vi.fn(),
  dispose: vi.fn(),
  registerIndicator: vi.fn(),
  registerOverlay: vi.fn(),
}));

import {
  getIndicatorAdapter,
  listIndicatorAdapters,
} from "../indicators/registry";
import {
  MAX_INDICATOR_INSTANCES,
  validateIndicatorParams,
  validateIndicatorSelections,
} from "../indicators/types";
import { MOCK_INDICATOR_REGISTRY } from "../mocks/fixtures/indicators";
import { listCandlePresets, listCanvasThemes } from "../themes/registry";
import { normalizeSavedLayout } from "../widgets/layout";
import { listWidgets } from "../widgets/registry";

describe("One-file discovery registries (indicators, themes, widgets)", () => {
  it("discovers all 6 indicator adapters without client calculation formulas", () => {
    const ids = listIndicatorAdapters().map((a) => a.id).sort();
    expect(ids).toEqual(["atr", "bollinger", "ema", "macd", "rsi", "volume"]);

    const emaDef = MOCK_INDICATOR_REGISTRY.indicators.find(
      (i) => i.id === "ema",
    )!;
    expect(validateIndicatorParams(emaDef, { period: 20 })).toBeNull();
    expect(validateIndicatorParams(emaDef, { period: 0 })).toContain(
      "at least 1",
    );
    expect(validateIndicatorParams(emaDef, { period: 12.5 })).toContain(
      "whole integer",
    );
    expect(validateIndicatorParams(emaDef, { period: 20, extra: 1 })).toContain(
      "Unsupported parameter(s)",
    );
    expect(getIndicatorAdapter("ema")?.defaultPlacement).toBe("overlay");

    const macdDef = MOCK_INDICATOR_REGISTRY.indicators.find(
      (i) => i.id === "macd",
    )!;
    expect(
      validateIndicatorParams(macdDef, { fast: 12, slow: 26, signal: 9 }),
    ).toBeNull();
    expect(
      validateIndicatorParams(macdDef, { fast: 26, slow: 12, signal: 9 }),
    ).toContain("smaller than");

    const dupCheck = validateIndicatorSelections(
      MOCK_INDICATOR_REGISTRY.indicators,
      [
        { id: "ema", instance_id: "ema-1", params: { period: 20 } },
        { id: "ema", instance_id: "ema-1", params: { period: 50 } },
      ],
    );
    expect(dupCheck.itemErrors.get("ema-1")).toContain("Duplicate");

    const maxCheck = validateIndicatorSelections(
      MOCK_INDICATOR_REGISTRY.indicators,
      Array.from({ length: MAX_INDICATOR_INSTANCES + 1 }, (_, i) => ({
        id: "ema",
        instance_id: `ema-${i}`,
        params: { period: 20 },
      })),
    );
    expect(maxCheck.listError).toContain(`At most ${MAX_INDICATOR_INSTANCES}`);
  });

  it("discovers 4 canvas themes and 4 candle presets", () => {
    const canvasIds = listCanvasThemes().map((t) => t.id);
    expect(canvasIds).toEqual(["midnight", "slate", "paper", "high-contrast"]);

    const candleIds = listCandlePresets().map((c) => c.id);
    expect(candleIds).toEqual([
      "classic",
      "color-safe",
      "monochrome",
      "teal-rose",
    ]);
  });

  it("discovers all widgets including v0.50 research panels and safely ignores unknown saved widget IDs", () => {
    const widgets = listWidgets();
    const widgetIds = widgets.map((w) => w.id);
    expect(widgetIds).toContain("price-chart");
    expect(widgetIds).toContain("watchlist");
    expect(widgetIds).toContain("daily-statistics");
    expect(widgetIds).toContain("key-levels");
    expect(widgetIds).toContain("bias-research");
    expect(widgetIds).toContain("fractals");

    const normalized = normalizeSavedLayout(
      {
        items: [
          { id: "retired-widget-v0", visible: true },
          { id: "watchlist", visible: false },
          { id: "price-chart", visible: true, heightPx: 640 },
        ],
      },
      widgets,
    );

    expect(normalized.ignoredUnknownIds).toEqual(["retired-widget-v0"]);
    expect(normalized.items[0]).toEqual({
      id: "watchlist",
      visible: false,
      heightPx: undefined,
    });
    expect(normalized.items[1]).toEqual({
      id: "price-chart",
      visible: true,
      heightPx: 640,
    });
    expect(normalized.items).toHaveLength(widgets.length);
  });
});
