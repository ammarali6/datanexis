import type { IndicatorAdapter } from "./types";

export const indicatorAdapter: IndicatorAdapter = {
  id: "atr",
  category: "Volatility",
  defaultPlacement: "pane",
  precision: 2,
  minValue: 0,
  outputs: {
    value: {
      color: "#c084fc",
      render: "line",
      lineWidth: 1.5,
    },
  },
  formatSummary: (sel) => `ATR(${sel.params.period ?? 14})`,
};

export default indicatorAdapter;
