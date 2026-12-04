import type { CandlePresetDescriptor } from "./types";

export const preset: CandlePresetDescriptor = {
  kind: "candle",
  id: "monochrome",
  name: "Monochrome hollow / solid",
  description: "Pure luminance & fill distinction without relying on hue.",
  candleType: "candle_up_stroke",
  directionCue: "▲ Up = hollow outline · ▼ Down = solid filled",
  dark: {
    upColor: "#f8fafc",
    downColor: "#94a3b8",
    upBorderColor: "#f8fafc",
    downBorderColor: "#cbd5e1",
    upWickColor: "#f8fafc",
    downWickColor: "#94a3b8",
  },
  light: {
    upColor: "#0f172a",
    downColor: "#334155",
    upBorderColor: "#0f172a",
    downBorderColor: "#0f172a",
    upWickColor: "#0f172a",
    downWickColor: "#334155",
  },
};

export default preset;
