import type { CanvasThemeDescriptor } from "./types";

export const theme: CanvasThemeDescriptor = {
  kind: "canvas",
  id: "high-contrast",
  name: "High Contrast",
  description: "Maximum-contrast dark palette with bright borders and focus rings.",
  colorScheme: "dark",
  tokens: {
    "--canvas": "#000000",
    "--surface": "#0a0e14",
    "--surface-elevated": "#141a24",
    "--text": "#ffffff",
    "--muted": "#d1d5db",
    "--border": "#6b7280",
    "--accent": "#38bdf8",
    "--positive": "#4ade80",
    "--negative": "#f87171",
    "--warning": "#facc15",
    "--focus-ring": "#fde047",
    "--toolbar-bg": "#0a0e14",
    "--backdrop-bg": "rgba(0, 0, 0, 0.85)",
    "--live-pill-bg": "rgba(192, 132, 252, 0.25)",
    "--live-pill-border": "#e879f9",
    "--live-pill-text": "#fae8ff",
  },
  chart: {
    gridHorizontal: "rgba(255, 255, 255, 0.16)",
    gridVertical: "rgba(255, 255, 255, 0.12)",
    axisLine: "#9ca3af",
    tickText: "#f3f4f6",
    crosshairLine: "#fde047",
    crosshairTextBg: "#000000",
    crosshairTextColor: "#ffffff",
    separator: "#6b7280",
    noChangeColor: "#d1d5db",
  },
};

export default theme;
