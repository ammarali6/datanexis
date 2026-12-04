import type { AnalogSummary, AnalogsResponse } from "../../api/types";
import { StatePanel } from "../../components/StatePanel";

type AnalogsPanelProps = {
  summary: AnalogSummary;
  asOfUtc: string;
  analogsDetail: AnalogsResponse | null;
  analogsLoading: boolean;
  analogsError: unknown;
  onLoadAnalogs: () => void;
};

function fmtPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return `${(val * 100).toFixed(digits)}%`;
}

export function AnalogsPanel({
  summary,
  asOfUtc,
  analogsDetail,
  analogsLoading,
  analogsError,
  onLoadAnalogs,
}: AnalogsPanelProps) {
  return (
    <div className="evidence-panel-body">
      <div className="provenance-strip">
        <span>Status: {summary.status}</span>
        <span>As-of (UTC): {asOfUtc}</span>
      </div>

      <div className="metric-grid">
        <div className="metric-card">
          <span>Matches (n)</span>
          <strong>{summary.n}</strong>
        </div>
        <div className="metric-card">
          <span>Up Share</span>
          <strong>{fmtPct(summary.up_share)}</strong>
        </div>
        <div className="metric-card">
          <span>95% Wilson CI</span>
          <strong>
            {fmtPct(summary.ci_low)} – {fmtPct(summary.ci_high)}
          </strong>
        </div>
        <div className="metric-card">
          <span>Median Fwd Return</span>
          <strong>{fmtPct(summary.median_forward_return, 2)}</strong>
        </div>
      </div>

      <div className="panel-header-inline">
        <span className="panel-meta">
          Nearest timestamps: {summary.nearest_analog_timestamps.length}
        </span>
        <button
          type="button"
          className="mini-btn"
          disabled={analogsLoading}
          onClick={onLoadAnalogs}
        >
          {analogsLoading
            ? "Loading matches..."
            : analogsDetail
              ? "Refresh analog table"
              : "Load analog matches"}
        </button>
      </div>

      {analogsError !== null && (
        <StatePanel
          variant="error"
          title="Unable to load analog matches"
          error={analogsError}
          onRetry={onLoadAnalogs}
        />
      )}

      {analogsDetail && analogsDetail.analogs.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp (UTC)</th>
                <th>Dist</th>
                <th>Fwd Ret</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {analogsDetail.analogs.slice(0, 10).map((row) => (
                <tr key={row.timestamp}>
                  <td>{row.timestamp}</td>
                  <td>{row.distance.toFixed(3)}</td>
                  <td>{fmtPct(row.forward_return, 2)}</td>
                  <td>{row.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
