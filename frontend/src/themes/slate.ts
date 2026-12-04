import type { CanvasThemeDescriptor } from "./types";

export const theme: CanvasThemeDescriptor = {
  kind: "canvas",
  id: "slate",
  name: "Slate",
  description: "Neutral cool-grey dark surface with subdued grid lines.",
  colorScheme: "dark",
  tokens: {
    "--canvas": "#14181f",
    "--surface": "#1c222b",
    "--surface-elevated": "#252d39",
    "--text": "#eef2f7",
    "--muted": "#a6b1c2",
    "--border": "#333e4f",
    "--accent": "#60a5fa",
    "--positive": "#34d399",
    "--negative": "#f87171",
    "--warning": "#fbbf24",
    "--focus-ring": "rgba(147, 197, 253, 0.8)",
    "--toolbar-bg": "rgba(28, 34, 43, 0.9)",
    "--backdrop-bg": "rgba(12, 16, 22, 0.78)",
    "--live-pill-bg": "rgba(168, 85, 247, 0.22)",
    "--live-pill-border": "rgba(192, 132, 252, 0.6)",
    "--live-pill-text": "#f3e8ff",
  },
  chart: {
    gridHorizontal: "rgba(148, 163, 184, 0.14)",
    gridVertical: "rgba(148, 163, 184, 0.09)",
    axisLine: "#333e4f",
    tickText: "#a6b1c2",
    crosshairLine: "#94a3b8",
    crosshairTextBg: "#252d39",
    crosshairTextColor: "#f8fafc",
    separator: "#333e4f",
    noChangeColor: "#9ca3af",
  },
};

export default theme;
