import type { IndicatorAdapter } from "./types";

export const indicatorAdapter: IndicatorAdapter = {
  id: "ema",
  category: "Trend",
  defaultPlacement: "overlay",
  precision: 2,
  outputs: {
    value: {
      color: "#f59e0b",
      render: "line",
      lineWidth: 1.75,
    },
  },
  formatSummary: (sel) => `EMA(${sel.params.period ?? 20})`,
};

export default indicatorAdapter;
