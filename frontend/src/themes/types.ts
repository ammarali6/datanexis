import type { CandleType } from "klinecharts";

export type CanvasThemeTokens = {
  "--canvas": string;
  "--surface": string;
  "--surface-elevated": string;
  "--text": string;
  "--muted": string;
  "--border": string;
  "--accent": string;
  "--positive": string;
  "--negative": string;
  "--warning": string;
  "--focus-ring": string;
  "--toolbar-bg": string;
  "--backdrop-bg": string;
  "--live-pill-bg": string;
  "--live-pill-border": string;
  "--live-pill-text": string;
};

export type CanvasThemeDescriptor = {
  kind: "canvas";
  id: string;
  name: string;
  description: string;
  colorScheme: "dark" | "light";
  tokens: CanvasThemeTokens;
  chart: {
    gridHorizontal: string;
    gridVertical: string;
    axisLine: string;
    tickText: string;
    crosshairLine: string;
    crosshairTextBg: string;
    crosshairTextColor: string;
    separator: string;
    noChangeColor: string;
  };
};

export type CandleColors = {
  upColor: string;
  downColor: string;
  upBorderColor: string;
  downBorderColor: string;
  upWickColor: string;
  downWickColor: string;
};

export type CandlePresetDescriptor = {
  kind: "candle";
  id: string;
  name: string;
  description: string;
  candleType: CandleType;
  directionCue: string;
  dark: CandleColors;
  light?: CandleColors;
};

export type ThemeModuleExport = CanvasThemeDescriptor | CandlePresetDescriptor;

export function resolveCandleColors(
  preset: CandlePresetDescriptor,
  scheme: "dark" | "light",
): CandleColors {
  if (scheme === "light" && preset.light) {
    return preset.light;
  }
  return preset.dark;
}
