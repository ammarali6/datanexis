import { describe, expect, it } from "vitest";
import { toUtcIso } from "../api/client";
import { classifyHttpError, extractApiDetail } from "../api/errors";

describe("API error classification and UTC helpers", () => {
  it("classifies 404 on /candles as missing-dataset", () => {
    const err = classifyHttpError(
      404,
      "No 5m data found for BTC/USDT",
      "/candles?symbol=BTC/USDT&timeframe=5m",
    );
    expect(err.kind).toBe("missing-dataset");
    expect(err.status).toBe(404);
  });

  it("classifies 404 on unsupported market separately", () => {
    const err = classifyHttpError(404, "Unsupported pair", "/candles");
    expect(err.kind).toBe("unsupported-market");
  });

  it("classifies 404 on indicator endpoints as missing-dataset or unsupported-market", () => {
    expect(
      classifyHttpError(
        404,
        "Local 5m candle history is missing",
        "/indicators/series",
      ).kind,
    ).toBe("missing-dataset");
    expect(
      classifyHttpError(
        404,
        "Unknown symbol: SOL/USDT",
        "/explain/indicators",
      ).kind,
    ).toBe("unsupported-market");
    expect(
      classifyHttpError(
        422,
        'MACD "fast" must be smaller than "slow".',
        "/indicators/series",
      ).kind,
    ).toBe("validation");
  });

  it("extracts string and Pydantic array error details", () => {
    expect(extractApiDetail({ detail: "Invalid credentials" }, 401, "")).toBe(
      "Invalid credentials",
    );
    expect(
      extractApiDetail(
        {
          detail: [
            {
              type: "value_error",
              loc: ["body", "password"],
              msg: "String should have at least 12 characters",
            },
          ],
        },
        422,
        "",
      ),
    ).toBe("password: String should have at least 12 characters");
  });

  it("converts valid local time strings to UTC ISO-8601", () => {
    const iso = toUtcIso("2026-11-28T21:00:00Z");
    expect(iso).toBe("2026-11-28T21:00:00.000Z");
    expect(toUtcIso("")).toBeUndefined();
    expect(toUtcIso("not-a-date")).toBeUndefined();
  });
});
