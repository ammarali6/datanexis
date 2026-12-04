import type { IndicatorAdapter } from "./types";

export const indicatorAdapter: IndicatorAdapter = {
  id: "rsi",
  category: "Momentum",
  defaultPlacement: "pane",
  precision: 2,
  minValue: 0,
  maxValue: 100,
  outputs: {
    value: {
      color: "#38bdf8",
      render: "line",
      lineWidth: 1.6,
    },
  },
  formatSummary: (sel) => `RSI(${sel.params.period ?? 14})`,
};

export default indicatorAdapter;
