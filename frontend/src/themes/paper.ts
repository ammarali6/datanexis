import type { CanvasThemeDescriptor } from "./types";

export const theme: CanvasThemeDescriptor = {
  kind: "canvas",
  id: "paper",
  name: "Paper",
  description: "Crisp daylight theme with high-contrast slate typography.",
  colorScheme: "light",
  tokens: {
    "--canvas": "#f3f6fa",
    "--surface": "#ffffff",
    "--surface-elevated": "#eef2f8",
    "--text": "#0f172a",
    "--muted": "#475569",
    "--border": "#cbd5e1",
    "--accent": "#1d4ed8",
    "--positive": "#15803d",
    "--negative": "#b91c1c",
    "--warning": "#b45309",
    "--focus-ring": "rgba(29, 78, 216, 0.65)",
    "--toolbar-bg": "rgba(255, 255, 255, 0.92)",
    "--backdrop-bg": "rgba(15, 23, 42, 0.45)",
    "--live-pill-bg": "rgba(126, 34, 206, 0.12)",
    "--live-pill-border": "rgba(126, 34, 206, 0.55)",
    "--live-pill-text": "#581c87",
  },
  chart: {
    gridHorizontal: "rgba(15, 23, 42, 0.08)",
    gridVertical: "rgba(15, 23, 42, 0.06)",
    axisLine: "#cbd5e1",
    tickText: "#475569",
    crosshairLine: "#475569",
    crosshairTextBg: "#0f172a",
    crosshairTextColor: "#ffffff",
    separator: "#cbd5e1",
    noChangeColor: "#64748b",
  },
};

export default theme;
