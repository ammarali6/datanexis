import type { IndicatorAdapter } from "./types";

export const indicatorAdapter: IndicatorAdapter = {
  id: "macd",
  category: "Momentum",
  defaultPlacement: "pane",
  precision: 2,
  outputs: {
    macd: {
      color: "#60a5fa",
      render: "line",
      lineWidth: 1.5,
    },
    signal: {
      color: "#f97316",
      render: "line",
      lineWidth: 1.5,
    },
    histogram: {
      color: "#22c55e",
      render: "histogram",
      baseValue: 0,
    },
  },
  formatSummary: (sel) =>
    `MACD(${sel.params.fast ?? 12}, ${sel.params.slow ?? 26}, ${sel.params.signal ?? 9})`,
};

export default indicatorAdapter;
