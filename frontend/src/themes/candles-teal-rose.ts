import type { CandlePresetDescriptor } from "./types";

export const preset: CandlePresetDescriptor = {
  kind: "candle",
  id: "teal-rose",
  name: "Teal / rose",
  description: "Restrained hollow teal bullish and solid rose bearish candles.",
  candleType: "candle_up_stroke",
  directionCue: "▲ Up = hollow teal · ▼ Down = solid rose",
  dark: {
    upColor: "#2dd4bf",
    downColor: "#fb7185",
    upBorderColor: "#2dd4bf",
    downBorderColor: "#fb7185",
    upWickColor: "#2dd4bf",
    downWickColor: "#fb7185",
  },
  light: {
    upColor: "#0f766e",
    downColor: "#be123c",
    upBorderColor: "#0f766e",
    downBorderColor: "#be123c",
    upWickColor: "#0f766e",
    downWickColor: "#be123c",
  },
};

export default preset;
