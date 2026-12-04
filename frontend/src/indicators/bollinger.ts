import type { IndicatorAdapter } from "./types";

export const indicatorAdapter: IndicatorAdapter = {
  id: "bollinger",
  category: "Volatility",
  defaultPlacement: "overlay",
  precision: 2,
  outputs: {
    upper: {
      color: "#60a5fa",
      render: "line",
      lineWidth: 1.25,
    },
    middle: {
      color: "#93c5fd",
      render: "line",
      lineWidth: 1.25,
    },
    lower: {
      color: "#60a5fa",
      render: "line",
      lineWidth: 1.25,
    },
  },
  formatSummary: (sel) =>
    `BB(${sel.params.period ?? 20}, ${sel.params.std ?? 2})`,
};

export default indicatorAdapter;
