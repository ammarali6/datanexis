import { describe, expect, it } from "vitest";
import {
  MOCK_AS_OF_UTC,
  MOCK_DATASET_VERSION,
  MOCK_HISTORY_CUTOFF_UTC,
  SAFE_MOCK_CUTOFF_UTC,
} from "../mocks/fixtures/candles";
import {
  biasCheckHistorySynthetic,
  dailyBiasUnavailable,
  dailyStatisticsLowN,
  fractalsInsufficient,
  profileReactionsInsufficient,
} from "../mocks/fixtures/research";
import { MockDataService } from "../mocks/mockClient";

const SAFE_CUTOFF_MS = Date.parse("2025-06-30T23:00:00Z");
const SAFE_CUTOFF_DATE = "2025-06-30";

const ISO_TIMESTAMP_RE =
  /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g;
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/g;

function assertAllDatesAtOrBefore(
  payload: unknown,
  maxMs: number,
  maxDate: string,
  path = "root",
): void {
  if (typeof payload === "string") {
    const timestamps = payload.match(ISO_TIMESTAMP_RE) ?? [];
    for (const ts of timestamps) {
      const ms = Date.parse(ts);
      expect(
        ms,
        `Timestamp "${ts}" at ${path} exceeds safe cutoff ${new Date(maxMs).toISOString()}`,
      ).toBeLessThanOrEqual(maxMs);
    }
    const withoutTimestamps = payload.replace(ISO_TIMESTAMP_RE, "");
    const dates = withoutTimestamps.match(ISO_DATE_RE) ?? [];
    for (const dateStr of dates) {
      expect(
        dateStr <= maxDate,
        `Date "${dateStr}" at ${path} exceeds safe cutoff date ${maxDate}`,
      ).toBe(true);
    }
    return;
  }

  if (Array.isArray(payload)) {
    payload.forEach((item, idx) =>
      assertAllDatesAtOrBefore(item, maxMs, maxDate, `${path}[${idx}]`),
    );
    return;
  }

  if (payload !== null && typeof payload === "object") {
    for (const [key, value] of Object.entries(payload)) {
      assertAllDatesAtOrBefore(value, maxMs, maxDate, `${path}.${key}`);
    }
  }
}

describe("Mock fixture and MockDataService safe cutoff compliance", () => {
  it("uses a clearly synthetic dataset version and default as-of <= 2025-06-30T23:00:00Z", () => {
    expect(SAFE_MOCK_CUTOFF_UTC).toBe("2025-06-30T23:00:00Z");
    expect(MOCK_DATASET_VERSION).not.toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(MOCK_DATASET_VERSION.toLowerCase()).toContain("mock");
    expect(Date.parse(MOCK_AS_OF_UTC)).toBeLessThanOrEqual(SAFE_CUTOFF_MS);
    expect(Date.parse(MOCK_HISTORY_CUTOFF_UTC)).toBeLessThanOrEqual(
      SAFE_CUTOFF_MS,
    );
  });

  it("keeps all default MockDataService outputs and static fixtures at or before 2025-06-30T23:00:00Z", async () => {
    const service = new MockDataService("success");

    const payloads = await Promise.all([
      service.getSymbolsAvailability(),
      service.getCandles({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getCandles({ symbol: "ETH/USDT", timeframe: "4h" }),
      service.getFeatures({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getZones({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getAnalogs({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getEvidence({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getExplain({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.postIndicatorSeries({
        symbol: "BTC/USDT",
        timeframe: "1h",
        indicators: [
          { id: "ema", instance_id: "ema-20", params: { period: 20 } },
          { id: "rsi", instance_id: "rsi-14", params: { period: 14 } },
        ],
      }),
      service.postExplainIndicators({
        symbol: "BTC/USDT",
        timeframe: "1h",
        indicators: [
          { id: "ema", instance_id: "ema-20", params: { period: 20 } },
        ],
      }),
      service.getDailyStatistics({ symbol: "BTC/USDT" }),
      service.getDailyBias({ symbol: "BTC/USDT" }),
      service.getBiasCheck({
        symbol: "BTC/USDT",
        direction: "long",
        entered_at: "2024-06-30T12:00:00Z",
        entry_price: 60000,
      }),
      service.getKeyLevels({
        symbol: "BTC/USDT",
        include_optional_fibonacci: true,
      }),
      service.getVolumeProfile({ symbol: "BTC/USDT", timeframe: "4h" }),
      service.getProfileReactions({ symbol: "BTC/USDT", timeframe: "4h" }),
      service.getFractals({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getModelPredict({ symbol: "BTC/USDT", timeframe: "1h" }),
      service.getModelValidation({ symbol: "BTC/USDT" }),
    ]);

    for (const payload of payloads) {
      assertAllDatesAtOrBefore(payload, SAFE_CUTOFF_MS, SAFE_CUTOFF_DATE);
    }

    assertAllDatesAtOrBefore(
      {
        dailyStatisticsLowN,
        dailyBiasUnavailable,
        fractalsInsufficient,
        profileReactionsInsufficient,
        biasCheckHistorySynthetic,
      },
      SAFE_CUTOFF_MS,
      SAFE_CUTOFF_DATE,
    );
  });

  it("derives key-level anchors, volume-profile range, and analogs from an earlier replay asOf", async () => {
    const service = new MockDataService("success");
    const replayAsOf = "2025-03-15T12:00:00Z";
    const replayMs = Date.parse(replayAsOf);
    const replayDate = "2025-03-15";

    const [keyLevels, profile, reactions, analogs, stats] = await Promise.all([
      service.getKeyLevels({
        symbol: "BTC/USDT",
        t: replayAsOf,
        include_optional_fibonacci: true,
      }),
      service.getVolumeProfile({
        symbol: "BTC/USDT",
        timeframe: "4h",
        t: replayAsOf,
        lookback_days: 30,
      }),
      service.getProfileReactions({
        symbol: "BTC/USDT",
        timeframe: "4h",
        t: replayAsOf,
        lookback_days: 30,
      }),
      service.getAnalogs({
        symbol: "BTC/USDT",
        timeframe: "1h",
        t: replayAsOf,
      }),
      service.getDailyStatistics({
        symbol: "BTC/USDT",
        t: replayAsOf,
      }),
    ]);

    assertAllDatesAtOrBefore(
      { keyLevels, profile, reactions, analogs, stats },
      replayMs,
      replayDate,
    );
  });
});
