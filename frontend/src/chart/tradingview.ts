import type { Timeframe } from "../api/types";

const symbols = {
  "BTC/USDT": "BINANCE:BTCUSDT",
  "ETH/USDT": "BINANCE:ETHUSDT",
} as const;

const intervals: Record<Timeframe, string> = {
  "5m": "5",
  "15m": "15",
  "1h": "60",
  "4h": "240",
  "1d": "D",
};

export function getTradingViewSymbol(symbol: string): string | null {
  return symbols[symbol as keyof typeof symbols] ?? null;
}

export function getTradingViewInterval(timeframe: Timeframe): string {
  return intervals[timeframe];
}
