import type { CandlePresetDescriptor } from "./types";

export const preset: CandlePresetDescriptor = {
  kind: "candle",
  id: "classic",
  name: "Classic green / red",
  description: "Hollow green bullish candles and solid red bearish candles.",
  candleType: "candle_up_stroke",
  directionCue: "▲ Up = hollow green · ▼ Down = solid red",
  dark: {
    upColor: "#22c55e",
    downColor: "#ef4444",
    upBorderColor: "#22c55e",
    downBorderColor: "#ef4444",
    upWickColor: "#22c55e",
    downWickColor: "#ef4444",
  },
  light: {
    upColor: "#15803d",
    downColor: "#dc2626",
    upBorderColor: "#15803d",
    downBorderColor: "#dc2626",
    upWickColor: "#15803d",
    downWickColor: "#dc2626",
  },
};

export default preset;
