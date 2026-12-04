import type { CandlePresetDescriptor } from "./types";

export const preset: CandlePresetDescriptor = {
  kind: "candle",
  id: "color-safe",
  name: "Color-safe blue / orange",
  description: "Deuteranopia/protanopia-safe hollow blue up and solid orange down.",
  candleType: "candle_up_stroke",
  directionCue: "▲ Up = hollow blue · ▼ Down = solid orange",
  dark: {
    upColor: "#38bdf8",
    downColor: "#f97316",
    upBorderColor: "#38bdf8",
    downBorderColor: "#f97316",
    upWickColor: "#38bdf8",
    downWickColor: "#f97316",
  },
  light: {
    upColor: "#0369a1",
    downColor: "#c2410c",
    upBorderColor: "#0369a1",
    downBorderColor: "#c2410c",
    upWickColor: "#0369a1",
    downWickColor: "#c2410c",
  },
};

export default preset;
