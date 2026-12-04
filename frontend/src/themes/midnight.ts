import type { CanvasThemeDescriptor } from "./types";

export const theme: CanvasThemeDescriptor = {
  kind: "canvas",
  id: "midnight",
  name: "Midnight",
  description: "Default deep-navy research workstation theme.",
  colorScheme: "dark",
  tokens: {
    "--canvas": "#0b1018",
    "--surface": "#121926",
    "--surface-elevated": "#182234",
    "--text": "#e6edf6",
    "--muted": "#9aa9bf",
    "--border": "#263348",
    "--accent": "#3b82f6",
    "--positive": "#22c55e",
    "--negative": "#ef4444",
    "--warning": "#f59e0b",
    "--focus-ring": "rgba(96, 165, 250, 0.75)",
    "--toolbar-bg": "rgba(18, 25, 38, 0.85)",
    "--backdrop-bg": "rgba(5, 8, 15, 0.78)",
    "--live-pill-bg": "rgba(168, 85, 247, 0.2)",
    "--live-pill-border": "rgba(168, 85, 247, 0.55)",
    "--live-pill-text": "#e9d5ff",
  },
  chart: {
    gridHorizontal: "rgba(148, 163, 184, 0.12)",
    gridVertical: "rgba(148, 163, 184, 0.08)",
    axisLine: "#263348",
    tickText: "#9aa9bf",
    crosshairLine: "#64748b",
    crosshairTextBg: "#1e293b",
    crosshairTextColor: "#f8fafc",
    separator: "#263348",
    noChangeColor: "#94a3b8",
  },
};

export default theme;
