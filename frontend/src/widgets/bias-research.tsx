import { type FormEvent, useEffect, useState } from "react";
import type {
  BiasCheckResponse,
  DailyBiasResponse,
  RateStatistic,
} from "../api/types";
import { StatePanel } from "../components/StatePanel";
import {
  buildBiasCheckHistoryRecord,
  createBiasCheckNoteItemId,
  parseBiasCheckHistoryItems,
  type SavedBiasCheckEntry,
} from "../features/bias/biasCheckHistory";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function fmtRate(stat: RateStatistic): string {
  if (stat.status !== "ok" || stat.rate === null) {
    return `Insufficient evidence (N=${stat.n} < 30)`;
  }
  const pct = (stat.rate * 100).toFixed(1);
  if (stat.ci_low !== null && stat.ci_high !== null) {
    return `${pct}% [${(stat.ci_low * 100).toFixed(1)}%, ${(stat.ci_high * 100).toFixed(1)}%] (${stat.events}/${stat.n})`;
  }
  return `${pct}% (${stat.events}/${stat.n})`;
}

function fmtBootstrap(ci: { low: number | null; high: number | null }): string {
  if (ci.low === null || ci.high === null) return "—";
  return `[${(ci.low * 100).toFixed(1)}%, ${(ci.high * 100).toFixed(1)}%]`;
}

function fmtNum(val: number | null, digits = 2): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return val.toFixed(digits);
}

const STATUS_DESCRIPTIONS: Record<BiasCheckResponse["status"], string> = {
  target_hit: "Target ATR level touched before invalidation within horizon.",
  invalidation_hit: "Invalidation ATR level touched before target within horizon.",
  ambiguous_same_bar:
    "Same 1h candle touched both target and invalidation; intrabar order is not inferred.",
  unresolved:
    "Full horizon elapsed without touching either target or invalidation.",
  in_progress:
    "Available closed history ended before horizon completion without a touch.",
  data_gap:
    "Missing hourly candle encountered; path resolution stopped without interpolation.",
  insufficient_history:
    "Insufficient gap-free 14-bar ATR history prior to the entered candle.",
};

