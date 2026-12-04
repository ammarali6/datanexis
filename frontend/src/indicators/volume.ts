import type { IndicatorAdapter } from "./types";

export const indicatorAdapter: IndicatorAdapter = {
  id: "volume",
  category: "Volume",
  defaultPlacement: "pane",
  precision: 2,
  shouldFormatBigNumber: true,
  minValue: 0,
  outputs: {
    value: {
      color: "#475569",
      render: "histogram",
      baseValue: 0,
    },
  },
  formatSummary: () => "Volume",
};

export default indicatorAdapter;
