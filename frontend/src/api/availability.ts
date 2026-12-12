import type {
  SymbolAvailability,
  SymbolsAvailabilityResponse,
  Timeframe,
  TimeframeAvailability,
} from "./types";

export function getSymbolAvailability(
  availability: SymbolsAvailabilityResponse | null,
  symbol: string,
): SymbolAvailability | null {
  if (!availability) return null;
  return availability.symbols.find((item) => item.symbol === symbol) ?? null;
}

export function getTimeframeAvailability(
  availability: SymbolsAvailabilityResponse | null,
  symbol: string,
  timeframe: Timeframe,
): TimeframeAvailability | null {
  const sym = getSymbolAvailability(availability, symbol);
  if (!sym) return null;
  return sym.timeframes.find((item) => item.timeframe === timeframe) ?? null;
}

export function getMissingTimeframes(
  availability: SymbolsAvailabilityResponse | null,
  symbol: string,
): Timeframe[] {
  const sym = getSymbolAvailability(availability, symbol);
  if (!sym) return [];
  return sym.timeframes
    .filter((item) => !item.available)
    .map((item) => item.timeframe);
}

export function formatTimeframeBounds(
  tfAvail: TimeframeAvailability | null,
): string {
  if (!tfAvail) return "Availability metadata unavailable";
  if (!tfAvail.available || !tfAvail.earliest_closed_at || !tfAvail.latest_closed_at) {
    return "No local closed history installed";
  }
  return `${tfAvail.earliest_closed_at} to ${tfAvail.latest_closed_at}`;
}
