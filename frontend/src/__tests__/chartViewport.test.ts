import { describe, expect, it } from "vitest";
import {
  buildBackendIndicatorLookup,
  resolveBackendIndicatorCalc,
} from "../chart/indicatorLookup";
import {
  CHART_BAR_SPACE_LIMIT,
  clampZoomStep,
  computeFitAllViewport,
  computeRecentViewport,
  DEFAULT_RECENT_BARS,
} from "../chart/viewport";

describe("KLineCharts readable viewport and zoom calculations", () => {
  it("computes a ~100-bar recent viewport when 500 bars are loaded", () => {
    const vp = computeRecentViewport(1000, 500);
    expect(vp.targetVisibleBars).toBe(DEFAULT_RECENT_BARS);
    expect(vp.rightOffsetPx).toBe(48);
    expect(vp.barSpace).toBeCloseTo((1000 - 48) / 100, 2);
    expect(vp.barSpace).toBeGreaterThanOrEqual(CHART_BAR_SPACE_LIMIT.min);
    expect(vp.barSpace).toBeLessThanOrEqual(CHART_BAR_SPACE_LIMIT.max);
  });

  it("adapts cleanly when fewer than 100 bars are loaded", () => {
    const vp = computeRecentViewport(800, 35);
    expect(vp.targetVisibleBars).toBe(35);
    expect(vp.barSpace).toBeGreaterThan(15);
    expect(vp.barSpace).toBeLessThanOrEqual(CHART_BAR_SPACE_LIMIT.max);
  });

  it("fits all 500 loaded bars inside the visible width", () => {
    const all = computeFitAllViewport(900, 500);
    expect(all.rightOffsetPx).toBe(12);
    expect(all.barSpace).toBeCloseTo((900 - 12) / 500, 3);
    expect(all.barSpace).toBeGreaterThanOrEqual(CHART_BAR_SPACE_LIMIT.min);

    // Extremely narrow containers still clamp safely inside barSpaceLimit
    const tiny = computeFitAllViewport(120, 5000);
    expect(tiny.barSpace).toBe(CHART_BAR_SPACE_LIMIT.min);
  });

  it("clamps zoom steps within CHART_BAR_SPACE_LIMIT", () => {
    expect(clampZoomStep(10, 1.25)).toBeCloseTo(12.5);
    expect(clampZoomStep(10, 0.8)).toBeCloseTo(8);
    expect(clampZoomStep(CHART_BAR_SPACE_LIMIT.max, 1.5)).toBe(
      CHART_BAR_SPACE_LIMIT.max,
    );
    expect(clampZoomStep(CHART_BAR_SPACE_LIMIT.min, 0.5)).toBe(
      CHART_BAR_SPACE_LIMIT.min,
    );
  });
});

describe("Backend indicator lookup alignment for KLineCharts", () => {
  it("aligns UTC points and null warm-ups into a plain-object dictionary surviving shallow object cloning", () => {
    const lookup = buildBackendIndicatorLookup({
      indicator_id: "macd",
      instance_id: "macd-1",
      outputs: [
        {
          output_id: "macd",
          points: [
            { timestamp: "2025-06-30T05:00:00Z", value: null },
            { timestamp: "2025-06-30T06:00:00Z", value: 124.5 },
          ],
        },
        {
          output_id: "histogram",
          points: [
            { timestamp: "2025-06-30T05:00:00Z", value: null },
            { timestamp: "2025-06-30T06:00:00Z", value: -18.25 },
          ],
        },
      ],
    });

    // Simulate KLineCharts' pickDefined/clone plain-object copy
    const cloned = JSON.parse(JSON.stringify(lookup)) as unknown;
    const dataList = [
      {
        timestamp: Date.parse("2025-06-30T05:00:00Z"),
        open: 100,
        high: 101,
        low: 99,
        close: 100,
      },
      {
        timestamp: Date.parse("2025-06-30T06:00:00Z"),
        open: 100,
        high: 102,
        low: 99,
        close: 101,
      },
    ];

    const resolved = resolveBackendIndicatorCalc(dataList, cloned);
    expect(resolved).toEqual([
      { macd: null, histogram: null },
      { macd: 124.5, histogram: -18.25 },
    ]);
  });
});
