import type { KLineData } from "klinecharts";
import type { IndicatorSeriesResponse } from "../api/types";

export type BackendIndicatorLookup = Record<
  string,
  Record<string, number | null>
>;

/**
 * Builds a plain-object lookup keyed by stringified UTC epoch ms.
 * KLineCharts' `IndicatorImp.override` runs `pickDefined` / `clone` over
 * `extendData`, which strips `Map` instances to `{}`. A plain dictionary
 * preserves every UTC point and `null` warm-up value intact.
 */
export function buildBackendIndicatorLookup(
  seriesItem: IndicatorSeriesResponse["series"][number],
): BackendIndicatorLookup {
  const lookup: BackendIndicatorLookup = {};
  for (const output of seriesItem.outputs) {
    for (const pt of output.points) {
      const ts = Date.parse(pt.timestamp);
      if (Number.isNaN(ts)) continue;
      const key = String(ts);
      let row = lookup[key];
      if (!row) {
        row = {};
        lookup[key] = row;
      }
      row[output.output_id] = pt.value;
    }
  }
  return lookup;
}

export function resolveBackendIndicatorCalc(
  dataList: KLineData[],
  extendData: unknown,
): Array<Record<string, number | null>> {
  if (!extendData || typeof extendData !== "object") {
    return dataList.map(() => ({}));
  }
  const lookup = extendData as BackendIndicatorLookup;
  return dataList.map((bar) => lookup[String(bar.timestamp)] ?? {});
}
