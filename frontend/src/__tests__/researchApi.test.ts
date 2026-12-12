import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveApiClient } from "../api/client";
import {
  indicatorSetStorageItemId,
  MAX_SAVED_INDICATORS,
  parseSavedIndicatorSet,
} from "../indicators/types";
import { MockDataService } from "../mocks/mockClient";
import {
  dailyBiasUnavailable,
  dailyStatisticsLowN,
  fractalsInsufficient,
} from "../mocks/fixtures/research";

describe("v0.50 research API client endpoints and contracts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends exact query parameters for v0.50 research routes and indicator_sets storage", async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new LiveApiClient(async () => "test-supabase-access");

    await client.getDailyStatistics({
      symbol: "BTC/USDT",
      t: "2025-06-30T12:00:00Z",
      min_volatility_pct: 1.5,
      max_volatility_pct: 4.0,
      target_atr: 1.5,
    });
    await client.getDailyBias({
      symbol: "BTC/USDT",
      t: "2025-06-30T00:00:00Z",
    });
    await client.getBiasCheck({
      symbol: "BTC/USDT",
      direction: "long",
      entered_at: "2024-06-30T12:00:00Z",
      entry_price: 60000,
      target_atr: 1,
      invalidation_atr: 1,
      horizon: 24,
    });
    await client.getKeyLevels({
      symbol: "BTC/USDT",
      t: "2025-06-30T12:00:00Z",
      include_optional_fibonacci: true,
    });
    await client.getVolumeProfile({
      symbol: "BTC/USDT",
      timeframe: "4h",
      lookback_days: 30,
      bin_count: 48,
      value_area_fraction: 0.7,
    });
    await client.getFractals({
      symbol: "BTC/USDT",
      timeframe: "1h",
      t: "2025-06-30T12:00:00Z",
    });
    await client.getExplain({
      symbol: "BTC/USDT",
      timeframe: "1h",
      include_context: false,
    });
    await client.getIndicators();
    await client.postIndicatorSeries({
      symbol: "BTC/USDT",
      timeframe: "1h",
      limit: 500,
      end: "2025-06-30T12:00:00Z",
      indicators: [{ id: "ema", instance_id: "ema-20", params: { period: 20 } }],
    });
    await client.postExplainIndicators({
      symbol: "BTC/USDT",
      timeframe: "1h",
      as_of: "2025-06-30T12:00:00Z",
      indicators: [{ id: "ema", instance_id: "ema-20", params: { period: 20 } }],
    });

    expect(calledUrls[0]).toBe(
      "/api/statistics/daily?symbol=BTC%2FUSDT&t=2025-06-30T12%3A00%3A00Z&min_volatility_pct=1.5&max_volatility_pct=4&target_atr=1.5",
    );
    expect(calledUrls[1]).toBe(
      "/api/bias/daily?symbol=BTC%2FUSDT&t=2025-06-30T00%3A00%3A00Z",
    );
    expect(calledUrls[2]).toBe(
      "/api/bias/check?symbol=BTC%2FUSDT&direction=long&entered_at=2024-06-30T12%3A00%3A00Z&entry_price=60000&target_atr=1&invalidation_atr=1&horizon=24",
    );
    expect(calledUrls[3]).toBe(
      "/api/levels/key?symbol=BTC%2FUSDT&t=2025-06-30T12%3A00%3A00Z&include_optional_fibonacci=true",
    );
    expect(calledUrls[4]).toBe(
      "/api/levels/profile?symbol=BTC%2FUSDT&timeframe=4h&lookback_days=30&bin_count=48&value_area_fraction=0.7",
    );
    expect(calledUrls[5]).toBe(
      "/api/fractals?symbol=BTC%2FUSDT&timeframe=1h&t=2025-06-30T12%3A00%3A00Z",
    );
    expect(calledUrls[6]).toBe(
      "/api/explain?symbol=BTC%2FUSDT&timeframe=1h&include_context=false",
    );
    expect(calledUrls[7]).toBe("/api/indicators");
    expect(calledUrls[8]).toBe("/api/indicators/series");
    expect(calledUrls[9]).toBe("/api/explain/indicators");
  });

  it("propagates real 404/422 indicator errors without falling back to mocks", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "5m partition missing" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ detail: 'MACD "fast" must be smaller than "slow".' }),
          { status: 422, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const client = new LiveApiClient(async () => "test-supabase-access");
    await expect(
      client.postIndicatorSeries({
        symbol: "BTC/USDT",
        timeframe: "5m",
        indicators: [{ id: "ema", instance_id: "ema-1", params: { period: 20 } }],
      }),
    ).rejects.toMatchObject({
      kind: "missing-dataset",
      status: 404,
      detail: "5m partition missing",
    });

    await expect(
      client.postExplainIndicators({
        symbol: "BTC/USDT",
        timeframe: "1h",
        indicators: [
          {
            id: "macd",
            instance_id: "macd-1",
            params: { fast: 26, slow: 12, signal: 9 },
          },
        ],
      }),
    ).rejects.toMatchObject({
      kind: "validation",
      status: 422,
      detail: 'MACD "fast" must be smaller than "slow".',
    });
  });
});