function BiasCheckSnapshotDetails({
  result,
  historicalMeta,
}: {
  result: BiasCheckResponse;
  historicalMeta?: { itemId: string; savedAtUtc: string };
}) {
  return (
    <div className="evidence-panel-body">
      {historicalMeta && (
        <div className="notice-banner" role="note">
          <strong>HISTORICAL SAVED SNAPSHOT</strong> ({historicalMeta.itemId}) ·
          Saved {historicalMeta.savedAtUtc} UTC · Original As-of:{" "}
          {result.as_of} UTC · Dataset: {result.dataset_version}. Stored as
          originally recorded; never recalculated against newer history.
        </div>
      )}

      <div className="provenance-strip">
        <span>Symbol: {result.symbol}</span>
        <span>Direction: {result.direction.toUpperCase()}</span>
        <span>Entered (UTC): {result.entered_at}</span>
        <span>Entry: {fmtNum(result.entry_price)}</span>
        <span>
          Rules: {result.target_atr} ATR target / {result.invalidation_atr} ATR
          invalidation · {result.horizon_bars}h
        </span>
        <span>Outcome: {result.status}</span>
        <span>As-of (UTC): {result.as_of}</span>
        <span>Dataset: {result.dataset_version}</span>
      </div>

      <div className="notice-banner" role="status">
        <strong>Observed status ({result.status}):</strong>{" "}
        {STATUS_DESCRIPTIONS[result.status]}
      </div>

      <div className="metric-grid">
        <div className="metric-card">
          <span>ATR(14) at Entry</span>
          <strong>{fmtNum(result.atr_at_entry)}</strong>
        </div>
        <div className="metric-card">
          <span>Target / Invalidation Price</span>
          <strong>
            {fmtNum(result.target_price)} / {fmtNum(result.invalidation_price)}
          </strong>
        </div>
        <div className="metric-card">
          <span>Bars Observed · Resolved (UTC)</span>
          <strong>
            {result.bars_observed} · {result.resolved_at ?? "Not resolved"}
          </strong>
        </div>
        <div className="metric-card">
          <span>Favorable / Adverse Excursion (ATR)</span>
          <strong>
            +{fmtNum(result.favorable_excursion_atr)} / -
            {fmtNum(result.adverse_excursion_atr)}
          </strong>
        </div>
      </div>

      <div className="subpanel-block">
        <h4>
          Same-Session Historical Comparison ({result.comparison.session} UTC)
        </h4>
        <div className="metric-grid">
          <div className="metric-card">
            <span>Session Sample N</span>
            <strong>{result.comparison.n}</strong>
          </div>
          <div className="metric-card">
            <span>Resolved Target Rate (Wilson CI)</span>
            <strong>{fmtRate(result.comparison.target_rate)}</strong>
          </div>
          <div className="metric-card">
            <span>Target Rate 95% Bootstrap CI</span>
            <strong>
              {fmtBootstrap(result.comparison.target_rate_bootstrap_95)}
            </strong>
          </div>
          <div className="metric-card">
            <span>Median Bars / Adverse ATR</span>
            <strong>
              {fmtNum(result.comparison.median_bars_to_resolution, 1)}h /{" "}
              {fmtNum(result.comparison.median_adverse_excursion_atr)} ATR
            </strong>
          </div>
        </div>
        <div className="provenance-strip">
          <span>Target hits: {result.comparison.target_hits}</span>
          <span>Invalidations: {result.comparison.invalidations}</span>
          <span>Ambiguous same-bar: {result.comparison.ambiguous}</span>
          <span>Unresolved: {result.comparison.unresolved}</span>
          <span>Data gaps: {result.comparison.data_gaps}</span>
        </div>
        <p className="panel-meta">
          {result.comparison.definition} · {result.note} · {result.disclaimer}
        </p>
      </div>
    </div>
  );
}

