import { type FormEvent, useEffect, useState } from "react";
import type { DailyStatisticsResponse, RateStatistic } from "../api/types";
import { StatePanel } from "../components/StatePanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function formatRate(stat: RateStatistic): string {
  if (stat.status !== "ok" || stat.rate === null) {
    return `Insufficient evidence (N=${stat.n} < 30)`;
  }
  const pct = (stat.rate * 100).toFixed(1);
  if (stat.ci_low !== null && stat.ci_high !== null) {
    return `${pct}% [${(stat.ci_low * 100).toFixed(1)}%, ${(stat.ci_high * 100).toFixed(1)}%] (${stat.events}/${stat.n})`;
  }
  return `${pct}% (${stat.events}/${stat.n})`;
}

function formatNum(val: number | null, digits = 2, suffix = ""): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val.toFixed(digits)}${suffix}`;
}

function DailyStatisticsWidget({
  service,
  symbol,
  replayUtc,
  refreshTick,
}: WidgetRenderContext) {
  const [minVolInput, setMinVolInput] = useState("");
  const [maxVolInput, setMaxVolInput] = useState("");
  const [targetAtrInput, setTargetAtrInput] = useState("1.0");

  const [appliedFilters, setAppliedFilters] = useState<{
    minVol?: number;
    maxVol?: number;
    targetAtr: number;
  }>({ targetAtr: 1.0 });
  const [filterError, setFilterError] = useState("");
  const [breakdownTab, setBreakdownTab] = useState<
    "sessions" | "weekday" | "month"
  >("sessions");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<DailyStatisticsResponse | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    void service
      .getDailyStatistics({
        symbol,
        t: replayUtc,
        min_volatility_pct: appliedFilters.minVol,
        max_volatility_pct: appliedFilters.maxVol,
        target_atr: appliedFilters.targetAtr,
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
  }, [service, symbol, replayUtc, refreshTick, appliedFilters, retrySeq]);

  function handleApplyFilters(event: FormEvent) {
    event.preventDefault();
    setFilterError("");

    const minVol =
      minVolInput.trim() === "" ? undefined : Number(minVolInput.trim());
    const maxVol =
      maxVolInput.trim() === "" ? undefined : Number(maxVolInput.trim());
    const targetAtr = Number(targetAtrInput.trim());

    if (minVol !== undefined && (!Number.isFinite(minVol) || minVol < 0)) {
      setFilterError("Min volatility % must be a non-negative number.");
      return;
    }
    if (maxVol !== undefined && (!Number.isFinite(maxVol) || maxVol < 0)) {
      setFilterError("Max volatility % must be a non-negative number.");
      return;
    }
    if (minVol !== undefined && maxVol !== undefined && minVol > maxVol) {
      setFilterError("Min volatility % cannot exceed max volatility %.");
      return;
    }
    if (!Number.isFinite(targetAtr) || targetAtr <= 0 || targetAtr > 5) {
      setFilterError("Target ATR multiplier must be > 0 and <= 5.");
      return;
    }

    setAppliedFilters({ minVol, maxVol, targetAtr });
  }

  function handleResetFilters() {
    setMinVolInput("");
    setMaxVolInput("");
    setTargetAtrInput("1.0");
    setFilterError("");
    setAppliedFilters({ targetAtr: 1.0 });
  }

  return (
    <div className="evidence-panel-body">
      <form
        className="research-filter-row"
        onSubmit={handleApplyFilters}
        aria-label="Daily statistics filters"
      >
        <label className="compact-field">
          <span>Min Vol %</span>
          <input
            type="number"
            step="0.1"
            min="0"
            placeholder="Any"
            value={minVolInput}
            onChange={(e) => setMinVolInput(e.target.value)}
            className="compact-num-input"
          />
        </label>
        <label className="compact-field">
          <span>Max Vol %</span>
          <input
            type="number"
            step="0.1"
            min="0"
            placeholder="Any"
            value={maxVolInput}
            onChange={(e) => setMaxVolInput(e.target.value)}
            className="compact-num-input"
          />
        </label>
        <label className="compact-field">
          <span>Target ATR</span>
          <input
            type="number"
            step="0.25"
            min="0.1"
            max="5"
            value={targetAtrInput}
            onChange={(e) => setTargetAtrInput(e.target.value)}
            className="compact-num-input"
          />
        </label>
        <button type="submit" className="mini-btn primary-btn">
          Apply
        </button>
        <button type="button" className="mini-btn" onClick={handleResetFilters}>
          Reset
        </button>
      </form>

      {filterError && (
        <p className="param-error" role="alert">
          {filterError}
        </p>
      )}

      {loading && (
        <StatePanel
          variant="loading"
          title="Loading daily historical statistics"
          message={`Requesting closed 1h daily statistics for ${symbol} from GET /statistics/daily...`}
        />
      )}

      {!loading && error !== null && (
        <StatePanel
          variant="error"
          title="Daily statistics unavailable"
          error={error}
          onRetry={() => setRetrySeq((n) => n + 1)}
        />
      )}

      {!loading && error === null && data && (
        <>
          <div className="provenance-strip">
            <span>Symbol: {data.symbol}</span>
            <span>Source: {data.source_timeframe} ({data.timezone})</span>
            <span>As-of (UTC): {data.as_of}</span>
            <span>Dataset: {data.dataset_version}</span>
            <span>
              Range: {data.data_start ?? "—"} to {data.data_end ?? "—"}
            </span>
            <span>Sample N: {data.sample_count}</span>
          </div>

          {data.status === "insufficient_evidence" && (
            <div className="notice-banner" role="status">
              <strong>Insufficient evidence (N = {data.sample_count} &lt; 30):</strong>{" "}
              Rates and 95% Wilson intervals are suppressed below the 30-day
              statistical threshold.
            </div>
          )}

          <div className="metric-grid">
            <div className="metric-card">
              <span>Bullish UTC Close</span>
              <strong>{formatRate(data.bullish_close)}</strong>
            </div>
            <div className="metric-card">
              <span>Bearish / Flat Close</span>
              <strong>{formatRate(data.bearish_or_flat_close)}</strong>
            </div>
            <div className="metric-card">
              <span>Open &rarr; High (ATR p25 / med / p75)</span>
              <strong>
                {data.open_range_distance.status === "ok"
                  ? `${formatNum(data.open_range_distance.high_atr_p25)} / ${formatNum(data.open_range_distance.high_atr_median)} / ${formatNum(data.open_range_distance.high_atr_p75)}`
                  : `Insufficient (N=${data.open_range_distance.n})`}
              </strong>
            </div>
            <div className="metric-card">
              <span>Open &rarr; Low (ATR p25 / med / p75)</span>
              <strong>
                {data.open_range_distance.status === "ok"
                  ? `${formatNum(data.open_range_distance.low_atr_p25)} / ${formatNum(data.open_range_distance.low_atr_median)} / ${formatNum(data.open_range_distance.low_atr_p75)}`
                  : `Insufficient (N=${data.open_range_distance.n})`}
              </strong>
            </div>
            <div className="metric-card">
              <span>
                +{data.target_time.target_atr} ATR Target Hit · Median Hours
              </span>
              <strong>
                {formatRate(data.target_time.upper.hit_rate)} ·{" "}
                {formatNum(data.target_time.upper.median_hours_to_target, 1, "h")}
              </strong>
            </div>
            <div className="metric-card">
              <span>
                -{data.target_time.target_atr} ATR Target Hit · Median Hours
              </span>
              <strong>
                {formatRate(data.target_time.lower.hit_rate)} ·{" "}
                {formatNum(data.target_time.lower.median_hours_to_target, 1, "h")}
              </strong>
            </div>
          </div>

          <div className="subpanel-block">
            <div className="panel-header-inline">
              <h4>Breakdowns</h4>
              <div className="category-pills" role="group" aria-label="Breakdown view">
                {(["sessions", "weekday", "month"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={
                      breakdownTab === tab ? "mini-btn active-pill" : "mini-btn"
                    }
                    aria-pressed={breakdownTab === tab}
                    onClick={() => setBreakdownTab(tab)}
                  >
                    {tab === "sessions"
                      ? "UTC Sessions"
                      : tab === "weekday"
                        ? "Weekday"
                        : "Month"}
                  </button>
                ))}
              </div>
            </div>

            {breakdownTab === "sessions" &&
              (data.sessions.length === 0 ? (
                <p className="panel-meta">No session rows available for this filter.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Session (UTC)</th>
                        <th>Daily High Rate (95% Wilson CI)</th>
                        <th>Daily Low Rate (95% Wilson CI)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sessions.map((s) => (
                        <tr key={s.session}>
                          <td>
                            <strong>{s.session}</strong> ({String(s.start_hour_utc).padStart(2, "0")}:00–
                            {String(s.end_hour_utc).padStart(2, "0")}:00)
                          </td>
                          <td>{formatRate(s.daily_high)}</td>
                          <td>{formatRate(s.daily_low)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

            {breakdownTab === "weekday" &&
              (data.weekday.length === 0 ? (
                <p className="panel-meta">No weekday breakdown available.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Weekday (UTC)</th>
                        <th>N</th>
                        <th>Bullish Close Rate (95% Wilson CI)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.weekday.map((w) => (
                        <tr key={w.period}>
                          <td>{w.period}</td>
                          <td>{w.n}</td>
                          <td>{formatRate(w.bullish_close)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

            {breakdownTab === "month" &&
              (data.month.length === 0 ? (
                <p className="panel-meta">No monthly breakdown available.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Month (UTC)</th>
                        <th>N</th>
                        <th>Bullish Close Rate (95% Wilson CI)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.month.map((m) => (
                        <tr key={m.period}>
                          <td>{m.period}</td>
                          <td>{m.n}</td>
                          <td>{formatRate(m.bullish_close)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>

          <div className="provenance-strip">
            <span>
              Eligible before vol filter: {data.eligible_days_before_volatility_filter}
            </span>
            <span>Excluded partial: {data.excluded_partial_days}</span>
            <span>Excluded incomplete: {data.excluded_incomplete_days}</span>
            <span>Excluded ATR warmup: {data.excluded_atr_warmup_days}</span>
          </div>

          <div className="notice-banner" role="note">
            <strong>Multiple-comparison caution:</strong>{" "}
            {data.multiple_comparison_warning}
          </div>

          <p className="panel-meta">
            {data.volatility_definition} · {data.disclaimer}
          </p>
        </>
      )}
    </div>
  );
}

export const widget: WidgetDescriptor = {
  id: "daily-statistics",
  title: "Daily Historical Statistics",
  description:
    "Closed-1h UTC daily direction, session, ATR distance, target-time rates, Wilson intervals, and volatility filters (GET /statistics/daily).",
  defaultSlot: "main",
  defaultVisible: true,
  defaultOrder: 2,
  requiredData: ["statistics"],
  Component: DailyStatisticsWidget,
};

export default widget;