describe("MockDataService v0.50 research contracts and indicator_sets isolation", () => {
  it("preserves null daily-bias prediction, insufficient-evidence N<30, and 1h fractal bounds", async () => {
    const svc = new MockDataService("success");

    const bias = await svc.getDailyBias({ symbol: "BTC/USDT" });
    expect(bias.prediction_probability_bullish).toBeNull();
    expect(bias.model_status).toBe("not_trained");
    expect(bias.baselines).toHaveLength(2);

    const lowNStats = await svc.getDailyStatistics({
      symbol: "BTC/USDT",
      min_volatility_pct: 2.0,
      max_volatility_pct: 2.1,
    });
    expect(lowNStats.status).toBe("insufficient_evidence");
    expect(lowNStats.bullish_close.rate).toBeNull();

    const defaultFibs = await svc.getKeyLevels({
      symbol: "BTC/USDT",
      include_optional_fibonacci: false,
    });
    expect(defaultFibs.fibonacci.levels).toHaveLength(3);
    const allFibs = await svc.getKeyLevels({
      symbol: "BTC/USDT",
      include_optional_fibonacci: true,
    });
    expect(allFibs.fibonacci.levels).toHaveLength(6);

    const profile = await svc.getVolumeProfile({
      symbol: "ETH/USDT",
      timeframe: "4h",
    });
    expect(profile.volume_conservation_error).toBe(0);
    expect(profile.bins.length).toBeGreaterThan(0);

    const fractals = await svc.getFractals({
      symbol: "BTC/USDT",
      timeframe: "1h",
    });
    expect(fractals.label.toLowerCase()).toContain("not forecasts");

    await expect(
      svc.getFractals({ symbol: "BTC/USDT", timeframe: "4h" }),
    ).rejects.toMatchObject({ kind: "validation", status: 422 });

    await expect(
      svc.getBiasCheck({
        symbol: "BTC/USDT",
        direction: "long",
        entered_at: "2024-06-30T12:00:00Z",
        entry_price: 0,
      }),
    ).rejects.toMatchObject({ kind: "validation", status: 422 });

    await expect(
      svc.postIndicatorSeries({
        symbol: "BTC/USDT",
        timeframe: "1h",
        indicators: [
          {
            id: "macd",
            instance_id: "macd-1",
            params: { fast: 26, slow: 12, signal: 9 },
          },
        ],
      }),
    ).rejects.toMatchObject({ kind: "validation", status: 422 });

    await expect(
      svc.postExplainIndicators({
        symbol: "BTC/USDT",
        timeframe: "1h",
        indicators: Array.from({ length: MAX_SAVED_INDICATORS + 1 }, (_, i) => ({
          id: "ema",
          instance_id: `ema-${i}`,
          params: { period: 20 },
        })),
      }),
    ).rejects.toMatchObject({ kind: "validation", status: 422 });
  });

  it("includes contract-specified synthetic low-N/unavailable fixtures", () => {
    expect(dailyStatisticsLowN.status).toBe("insufficient_evidence");
    expect(dailyStatisticsLowN.bullish_close.rate).toBeNull();
    expect(dailyBiasUnavailable.prediction_probability_bullish).toBeNull();
    expect(fractalsInsufficient.status).toBe("insufficient_evidence");
    expect(fractalsInsufficient.label.toLowerCase()).toContain("not forecasts");
  });

  it("isolates saved indicator_sets per user and includes them in account export", async () => {
    const svc = new MockDataService("authenticated-user");
    await svc.saveAccountData("indicator_sets", "BTCUSDT-1h", {
      indicators: [{ id: "ema", instance_id: "ema-1", params: { period: 20 } }],
    });

    const exported = await svc.exportAccount();
    expect(exported.data.indicator_sets).toHaveLength(1);
    expect(exported.data.indicator_sets[0]?.id).toBe("BTCUSDT-1h");

    svc.setScenario("admin");
    const adminExport = await svc.exportAccount();
    expect(adminExport.data.indicator_sets).toHaveLength(0);
  });
});

describe("Saved indicator_sets payload validation", () => {
  it("validates well-formed indicator sets and rejects malformed or duplicate entries", () => {
    expect(indicatorSetStorageItemId("BTC/USDT", "1h")).toBe("BTCUSDT-1h");

    const ok = parseSavedIndicatorSet({
      indicators: [
        {
          id: "ema",
          instance_id: "ema-20",
          params: { period: 20 },
          visible: true,
          placement: "overlay",
        },
      ],
    });
    expect(ok.ok).toBe(true);

    const dup = parseSavedIndicatorSet({
      indicators: [
        { id: "ema", instance_id: "ema-1", params: { period: 20 } },
        { id: "ema", instance_id: "ema-1", params: { period: 50 } },
      ],
    });
    expect(dup.ok).toBe(false);

    const badParam = parseSavedIndicatorSet({
      indicators: [
        { id: "ema", instance_id: "ema-1", params: { period: { nested: 1 } } },
      ],
    });
    expect(badParam.ok).toBe(false);

    const oversized = parseSavedIndicatorSet({
      indicators: Array.from({ length: MAX_SAVED_INDICATORS + 1 }, (_, i) => ({
        id: "ema",
        instance_id: `ema-${i}`,
        params: { period: 20 },
      })),
    });
    expect(oversized.ok).toBe(false);
  });
});