function BiasResearchWidget({
  service,
  symbol,
  candles,
  replayUtc,
  refreshTick,
  signedIn,
  accountUsername,
  mockEnabled,
}: WidgetRenderContext) {
  const [dailyLoading, setDailyLoading] = useState(true);
  const [dailyError, setDailyError] = useState<unknown>(null);
  const [dailyBias, setDailyBias] = useState<DailyBiasResponse | null>(null);
  const [dailyRetrySeq, setDailyRetrySeq] = useState(0);

  // Bias Check interactive form
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [enteredAtUtc, setEnteredAtUtc] = useState("2024-06-30T12:00:00Z");
  const [entryPriceInput, setEntryPriceInput] = useState("60000");
  const [targetAtrInput, setTargetAtrInput] = useState("1.0");
  const [invalidationAtrInput, setInvalidationAtrInput] = useState("1.0");
  const [horizonInput, setHorizonInput] = useState("24");
  const [formError, setFormError] = useState("");

  const [checkLoading, setCheckLoading] = useState(false);
  const [checkError, setCheckError] = useState<unknown>(null);
  const [checkResult, setCheckResult] = useState<BiasCheckResponse | null>(null);

  // Saved Bias Check history via owner-scoped `notes` CRUD
  const [historyEntries, setHistoryEntries] = useState<SavedBiasCheckEntry[]>(
    [],
  );
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<unknown>(null);
  const [historySkippedCount, setHistorySkippedCount] = useState(0);
  const [historyRefreshSeq, setHistoryRefreshSeq] = useState(0);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(
    null,
  );
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saveNotice, setSaveNotice] = useState("");
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [deleteNotice, setDeleteNotice] = useState("");

  // Prefill entry price when symbol switches if user hasn't run a check yet
  useEffect(() => {
    setCheckResult(null);
    setCheckError(null);
    setSaveError(null);
    setSaveNotice("");
    if (candles.length > 0) {
      const sample = candles[Math.max(0, candles.length - 1)];
      setEntryPriceInput(String(sample.close));
    }
  }, [symbol, candles.length]);

  // Load owner-scoped Bias Check history from `notes` category; isolate strictly per user
  useEffect(() => {
    setHistoryEntries([]);
    setSelectedHistoryId(null);
    setHistoryError(null);
    setHistorySkippedCount(0);
    setSaveError(null);
    setSaveNotice("");
    setDeleteError(null);
    setDeleteNotice("");
    setDeletingIds({});

    if (!signedIn || !accountUsername) {
      setHistoryLoading(false);
      return;
    }

    let active = true;
    setHistoryLoading(true);

    void service
      .listAccountData("notes")
      .then((res) => {
        if (!active) return;
        const parsed = parseBiasCheckHistoryItems(res.items);
        setHistoryEntries(parsed.entries);
        setHistorySkippedCount(parsed.skippedMalformedCount);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setHistoryEntries([]);
        setHistoryError(err);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, signedIn, accountUsername, refreshTick, historyRefreshSeq]);

  useEffect(() => {
    let active = true;
    setDailyLoading(true);
    setDailyError(null);

    void service
      .getDailyBias({ symbol, t: replayUtc })
      .then((res) => {
        if (active) setDailyBias(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setDailyBias(null);
          setDailyError(err);
        }
      })
      .finally(() => {
        if (active) setDailyLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, symbol, replayUtc, refreshTick, dailyRetrySeq]);

  async function handleRunBiasCheck(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    setCheckError(null);

    const entryPrice = Number(entryPriceInput);
    const targetAtr = Number(targetAtrInput);
    const invalidationAtr = Number(invalidationAtrInput);
    const horizon = Number(horizonInput);

    if (!enteredAtUtc.trim()) {
      setFormError("Enter a UTC 1h candle-open ISO timestamp (e.g. 2024-06-30T12:00:00Z).");
      return;
    }
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
      setFormError("Entry price must be greater than zero.");
      return;
    }
    if (!Number.isFinite(targetAtr) || targetAtr <= 0 || targetAtr > 5) {
      setFormError("Target ATR must be > 0 and <= 5.");
      return;
    }
    if (
      !Number.isFinite(invalidationAtr) ||
      invalidationAtr <= 0 ||
      invalidationAtr > 5
    ) {
      setFormError("Invalidation ATR must be > 0 and <= 5.");
      return;
    }
    if (!Number.isInteger(horizon) || horizon < 1 || horizon > 168) {
      setFormError("Horizon must be an integer between 1 and 168 bars.");
      return;
    }

    setCheckLoading(true);
    setSaveError(null);
    setSaveNotice("");
    try {
      const res = await service.getBiasCheck({
        symbol,
        direction,
        entered_at: enteredAtUtc.trim(),
        entry_price: entryPrice,
        target_atr: targetAtr,
        invalidation_atr: invalidationAtr,
        horizon,
      });
      setCheckResult(res);
    } catch (err: unknown) {
      setCheckResult(null);
      setCheckError(err);
    } finally {
      setCheckLoading(false);
    }
  }

  async function handleSaveSnapshot() {
    if (!checkResult || !signedIn || !accountUsername || saveBusy) return;
    setSaveBusy(true);
    setSaveError(null);
    setSaveNotice("");

    const itemId = createBiasCheckNoteItemId();
    const record = buildBiasCheckHistoryRecord(checkResult);

    try {
      const saved = await service.saveAccountData("notes", itemId, record);
      const parsed = parseBiasCheckHistoryItems([saved]);
      const confirmedEntry = parsed.entries[0] ?? { item_id: itemId, record };
      setHistoryEntries((prev) => [
        confirmedEntry,
        ...prev.filter((item) => item.item_id !== confirmedEntry.item_id),
      ]);
      setSaveNotice(
        `Saved historical snapshot (${confirmedEntry.item_id}) for ${accountUsername}${
          mockEnabled ? " (mock session only — not server-persisted)" : ""
        }. Original as-of: ${record.response.as_of} UTC · Dataset: ${record.response.dataset_version}.`,
      );
    } catch (err: unknown) {
      setSaveError(err);
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleDeleteSnapshot(itemId: string) {
    if (!signedIn || !accountUsername || deletingIds[itemId]) return;
    setDeletingIds((prev) => ({ ...prev, [itemId]: true }));
    setDeleteError(null);
    setDeleteNotice("");

    try {
      await service.deleteAccountData("notes", itemId);
      setHistoryEntries((prev) =>
        prev.filter((entry) => entry.item_id !== itemId),
      );
      setSelectedHistoryId((prev) => (prev === itemId ? null : prev));
      setDeleteNotice(
        `Deleted saved snapshot (${itemId}) from ${accountUsername}${
          mockEnabled ? " (mock session only)" : ""
        }.`,
      );
    } catch (err: unknown) {
      setDeleteError(err);
    } finally {
      setDeletingIds((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }
  }

  return (
    <div className="evidence-panel-body">
      <div className="subpanel-block">
        <h4>Daily Bias Research Status (GET /bias/daily)</h4>

        {dailyLoading && (
          <StatePanel
            variant="loading"
            title="Loading daily-bias baselines"
            message={`Fetching daily-bias validation baselines for ${symbol}...`}
          />
        )}

        {!dailyLoading && dailyError !== null && (
          <StatePanel
            variant="error"
            title="Daily-bias status unavailable"
            error={dailyError}
            onRetry={() => setDailyRetrySeq((n) => n + 1)}
          />
        )}

        {!dailyLoading && dailyError === null && dailyBias && (
          <>
            <div className="provenance-strip">
              <span>Symbol: {dailyBias.symbol}</span>
              <span>As-of (UTC): {dailyBias.as_of}</span>
              <span>Dataset: {dailyBias.dataset_version}</span>
              <span>Model: {dailyBias.model_status}</span>
            </div>

            <div className="metric-grid">
              <div className="metric-card">
                <span>Daily Model Probability</span>
                <strong>Unavailable ({dailyBias.model_status})</strong>
              </div>
              <div className="metric-card">
                <span>Status</span>
                <strong>{dailyBias.status}</strong>
              </div>
              <div className="metric-card">
                <span>Eval Split Days</span>
                <strong>{dailyBias.evaluation_sample_count}</strong>
              </div>
            </div>

            <div className="notice-banner" role="note">
              Current daily-bias model probability is{" "}
              <strong>unavailable</strong> because no candidate model met
              retention. Displayed accuracy metrics are validation baselines
              only, never a trading command or 0% prediction.
            </div>

            {dailyBias.baselines.length > 0 && (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Baseline</th>
                      <th>Train Bullish Rate</th>
                      <th>Val Accuracy (95% Wilson CI)</th>
                      <th>95% Bootstrap CI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyBias.baselines.map((b) => (
                      <tr key={b.name}>
                        <td>
                          <strong>{b.name}</strong>
                        </td>
                        <td>
                          {b.training_bullish_rate !== null
                            ? `${(b.training_bullish_rate * 100).toFixed(1)}%`
                            : "—"}
                        </td>
                        <td>{fmtRate(b.validation_accuracy)}</td>
                        <td>{fmtBootstrap(b.validation_accuracy_bootstrap_95)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <p className="panel-meta">{dailyBias.disclaimer}</p>
          </>
        )}
      </div>

      <div className="subpanel-block">
        <h4>Historical Bias Check (GET /bias/check · 1h)</h4>
        <p className="panel-meta">
          Evaluates a user-entered historical 1h directional idea against closed
          ATR target/invalidation rules and compares it to prior same-session
          historical examples. Educational research only; not advice or an order.
        </p>

        <form
          className="research-filter-row"
          onSubmit={(e) => void handleRunBiasCheck(e)}
          aria-label="Bias Check form"
        >
          <label className="compact-field">
            <span>Idea Direction</span>
            <select
              aria-label="Idea direction"
              value={direction}
              onChange={(e) =>
                setDirection(e.target.value as "long" | "short")
              }
            >
              <option value="long">Long bias</option>
              <option value="short">Short bias</option>
            </select>
          </label>
          <label className="compact-field">
            <span>Entered At (UTC 1h open)</span>
            <input
              type="text"
              value={enteredAtUtc}
              onChange={(e) => setEnteredAtUtc(e.target.value)}
              placeholder="2024-06-30T12:00:00Z"
            />
          </label>
          <label className="compact-field">
            <span>Entry Price</span>
            <input
              type="number"
              step="any"
              min="0.0001"
              value={entryPriceInput}
              onChange={(e) => setEntryPriceInput(e.target.value)}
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
          <label className="compact-field">
            <span>Invalidation ATR</span>
            <input
              type="number"
              step="0.25"
              min="0.1"
              max="5"
              value={invalidationAtrInput}
              onChange={(e) => setInvalidationAtrInput(e.target.value)}
              className="compact-num-input"
            />
          </label>
          <label className="compact-field">
            <span>Horizon (bars)</span>
            <input
              type="number"
              step="1"
              min="1"
              max="168"
              value={horizonInput}
              onChange={(e) => setHorizonInput(e.target.value)}
              className="compact-num-input"
            />
          </label>
          <button
            type="submit"
            className="mini-btn primary-btn"
            disabled={checkLoading}
          >
            {checkLoading ? "Checking..." : "Run Bias Check"}
          </button>
        </form>

        {formError && (
          <p className="param-error" role="alert">
            {formError}
          </p>
        )}

        {checkError !== null && (
          <StatePanel
            variant="error"
            title="Bias Check request failed"
            error={checkError}
          />
        )}

        {checkResult && (
          <div className="evidence-panel-body">
            <div className="panel-header-inline">
              <span className="panel-meta">
                Explicitly save this complete historical BiasCheckResponse
                snapshot to your private account notes.
              </span>
              <button
                type="button"
                className="mini-btn primary-btn"
                disabled={!signedIn || saveBusy}
                title={
                  signedIn
                    ? "Save complete BiasCheckResponse snapshot to account notes"
                    : "Sign in on Account tab to save Bias Check snapshots"
                }
                onClick={() => void handleSaveSnapshot()}
              >
                {saveBusy ? "Saving snapshot..." : "Save snapshot to notes"}
              </button>
            </div>

            {!signedIn && (
              <p className="panel-meta" role="note">
                Sign in on the Account tab to save Bias Check snapshots. Saved
                history is private to each account.
              </p>
            )}

            {saveNotice && (
              <div className="notice-banner" role="status">
                {saveNotice}
              </div>
            )}

            {saveError !== null && (
              <StatePanel
                variant="error"
                title="Could not save Bias Check snapshot"
                error={saveError}
              />
            )}

            <BiasCheckSnapshotDetails result={checkResult} />
          </div>
        )}
      </div>

      <div
        className="subpanel-block"
        aria-label="Saved Bias Check historical snapshots"
      >
        <div className="panel-header-inline">
          <h4>Saved Bias Check History (Historical Snapshots · Notes)</h4>
          {signedIn && (
            <button
              type="button"
              className="mini-btn"
              disabled={historyLoading}
              onClick={() => setHistoryRefreshSeq((n) => n + 1)}
            >
              {historyLoading ? "Loading..." : "Refresh history"}
            </button>
          )}
        </div>

        <p className="panel-meta">
          Each entry stores the original versioned <code>BiasCheckResponse</code>{" "}
          snapshot under owner-scoped account <code>notes</code> with its
          original UTC <code>as_of</code> and <code>dataset_version</code>.
          Saved records are historical evidence only and are never recalculated.
        </p>

        {!signedIn ? (
          <div className="notice-banner" role="note">
            Sign in on the Account tab to save, view, or delete your own Bias
            Check snapshots. Unsigned sessions cannot read or write account
            history.
          </div>
        ) : (
          <>
            <div className="provenance-strip">
              <span>Account scope: {accountUsername}</span>
              <span>Category: notes (kind: bias_check)</span>
              <span>Saved snapshots: {historyEntries.length}</span>
              {mockEnabled && (
                <span>Mock mode: simulated session storage only</span>
              )}
            </div>

            {historySkippedCount > 0 && (
              <p className="panel-meta" role="status">
                Ignored {historySkippedCount} malformed saved bias-check{" "}
                {historySkippedCount === 1 ? "note" : "notes"}.
              </p>
            )}

            {deleteNotice && (
              <div className="notice-banner" role="status">
                {deleteNotice}
              </div>
            )}

            {deleteError !== null && (
              <StatePanel
                variant="error"
                title="Could not delete saved Bias Check snapshot"
                error={deleteError}
              />
            )}

            {historyLoading && (
              <StatePanel
                variant="loading"
                title="Loading saved Bias Check history"
                message={`Fetching saved historical snapshots for ${accountUsername} from GET /account/data/notes...`}
              />
            )}

            {!historyLoading && historyError !== null && (
              <StatePanel
                variant="error"
                title="Saved Bias Check history unavailable"
                error={historyError}
                onRetry={() => setHistoryRefreshSeq((n) => n + 1)}
              />
            )}

            {!historyLoading &&
              historyError === null &&
              historyEntries.length === 0 && (
                <p className="panel-meta">
                  No saved Bias Check snapshots yet for {accountUsername}. Run a
                  Bias Check above and click &ldquo;Save snapshot to notes&rdquo;
                  to store an immutable historical record.
                </p>
              )}

            {!historyLoading &&
              historyError === null &&
              historyEntries.length > 0 && (
                <ul
                  className="list-plain"
                  aria-label="Saved Bias Check snapshots list"
                >
                  {historyEntries.map((entry) => {
                    const snap = entry.record.response;
                    const isDeleting = Boolean(deletingIds[entry.item_id]);
                    const isExpanded = selectedHistoryId === entry.item_id;
                    return (
                      <li
                        key={entry.item_id}
                        className="bias-history-item"
                      >
                        <div className="bias-history-row">
                          <div>
                            <div>
                              <span className="state-pill">
                                HISTORICAL SNAPSHOT
                              </span>{" "}
                              <strong>
                                {snap.symbol} · {snap.direction.toUpperCase()} ·{" "}
                                {snap.status}
                              </strong>{" "}
                              · Entry {fmtNum(snap.entry_price)} at{" "}
                              {snap.entered_at}
                            </div>
                            <div className="panel-meta">
                              Original As-of (UTC): {snap.as_of} · Dataset:{" "}
                              {snap.dataset_version} · Saved (UTC):{" "}
                              {entry.record.saved_at} · ID: {entry.item_id}
                            </div>
                          </div>
                          <div className="added-item-actions">
                            <button
                              type="button"
                              className="mini-btn"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setSelectedHistoryId((prev) =>
                                  prev === entry.item_id ? null : entry.item_id,
                                )
                              }
                            >
                              {isExpanded ? "Hide snapshot" : "Inspect snapshot"}
                            </button>
                            <button
                              type="button"
                              className="mini-btn"
                              disabled={isDeleting}
                              onClick={() =>
                                void handleDeleteSnapshot(entry.item_id)
                              }
                            >
                              {isDeleting ? "Deleting..." : "Delete"}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="bias-history-detail">
                            <BiasCheckSnapshotDetails
                              result={snap}
                              historicalMeta={{
                                itemId: entry.item_id,
                                savedAtUtc: entry.record.saved_at,
                              }}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
          </>
        )}
      </div>
    </div>
  );
}

export const widget: WidgetDescriptor = {
  id: "bias-research",
  title: "Daily Bias & Bias Check",
  description:
    "Daily-bias validation baseline status (GET /bias/daily) and historical 1h ATR Bias Check with same-session comparison (GET /bias/check).",
  defaultSlot: "main",
  defaultVisible: true,
  defaultOrder: 4,
  requiredData: ["bias"],
  Component: BiasResearchWidget,
};

export default widget;
