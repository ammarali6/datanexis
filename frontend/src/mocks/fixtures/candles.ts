import type { Candle, FeatureRow, Timeframe } from "../../api/types";

export const MOCK_DATASET_VERSION = "2026-11-28";
export const MOCK_AS_OF_UTC = "2026-11-28T21:00:00Z";

const TIMEFRAME_MS: Record<Timeframe, number> = {
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildSyntheticCandles(
  symbol: string,
  timeframe: Timeframe,
  count = 160,
  endIso = MOCK_AS_OF_UTC,
): Candle[] {
  const stepMs = TIMEFRAME_MS[timeframe];
  const parsedEnd = Date.parse(endIso);
  const endMs = Number.isNaN(parsedEnd)
    ? Date.parse(MOCK_AS_OF_UTC)
    : parsedEnd;
  // Last closed candle opens one interval before `as_of`
  const lastOpenMs =
    Math.floor((endMs - stepMs) / stepMs) * stepMs;

  const basePrice = symbol.startsWith("ETH") ? 3420 : 94800;
  const amp = symbol.startsWith("ETH") ? 45 : 950;
  const volBase = symbol.startsWith("ETH") ? 4200 : 1250;

  const rows: Candle[] = [];
  let prevClose = basePrice - amp * 0.4;

  for (let i = 0; i < count; i += 1) {
    const offset = count - 1 - i;
    const openMs = lastOpenMs - offset * stepMs;
    const wave =
      Math.sin(i * 0.14) * amp * 0.55 +
      Math.cos(i * 0.05) * amp * 0.35 +
      (i / count) * amp * 0.45;
    const open = round2(prevClose);
    const close = round2(basePrice + wave);
    const wickUp = round2(Math.abs(Math.sin(i * 0.7)) * amp * 0.16 + amp * 0.04);
    const wickDown = round2(Math.abs(Math.cos(i * 0.9)) * amp * 0.16 + amp * 0.04);
    const high = round2(Math.max(open, close) + wickUp);
    const low = round2(Math.min(open, close) - wickDown);
    const volume = round2(volBase * (0.7 + Math.abs(Math.sin(i * 0.33)) * 1.15));

    rows.push({
      timestamp: new Date(openMs).toISOString(),
      open,
      high,
      low,
      close,
      volume,
    });
    prevClose = close;
  }

  return rows;
}

export function buildSyntheticFeatures(candles: Candle[]): FeatureRow[] {
  return candles.map((candle, idx) => ({
    ...candle,
    ema_20: idx >= 19 ? round2(candle.close * 0.996) : null,
    ema_50: idx >= 49 ? round2(candle.close * 0.991) : null,
    rsi_14: idx >= 14 ? round2(48 + Math.sin(idx * 0.25) * 14) : null,
    atr_14: idx >= 14 ? round2(candle.close * 0.0085) : null,
  }));
}
