import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatTimeframeBounds,
  getMissingTimeframes,
  getSymbolAvailability,
  getTimeframeAvailability,
} from "../api/availability";
import { LiveApiClient } from "../api/client";
import { isDatanexisApiError } from "../api/errors";
import {
  buildSyntheticSymbolsAvailability,
  MOCK_AS_OF_UTC,
  MOCK_HISTORY_CUTOFF_UTC,
} from "../mocks/fixtures/candles";
import { profileReactionsInsufficient } from "../mocks/fixtures/research";
import { MockDataService } from "../mocks/mockClient";

describe("GET /symbols/availability and GET /levels/profile/reactions", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts installed vs missing timeframes and formats closed-candle bounds", () => {
    const avail = buildSyntheticSymbolsAvailability({ missing5m: true });
    const btc = getSymbolAvailability(avail, "BTC/USDT");
    expect(btc?.available_timeframes).toEqual(["15m", "1h", "4h", "1d"]);
    expect(getMissingTimeframes(avail, "BTC/USDT")).toEqual(["5m"]);

    const tf5m = getTimeframeAvailability(avail, "BTC/USDT", "5m");
    expect(tf5m?.available).toBe(false);
    expect(formatTimeframeBounds(tf5m)).toBe("No local closed history installed");

    const tf1h = getTimeframeAvailability(avail, "BTC/USDT", "1h");
    expect(tf1h?.available).toBe(true);
    expect(formatTimeframeBounds(tf1h)).toBe(
      `2024-01-01T00:00:00Z to ${MOCK_AS_OF_UTC}`,
    );
    expect(Date.parse(tf1h!.latest_closed_at!)).toBeLessThanOrEqual(
      Date.parse(avail.history_cutoff),
    );
  });

  it("calls live /symbols/availability and preserves explicit 404 handling on /candles", async () => {
    const availPayload = buildSyntheticSymbolsAvailability({ missing5m: true });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(availPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            detail: "No 5m candle history is available for BTC/USDT at the requested cutoff.",
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const client = new LiveApiClient(async () => null);
    const availability = await client.getSymbolsAvailability();
    expect(availability.history_cutoff).toBe(MOCK_HISTORY_CUTOFF_UTC);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/symbols/availability",
      expect.any(Object),
    );

    try {
      await client.getCandles({ symbol: "BTC/USDT", timeframe: "5m" });
      expect.unreachable("Expected 404 error");
    } catch (err) {
      expect(isDatanexisApiError(err)).toBe(true);
      if (isDatanexisApiError(err)) {
        expect(err.status).toBe(404);
        expect(err.kind).toBe("missing-dataset");
      }
    }
  });

  it("calls live /levels/profile/reactions with exact query parameters and returns backend scores verbatim", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify(profileReactionsInsufficient), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new LiveApiClient(async () => null);
    const res = await client.getProfileReactions({
      symbol: "BTC/USDT",
      timeframe: "4h",
      t: "2025-06-30T12:00:00Z",
      lookback_days: 30,
      bin_count: 48,
      value_area_fraction: 0.7,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = String(fetchMock.mock.calls[0]?.[0] ?? "");
    expect(requestedUrl).toContain("/api/levels/profile/reactions?");
    expect(requestedUrl).toContain("symbol=BTC%2FUSDT");
    expect(requestedUrl).toContain("timeframe=4h");
    expect(requestedUrl).toContain("t=2025-06-30T12%3A00%3A00Z");
    expect(requestedUrl).toContain("lookback_days=30");
    expect(requestedUrl).toContain("bin_count=48");
    expect(requestedUrl).toContain("value_area_fraction=0.7");

    expect(res.status).toBe("insufficient_evidence");
    expect(res.scores[0]?.label).toBe("POC");
    expect(res.scores[0]?.positive_rate).toBeNull();
    expect(res.scores[0]?.ci_low).toBeNull();
    expect(res.scores[0]?.ci_high).toBeNull();
  });

  it("supports availability and profile reactions in explicit mock mode", async () => {
    const service = new MockDataService("missing-5m");
    const avail = await service.getSymbolsAvailability();
    expect(getMissingTimeframes(avail, "BTC/USDT")).toEqual(["5m"]);
    await expect(
      service.getCandles({ symbol: "BTC/USDT", timeframe: "5m" }),
    ).rejects.toThrow(/not installed/);

    service.setScenario("success");
    const reactionsOk = await service.getProfileReactions({
      symbol: "BTC/USDT",
      timeframe: "4h",
      t: "2025-06-30T12:00:00Z",
      lookback_days: 30,
    });
    expect(reactionsOk.as_of).toBe("2025-06-30T12:00:00Z");
    expect(reactionsOk.scores.map((s) => s.label)).toEqual(["POC", "VAH", "VAL"]);
    const valScore = reactionsOk.scores.find((s) => s.label === "VAL");
    expect(valScore?.status).toBe("insufficient_evidence");
    expect(valScore?.positive_rate).toBeNull();

    const reactionsLow = await service.getProfileReactions({
      symbol: "ETH/USDT",
      timeframe: "1d",
      lookback_days: 14,
    });
    expect(reactionsLow.status).toBe("insufficient_evidence");
    expect(reactionsLow.scores.every((s) => s.positive_rate === null)).toBe(true);
  });
});
