import { describe, expect, it } from "vitest";
import {
  getTradingViewInterval,
  getTradingViewSymbol,
} from "../chart/tradingview";

describe("TradingView display-only configuration", () => {
  it("maps the supported dashboard symbols to Binance symbols", () => {
    expect(getTradingViewSymbol("BTC/USDT")).toBe("BINANCE:BTCUSDT");
    expect(getTradingViewSymbol("ETH/USDT")).toBe("BINANCE:ETHUSDT");
    expect(getTradingViewSymbol("SOL/USDT")).toBeNull();
  });

  it("maps every Datanexis timeframe to its TradingView interval", () => {
    expect(getTradingViewInterval("5m")).toBe("5");
    expect(getTradingViewInterval("15m")).toBe("15");
    expect(getTradingViewInterval("1h")).toBe("60");
    expect(getTradingViewInterval("4h")).toBe("240");
    expect(getTradingViewInterval("1d")).toBe("D");
  });
});
