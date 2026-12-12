import { useEffect, useMemo, useState } from "react";
import type {
  KeyLevelsResponse,
  ProfileReactionScore,
  ProfileReactionsResponse,
  VolumeProfileResponse,
} from "../api/types";
import { StatePanel } from "../components/StatePanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function fmtPrice(val: number): string {
  return val.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtReactionRate(score: ProfileReactionScore): string {
  if (score.status !== "ok" || score.positive_rate === null) {
    return `Insufficient evidence (N=${score.sample_count} < 30)`;
  }
  const pct = (score.positive_rate * 100).toFixed(1);
  if (score.ci_low !== null && score.ci_high !== null) {
    return `${pct}% [${(score.ci_low * 100).toFixed(1)}%, ${(score.ci_high * 100).toFixed(1)}%]`;
  }
  return `${pct}%`;
}

function KeyLevelsWidget({
  service,
  symbol,
  replayUtc,
  refreshTick,
}: WidgetRenderContext) {
  const [sectionTab, setSectionTab] = useState<"levels" | "profile">("levels");

  // Key levels & Fibonacci state
  const [includeOptionalFib, setIncludeOptionalFib] = useState(false);
  const [showPivots, setShowPivots] = useState(true);
  const [hiddenLevelTypes, setHiddenLevelTypes] = useState<
    Record<string, boolean>
  >({});
  const [hiddenFibRatios, setHiddenFibRatios] = useState<
    Record<string, boolean>
  >({});
  const [levelsLoading, setLevelsLoading] = useState(true);
  const [levelsError, setLevelsError] = useState<unknown>(null);
  const [levelsData, setLevelsData] = useState<KeyLevelsResponse | null>(null);
  const [levelsRetrySeq, setLevelsRetrySeq] = useState(0);

  // Volume profile state (4h or 1d only)
  const [profileTimeframe, setProfileTimeframe] = useState<"4h" | "1d">("4h");
  const [lookbackDays, setLookbackDays] = useState(30);
  const [binCount, setBinCount] = useState(48);
  const [valueAreaPct, setValueAreaPct] = useState(70);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<unknown>(null);
  const [profileData, setProfileData] = useState<VolumeProfileResponse | null>(
    null,
  );
  const [profileRetrySeq, setProfileRetrySeq] = useState(0);

  // Historical volume-profile reactions state (GET /levels/profile/reactions)
  const [reactionsLoading, setReactionsLoading] = useState(true);
  const [reactionsError, setReactionsError] = useState<unknown>(null);
  const [reactionsData, setReactionsData] =
    useState<ProfileReactionsResponse | null>(null);
  const [reactionsRetrySeq, setReactionsRetrySeq] = useState(0);

  useEffect(() => {
    let active = true;
    setLevelsLoading(true);
    setLevelsError(null);

    void service
      .getKeyLevels({
        symbol,
        t: replayUtc,
        include_optional_fibonacci: includeOptionalFib,
      })
      .then((res) => {
        if (active) setLevelsData(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setLevelsData(null);
          setLevelsError(err);
        }
      })
      .finally(() => {
        if (active) setLevelsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, symbol, replayUtc, refreshTick, includeOptionalFib, levelsRetrySeq]);

  useEffect(() => {
    if (sectionTab !== "profile") return;
    let active = true;
    setProfileLoading(true);
    setProfileError(null);

    void service
      .getVolumeProfile({
        symbol,
        timeframe: profileTimeframe,
        t: replayUtc,
        lookback_days: lookbackDays,
        bin_count: binCount,
        value_area_fraction: valueAreaPct / 100,
      })
      .then((res) => {
        if (active) setProfileData(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setProfileData(null);
          setProfileError(err);
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    sectionTab,
    service,
    symbol,
    replayUtc,
    refreshTick,
    profileTimeframe,
    lookbackDays,
    binCount,
    valueAreaPct,
    profileRetrySeq,
  ]);

  useEffect(() => {
    if (sectionTab !== "profile") return;
    let active = true;
    setReactionsLoading(true);
    setReactionsError(null);

    void service
      .getProfileReactions({
        symbol,
        timeframe: profileTimeframe,
        t: replayUtc,
        lookback_days: lookbackDays,
        bin_count: binCount,
        value_area_fraction: valueAreaPct / 100,
      })
      .then((res) => {
        if (active) setReactionsData(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setReactionsData(null);
          setReactionsError(err);
        }
      })
      .finally(() => {
        if (active) setReactionsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    sectionTab,
    service,
    symbol,
    replayUtc,
    refreshTick,
    profileTimeframe,
    lookbackDays,
    binCount,
    valueAreaPct,
    reactionsRetrySeq,
  ]);

  const levelTypes = useMemo(() => {
    if (!levelsData) return [];
    return Array.from(
      new Set(levelsData.reference_levels.map((l) => l.level_type)),
    );
  }, [levelsData]);

  const maxBinShare = useMemo(() => {
    if (!profileData || profileData.bins.length === 0) return 1;
    return Math.max(
      0.0001,
      ...profileData.bins.map((b) => b.volume_share),
    );
  }, [profileData]);

  return (
    <div className="evidence-panel-body">
      <div className="category-pills" role="tablist" aria-label="Levels view">
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === "levels"}
          className={sectionTab === "levels" ? "mini-btn active-pill" : "mini-btn"}
          onClick={() => setSectionTab("levels")}
        >
          P1/P2, Reference Levels &amp; Fibonacci
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === "profile"}
          className={sectionTab === "profile" ? "mini-btn active-pill" : "mini-btn"}
          onClick={() => setSectionTab("profile")}
        >
          Volume Profile ({profileTimeframe})
        </button>
      </div>

      {sectionTab === "levels" && (
        <>
          {levelsLoading && (
            <StatePanel
              variant="loading"
              title="Loading key levels & Fibonacci"
              message={`Fetching confirmed 1h levels for ${symbol} from GET /levels/key...`}
            />
          )}

          {!levelsLoading && levelsError !== null && (
            <StatePanel
              variant="error"
              title="Key levels unavailable"
              error={levelsError}
              onRetry={() => setLevelsRetrySeq((n) => n + 1)}
            />
          )}

          {!levelsLoading && levelsError === null && levelsData && (
            <>
              <div className="provenance-strip">
                <span>Symbol: {levelsData.symbol}</span>
                <span>UTC Day: {levelsData.utc_day}</span>
                <span>As-of (UTC): {levelsData.as_of}</span>
                <span>Dataset: {levelsData.dataset_version}</span>
                <span>P1/P2 status: {levelsData.daily_pivot_status}</span>
              </div>

              <div className="subpanel-block">
                <div className="panel-header-inline">
                  <h4>Daily P1 / P2 Confirmed Pivot Zones</h4>
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={showPivots}
                      onChange={(e) => setShowPivots(e.target.checked)}
                    />
                    <span>Show P1/P2</span>
                  </label>
                </div>

                {showPivots &&
                  (levelsData.daily_pivots.length === 0 ? (
                    <p className="panel-meta">
                      No confirmed P1/P2 pivots yet for UTC day{" "}
                      {levelsData.utc_day} ({levelsData.daily_pivot_status}).
                    </p>
                  ) : (
                    <ul className="list-plain">
                      {levelsData.daily_pivots.map((pivot) => (
                        <li key={pivot.label}>
                          <div>
                            <strong>
                              {pivot.label} ({pivot.pivot_type.toUpperCase()})
                            </strong>{" "}
                            · Price {fmtPrice(pivot.price)}
                            <div className="panel-meta">
                              Zone ({pivot.zone_definition}):{" "}
                              {fmtPrice(pivot.zone_lower)} –{" "}
                              {fmtPrice(pivot.zone_upper)} · Pivot:{" "}
                              {pivot.pivot_time} · Confirmed: {pivot.confirmed_at}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>

              <div className="subpanel-block">
                <div className="panel-header-inline">
                  <h4>Confirmed Reference Levels</h4>
                  <div className="checkbox-row">
                    {levelTypes.map((lt) => (
                      <label key={lt} className="checkbox-inline">
                        <input
                          type="checkbox"
                          checked={!hiddenLevelTypes[lt]}
                          onChange={(e) =>
                            setHiddenLevelTypes((prev) => ({
                              ...prev,
                              [lt]: !e.target.checked,
                            }))
                          }
                        />
                        <span>{lt.replace(/_/g, " ")}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {levelsData.reference_levels.filter(
                  (l) => !hiddenLevelTypes[l.level_type],
                ).length === 0 ? (
                  <p className="panel-meta">
                    No reference levels selected or available.
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Level</th>
                          <th>Type</th>
                          <th>Price</th>
                          <th>Source Range</th>
                          <th>Coverage</th>
                          <th>Known At (UTC)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {levelsData.reference_levels
                          .filter((l) => !hiddenLevelTypes[l.level_type])
                          .map((lvl) => (
                            <tr key={lvl.level_id}>
                              <td>
                                <strong>{lvl.label}</strong>
                              </td>
                              <td>{lvl.level_type}</td>
                              <td>{fmtPrice(lvl.price)}</td>
                              <td>{lvl.source_range_label}</td>
                              <td>
                                {lvl.source_complete ? "Complete" : "Partial"}
                              </td>
                              <td>{lvl.known_at}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="subpanel-block">
                <div className="panel-header-inline">
                  <h4>Evidence-Based Fibonacci Retracements</h4>
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={includeOptionalFib}
                      onChange={(e) => setIncludeOptionalFib(e.target.checked)}
                    />
                    <span>Include optional (0.236 / 0.382 / 0.786)</span>
                  </label>
                </div>

                {levelsData.fibonacci.status !== "available" ? (
                  <p className="panel-meta">
                    Fibonacci levels unavailable (no gap-free confirmed opposite
                    pivot pair).
                  </p>
                ) : (
                  <>
                    <div className="provenance-strip">
                      <span>
                        Direction: {levelsData.fibonacci.direction ?? "—"}
                      </span>
                      <span>
                        Source: {levelsData.fibonacci.source_range_label ?? "—"}
                      </span>
                      {levelsData.fibonacci.first_anchor && (
                        <span>
                          Anchor 1 ({levelsData.fibonacci.first_anchor.pivot_type}):{" "}
                          {fmtPrice(levelsData.fibonacci.first_anchor.price)}
                        </span>
                      )}
                      {levelsData.fibonacci.second_anchor && (
                        <span>
                          Anchor 2 ({levelsData.fibonacci.second_anchor.pivot_type}):{" "}
                          {fmtPrice(levelsData.fibonacci.second_anchor.price)}
                        </span>
                      )}
                    </div>

                    <div className="checkbox-row">
                      {levelsData.fibonacci.levels.map((f) => {
                        const key = String(f.ratio);
                        return (
                          <label key={key} className="checkbox-inline">
                            <input
                              type="checkbox"
                              checked={!hiddenFibRatios[key]}
                              onChange={(e) =>
                                setHiddenFibRatios((prev) => ({
                                  ...prev,
                                  [key]: !e.target.checked,
                                }))
                              }
                            />
                            <span>{f.label}</span>
                          </label>
                        );
                      })}
                    </div>

                    <ul className="list-plain">
                      {levelsData.fibonacci.levels
                        .filter((f) => !hiddenFibRatios[String(f.ratio)])
                        .map((f) => (
                          <li key={f.ratio}>
                            <span>
                              <strong>{f.label}</strong> (ratio {f.ratio.toFixed(3)})
                            </span>
                            <strong>{fmtPrice(f.price)}</strong>
                          </li>
                        ))}
                    </ul>
                  </>
                )}
              </div>

              <p className="panel-meta">{levelsData.disclaimer}</p>
            </>
          )}
        </>
      )}

      {sectionTab === "profile" && (
        <>
          <div className="research-filter-row">
            <label className="compact-field">
              <span>Timeframe</span>
              <select
                aria-label="Volume profile timeframe"
                value={profileTimeframe}
                onChange={(e) =>
                  setProfileTimeframe(e.target.value as "4h" | "1d")
                }
              >
                <option value="4h">4h</option>
                <option value="1d">1d</option>
              </select>
            </label>
            <label className="compact-field">
              <span>Lookback (days)</span>
              <input
                type="number"
                min={7}
                max={365}
                value={lookbackDays}
                onChange={(e) =>
                  setLookbackDays(
                    Math.max(7, Math.min(365, Number(e.target.value) || 30)),
                  )
                }
                className="compact-num-input"
              />
            </label>
            <label className="compact-field">
              <span>Bins</span>
              <input
                type="number"
                min={12}
                max={200}
                value={binCount}
                onChange={(e) =>
                  setBinCount(
                    Math.max(12, Math.min(200, Number(e.target.value) || 48)),
                  )
                }
                className="compact-num-input"
              />
            </label>
            <label className="compact-field">
              <span>Value Area %</span>
              <input
                type="number"
                min={50}
                max={90}
                value={valueAreaPct}
                onChange={(e) =>
                  setValueAreaPct(
                    Math.max(50, Math.min(90, Number(e.target.value) || 70)),
                  )
                }
                className="compact-num-input"
              />
            </label>
          </div>

          {profileLoading && (
            <StatePanel
              variant="loading"
              title="Loading volume profile"
              message={`Fetching ${profileTimeframe} OHLCV range profile for ${symbol} from GET /levels/profile...`}
            />
          )}

          {!profileLoading && profileError !== null && (
            <StatePanel
              variant="error"
              title="Volume profile unavailable"
              error={profileError}
              onRetry={() => setProfileRetrySeq((n) => n + 1)}
            />
          )}

          {!profileLoading && profileError === null && profileData && (
            <>
              <div className="notice-banner" role="note">
                <strong>OHLCV Volume-Allocation Approximation:</strong> Candle
                volume is distributed proportionally across each OHLC high-low
                range; this is not trade-level orderflow volume.
              </div>

              <div className="provenance-strip">
                <span>Symbol: {profileData.symbol}</span>
                <span>Range: {profileData.source_range_label}</span>
                <span>As-of (UTC): {profileData.as_of}</span>
                <span>Dataset: {profileData.dataset_version}</span>
                <span>
                  Coverage: {profileData.source_candle_count}/
                  {profileData.expected_candle_count} candles (
                  {profileData.source_complete
                    ? "Complete"
                    : `Partial — ${profileData.missing_candle_count} missing`}
                  )
                </span>
                <span>
                  Conservation err:{" "}
                  {profileData.volume_conservation_error.toExponential(2)}
                </span>
              </div>

              <div className="metric-grid">
                <div className="metric-card">
                  <span>POC (Point of Control)</span>
                  <strong>
                    {fmtPrice(profileData.poc.price)} (
                    {(profileData.poc.volume_share * 100).toFixed(1)}%)
                  </strong>
                </div>
                <div className="metric-card">
                  <span>VAH ({Math.round(profileData.value_area_fraction * 100)}% VA)</span>
                  <strong>{fmtPrice(profileData.vah.price)}</strong>
                </div>
                <div className="metric-card">
                  <span>VAL ({Math.round(profileData.value_area_fraction * 100)}% VA)</span>
                  <strong>{fmtPrice(profileData.val.price)}</strong>
                </div>
              </div>

              <div className="two-col-grid">
                <div className="subpanel-block">
                  <h4>High Volume Nodes</h4>
                  <ul className="list-plain">
                    {profileData.high_volume_nodes.map((node) => (
                      <li key={`${node.label}-${node.price}`}>
                        <span>{node.label}</span>
                        <strong>
                          {fmtPrice(node.price)} ({(node.volume_share * 100).toFixed(1)}%)
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="subpanel-block">
                  <h4>Low Volume Nodes</h4>
                  <ul className="list-plain">
                    {profileData.low_volume_nodes.map((node) => (
                      <li key={`${node.label}-${node.price}`}>
                        <span>{node.label}</span>
                        <strong>
                          {fmtPrice(node.price)} ({(node.volume_share * 100).toFixed(1)}%)
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="subpanel-block">
                <h4>Price Bin Distribution ({profileData.bins.length} bins)</h4>
                <div className="profile-bins-box" role="img" aria-label="OHLCV volume profile bins">
                  {[...profileData.bins].reverse().map((bin) => {
                    const widthPct = Math.max(
                      2,
                      Math.round((bin.volume_share / maxBinShare) * 100),
                    );
                    const isPoc =
                      bin.price_low <= profileData.poc.price &&
                      profileData.poc.price <= bin.price_high;
                    const inVa =
                      bin.price_high >= profileData.val.price &&
                      bin.price_low <= profileData.vah.price;
                    return (
                      <div key={bin.index} className="profile-bin-row">
                        <span className="profile-bin-price">
                          {fmtPrice((bin.price_low + bin.price_high) / 2)}
                        </span>
                        <div className="profile-bin-track">
                          <div
                            className={`profile-bin-bar${isPoc ? " is-poc" : inVa ? " is-va" : ""}`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="profile-bin-share">
                          {(bin.volume_share * 100).toFixed(1)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="panel-meta">{profileData.disclaimer}</p>
            </>
          )}

          <div
            className="subpanel-block"
            aria-label="Historical volume profile reactions"
          >
            <h4>
              Historical Profile Level Reactions (GET /levels/profile/reactions)
            </h4>

            {reactionsLoading && (
              <StatePanel
                variant="loading"
                title="Loading historical profile reactions"
                message={`Fetching causal POC/VAH/VAL reaction counts for ${symbol} (${profileTimeframe})...`}
              />
            )}

            {!reactionsLoading && reactionsError !== null && (
              <StatePanel
                variant="error"
                title="Profile reaction summary unavailable"
                error={reactionsError}
                onRetry={() => setReactionsRetrySeq((n) => n + 1)}
              />
            )}

            {!reactionsLoading && reactionsError === null && reactionsData && (
              <>
                <div className="provenance-strip">
                  <span>Symbol: {reactionsData.symbol}</span>
                  <span>Timeframe: {reactionsData.timeframe}</span>
                  <span>As-of (UTC): {reactionsData.as_of}</span>
                  <span>Dataset: {reactionsData.dataset_version}</span>
                  <span>
                    Lookback: {reactionsData.lookback_days}d · Step:{" "}
                    {reactionsData.snapshot_interval_days}d
                  </span>
                  <span>Status: {reactionsData.status}</span>
                </div>

                <div className="provenance-strip">
                  <span>
                    Snapshots: {reactionsData.first_snapshot_at ?? "—"} to{" "}
                    {reactionsData.last_snapshot_at ?? "—"}
                  </span>
                  <span>
                    Candidate: {reactionsData.candidate_snapshot_count}
                  </span>
                  <span>
                    Eligible: {reactionsData.eligible_snapshot_count}
                  </span>
                  <span>
                    Excluded (incomplete profile):{" "}
                    {reactionsData.excluded_incomplete_profile_count}
                  </span>
                  <span>
                    Excluded (incomplete outcome):{" "}
                    {reactionsData.excluded_incomplete_outcome_count}
                  </span>
                </div>

                {reactionsData.status === "insufficient_evidence" && (
                  <div className="notice-banner" role="status">
                    <strong>Insufficient evidence:</strong> Resolved touches are
                    below the 30-event threshold; positive rates and 95% Wilson
                    intervals are withheld by the backend.
                  </div>
                )}

                <div className="notice-banner" role="note">
                  <strong>Descriptive backend diagnostic:</strong> Counts,
                  rates, and 95% Wilson intervals come directly from{" "}
                  <code>GET /levels/profile/reactions</code> using causal closed
                  candles. Rolling profile construction windows overlap, so
                  intervals are descriptive; no-touch and unresolved outcomes
                  are excluded from the resolved sample N.
                </div>

                {reactionsData.scores.length === 0 ? (
                  <p className="panel-meta">
                    No profile reaction scores returned for this configuration.
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Level</th>
                          <th>Eligible</th>
                          <th>No-Touch</th>
                          <th>Touches</th>
                          <th>Resolved N</th>
                          <th>Positive</th>
                          <th>Negative</th>
                          <th>Unresolved</th>
                          <th>Positive Rate (95% Wilson CI)</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reactionsData.scores.map((score) => (
                          <tr key={score.label}>
                            <td>
                              <strong>{score.label}</strong>
                            </td>
                            <td>{score.eligible_snapshot_count}</td>
                            <td>{score.no_touch_count}</td>
                            <td>{score.touch_count}</td>
                            <td>{score.sample_count}</td>
                            <td>{score.positive_count}</td>
                            <td>{score.negative_count}</td>
                            <td>{score.unresolved_count}</td>
                            <td>{fmtReactionRate(score)}</td>
                            <td>{score.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <p className="panel-meta">{reactionsData.disclaimer}</p>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export const widget: WidgetDescriptor = {
  id: "key-levels",
  title: "Key Levels, Fibonacci & Volume Profile",
  description:
    "Confirmed UTC P1/P2 zones, reference levels, toggleable Fibonacci retracements, and 4h/1d OHLCV volume profile with historical reactions (GET /levels/key, GET /levels/profile, GET /levels/profile/reactions).",
  defaultSlot: "main",
  defaultVisible: true,
  defaultOrder: 3,
  requiredData: ["levels"],
  Component: KeyLevelsWidget,
};

export default widget;
