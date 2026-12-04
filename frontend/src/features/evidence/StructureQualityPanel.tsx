import type { EvidenceResponse } from "../../api/types";

type StructureQualityPanelProps = {
  evidence: EvidenceResponse;
};

function fmt(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return val.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function StructureQualityPanel({
  evidence,
}: StructureQualityPanelProps) {
  const fvgEntries = Object.entries(evidence.imbalance ?? {});

  return (
    <div className="evidence-panel-body">
      <div className="provenance-strip">
        <span>Source: {evidence.source}</span>
        <span>Dataset: {evidence.dataset_version}</span>
        <span>As-of (UTC): {evidence.as_of}</span>
      </div>

      <div className="metric-grid">
        <div className="metric-card">
          <span>Trend State</span>
          <strong>{evidence.structure.trend_state}</strong>
        </div>
        <div className="metric-card">
          <span>Swing High / Low</span>
          <strong>
            {evidence.structure.last_high_structure ?? "—"} /{" "}
            {evidence.structure.last_low_structure ?? "—"}
          </strong>
        </div>
        <div className="metric-card">
          <span>Break of Structure</span>
          <strong>
            {evidence.structure.bullish_bos
              ? "Bullish BOS"
              : evidence.structure.bearish_bos
                ? "Bearish BOS"
                : "None"}
          </strong>
        </div>
        <div className="metric-card">
          <span>Data Quality</span>
          <strong>
            {evidence.data_quality.is_warmup
              ? "Warmup period"
              : evidence.data_quality.gap_in_lookback
                ? "Lookback gap"
                : "Verified"}
          </strong>
        </div>
      </div>

      <div className="subpanel-block">
        <h4>Confirmed Pivots &amp; Liquidity</h4>
        <ul className="list-plain">
          <li>
            <span>Last Pivot High</span>
            <strong>
              {fmt(evidence.structure.last_confirmed_pivot_high?.price)} (
              {evidence.structure.last_confirmed_pivot_high?.time ?? "—"})
            </strong>
          </li>
          <li>
            <span>Last Pivot Low</span>
            <strong>
              {fmt(evidence.structure.last_confirmed_pivot_low?.price)} (
              {evidence.structure.last_confirmed_pivot_low?.time ?? "—"})
            </strong>
          </li>
          <li>
            <span>Equal Highs</span>
            <strong>
              {evidence.liquidity.equal_highs
                ? `Yes (${fmt(evidence.liquidity.equal_highs_level)}, ${evidence.liquidity.equal_highs_pivot_count ?? 0} pivots)`
                : "No"}
            </strong>
          </li>
          <li>
            <span>Equal Lows</span>
            <strong>
              {evidence.liquidity.equal_lows
                ? `Yes (${fmt(evidence.liquidity.equal_lows_level)}, ${evidence.liquidity.equal_lows_pivot_count ?? 0} pivots)`
                : "No"}
            </strong>
          </li>
        </ul>
      </div>

      <div className="subpanel-block">
        <h4>Previous-Week Reference Levels</h4>
        <ul className="list-plain">
          <li>
            <span>Prev Week High</span>
            <strong>
              {fmt(evidence.levels.previous_week_high)} (
              {fmt(evidence.levels.close_to_previous_week_high_atr)} ATR)
            </strong>
          </li>
          <li>
            <span>Prev Week Low</span>
            <strong>
              {fmt(evidence.levels.previous_week_low)} (
              {fmt(evidence.levels.close_to_previous_week_low_atr)} ATR)
            </strong>
          </li>
          <li>
            <span>Prev Week Close</span>
            <strong>
              {fmt(evidence.levels.previous_week_close)} (
              {fmt(evidence.levels.close_to_previous_week_close_atr)} ATR)
            </strong>
          </li>
        </ul>
      </div>

      {fvgEntries.length > 0 && (
        <div className="subpanel-block">
          <h4>Fair Value Gaps (Imbalance)</h4>
          <ul className="list-plain">
            {fvgEntries.map(([name, entry]) => (
              <li key={name}>
                <span>{name}</span>
                <strong>
                  {entry.lower !== null && entry.upper !== null
                    ? `${fmt(entry.lower)} – ${fmt(entry.upper)} (${entry.status ?? "n/a"})`
                    : "None"}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="panel-meta">{evidence.disclaimer}</p>
    </div>
  );
}
