import { useEffect, useState } from "react";
import type { FractalOutcomeGroup, FractalsResponse } from "../api/types";
import { StatePanel } from "../components/StatePanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function fmtPrice(val: number): string {
  return val.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function FractalGroupSvg({ group }: { group: FractalOutcomeGroup }) {
  if (group.path.length < 2) {
    return (
      <p className="panel-meta">
        No path coordinates returned for {group.outcome} group.
      </p>
    );
  }

  const width = 320;
  const height = 110;
  const padX = 12;
  const padY = 12;

  const prices = group.path.flatMap((p) => [
    p.q25_price,
    p.median_price,
    p.q75_price,
  ]);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = Math.max(0.0001, maxP - minP);

  const xAt = (idx: number) =>
    padX + (idx / Math.max(1, group.path.length - 1)) * (width - padX * 2);
  const yAt = (price: number) =>
    height - padY - ((price - minP) / span) * (height - padY * 2);

  const medianLine = group.path
    .map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.median_price).toFixed(1)}`)
    .join(" ");
  const bandUpper = group.path.map(
    (p, i) => `${xAt(i).toFixed(1)},${yAt(p.q75_price).toFixed(1)}`,
  );
  const bandLower = [...group.path]
    .reverse()
    .map(
      (p, revIdx) =>
        `${xAt(group.path.length - 1 - revIdx).toFixed(1)},${yAt(p.q25_price).toFixed(1)}`,
    );
  const bandPolygon = [...bandUpper, ...bandLower].join(" ");

  const isUp = group.outcome === "up";
  const strokeColor = isUp ? "var(--positive)" : "var(--negative)";
  const last = group.path[group.path.length - 1];

  return (
    <div className="fractal-svg-box">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="fractal-svg"
        role="img"
        aria-label={`Historical ${group.outcome} analog quantile path`}
      >
        <polygon points={bandPolygon} fill={strokeColor} fillOpacity={0.18} />
        <polyline
          points={medianLine}
          fill="none"
          stroke={strokeColor}
          strokeWidth={2}
        />
      </svg>
      <div className="panel-meta">
        Horizon end ({last.step}h): q25 {fmtPrice(last.q25_price)} · median{" "}
        {fmtPrice(last.median_price)} ({last.median_atr_multiple >= 0 ? "+" : ""}
        {last.median_atr_multiple.toFixed(2)} ATR) · q75 {fmtPrice(last.q75_price)}
      </div>
    </div>
  );
}

function FractalsWidget({
  service,
  symbol,
  timeframe,
  onSelectTimeframe,
  replayUtc,
  refreshTick,
}: WidgetRenderContext) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<FractalsResponse | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    if (timeframe !== "1h") {
      setLoading(false);
      setError(null);
      setData(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    void service
      .getFractals({
        symbol,
        timeframe,
        t: replayUtc,
      })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setData(null);
          setError(err);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, symbol, timeframe, replayUtc, refreshTick, retrySeq]);

  if (timeframe !== "1h") {
    return (
      <div className="evidence-panel-body">
        <div className="notice-banner" role="status">
          Fractal Finder paths (`GET /fractals`) are computed on the primary{" "}
          <strong>1h</strong> timeframe only (currently selected: {timeframe}).
        </div>
        <div>
          <button
            type="button"
            className="mini-btn primary-btn"
            onClick={() => onSelectTimeframe("1h")}
          >
            Switch to 1h
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="evidence-panel-body">
      {loading && (
        <StatePanel
          variant="loading"
          title="Loading Fractal Finder paths"
          message={`Fetching historical z-normalized 1h analog paths for ${symbol} from GET /fractals...`}
        />
      )}

      {!loading && error !== null && (
        <StatePanel
          variant="error"
          title="Fractal paths unavailable"
          error={error}
          onRetry={() => setRetrySeq((n) => n + 1)}
        />
      )}

      {!loading && error === null && data && (
        <>
          <div className="notice-banner" role="note">
            <strong>Historical Analog Estimates (Not Forecasts):</strong>{" "}
            {data.label}
          </div>

          <div className="provenance-strip">
            <span>Symbol: {data.symbol} ({data.timeframe})</span>
            <span>As-of (UTC): {data.as_of}</span>
            <span>Dataset: {data.dataset_version}</span>
            <span>
              Window/Horizon: {data.window_candles}h / {data.horizon_candles}h
            </span>
            <span>Method: {data.method}</span>
          </div>

          {data.status === "insufficient_evidence" && (
            <div className="notice-banner" role="status">
              <strong>Insufficient evidence (N = {data.summary.n}):</strong>{" "}
              {data.unavailable_reason ??
                "Fewer than 30 qualifying historical analog windows available."}
            </div>
          )}

          <div className="metric-grid">
            <div className="metric-card">
              <span>Matched Analogs (N)</span>
              <strong>{data.summary.n}</strong>
            </div>
            <div className="metric-card">
              <span>Historical Up Share (Wilson CI)</span>
              <strong>
                {data.summary.status === "ok" && data.summary.up_share !== null
                  ? `${(data.summary.up_share * 100).toFixed(1)}% [${((data.summary.ci_low ?? 0) * 100).toFixed(1)}%, ${((data.summary.ci_high ?? 0) * 100).toFixed(1)}%]`
                  : `Insufficient (N=${data.summary.n})`}
              </strong>
            </div>
            <div className="metric-card">
              <span>Median Forward Return</span>
              <strong>
                {data.summary.median_forward_return !== null
                  ? `${(data.summary.median_forward_return * 100).toFixed(2)}%`
                  : "—"}
              </strong>
            </div>
          </div>

          <div className="two-col-grid">
            {data.outcome_groups.map((group) => (
              <div key={group.outcome} className="metric-card">
                <div className="panel-header-inline">
                  <strong>
                    {group.outcome.toUpperCase()} Outcome Group (N = {group.n})
                  </strong>
                  <span className="state-pill">
                    {group.status === "ok" ? "OK" : "INSUFFICIENT (N < 30)"}
                  </span>
                </div>
                <FractalGroupSvg group={group} />
              </div>
            ))}
          </div>

          {data.analogs.length > 0 && (
            <div className="subpanel-block">
              <h4>Top Historical Fractal Matches</h4>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Analog Timestamp (UTC)</th>
                      <th>RMS Distance</th>
                      <th>Forward Return</th>
                      <th>Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.analogs.slice(0, 8).map((analog) => (
                      <tr key={analog.timestamp}>
                        <td>{analog.timestamp}</td>
                        <td>{analog.distance.toFixed(3)}</td>
                        <td className={analog.is_up ? "driver-pos" : "driver-neg"}>
                          {analog.forward_return >= 0 ? "+" : ""}
                          {(analog.forward_return * 100).toFixed(2)}%
                        </td>
                        <td>{analog.outcome}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <p className="panel-meta">{data.disclaimer}</p>
        </>
      )}
    </div>
  );
}

export const widget: WidgetDescriptor = {
  id: "fractals",
  title: "Fractal Finder (Historical Analog Paths)",
  description:
    "Backend z-normalized 48h/24h ATR-scaled historical analog path distributions and top matches (GET /fractals).",
  defaultSlot: "main",
  defaultVisible: true,
  defaultOrder: 5,
  requiredData: ["fractals"],
  Component: FractalsWidget,
};

export default widget;
