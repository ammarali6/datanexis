import type {
  DailyBiasResponse,
  ModelPrediction,
  ModelValidation,
  Timeframe,
} from "../../api/types";
import { StatePanel } from "../../components/StatePanel";

export const MODEL_FAMILIES = [
  "gru_ensemble",
  "lightgbm",
  "logistic_regression",
] as const;

type ModelLabPanelProps = {
  symbol: string;
  timeframe: Timeframe;
  modelFamily: string;
  onChangeModelFamily: (family: string) => void;
  onSwitchTo1h: () => void;
  validation: ModelValidation | null;
  validationLoading: boolean;
  validationError: unknown;
  prediction: ModelPrediction | null;
  predictionLoading: boolean;
  predictionError: unknown;
  dailyBias: DailyBiasResponse | null;
  dailyBiasLoading: boolean;
  dailyBiasError: unknown;
  onRetry: () => void;
};

function fmtMetric(val: unknown, digits = 3): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  return val.toFixed(digits);
}

export function ModelLabPanel({
  symbol,
  timeframe,
  modelFamily,
  onChangeModelFamily,
  onSwitchTo1h,
  validation,
  validationLoading,
  validationError,
  prediction,
  predictionLoading,
  predictionError,
  dailyBias,
  dailyBiasLoading,
  dailyBiasError,
  onRetry,
}: ModelLabPanelProps) {
  return (
    <div className="model-lab-layout">
      <div className="notice-banner" role="note">
        <strong>Research Governance:</strong> Model Lab reports{" "}
        <strong>validation split</strong> metrics only. The locked final test
        set is never queried or displayed, training is disabled in the UI, and
        probabilities are research estimates rather than trading advice.
      </div>

      <div className="two-col-grid">
        <section className="panel" aria-label="Model validation metrics">
          <div className="panel-header">
            <h2>Validation Comparison ({symbol})</h2>
            <span className="panel-meta">
              {validation
                ? `Dataset ${validation.dataset_version} · ${validation.timeframe} (${validation.label_horizon_candles}h horizon)`
                : "Validation split only"}
            </span>
          </div>

          {validationLoading && (
            <StatePanel
              variant="loading"
              title="Loading validation report"
              message="Fetching validation-only metrics and bootstrap intervals..."
            />
          )}

          {!validationLoading && validationError !== null && (
            <StatePanel
              variant="error"
              title="Validation report unavailable"
              error={validationError}
              onRetry={onRetry}
            />
          )}

          {!validationLoading && !validationError && validation && (
            <div className="evidence-panel-body">
              <div className="provenance-strip">
                <span>
                  Train: {validation.train_rows.toLocaleString()} rows (
                  {validation.train_start.slice(0, 10)} to{" "}
                  {validation.train_end.slice(0, 10)})
                </span>
                <span>
                  Val: {validation.validation_rows.toLocaleString()} rows (
                  {validation.validation_start.slice(0, 10)} to{" "}
                  {validation.validation_end.slice(0, 10)})
                </span>
              </div>

              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Model Family</th>
                      <th>Metric</th>
                      <th>Score</th>
                      <th>95% Bootstrap CI</th>
                      <th>Seed Mean ± Std</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(validation.models).flatMap(
                      ([family, entry]) => {
                        const metricEntries = Object.entries(entry.metrics);
                        return metricEntries.map(([metricKey, metricVal], i) => {
                          const ci =
                            entry.bootstrap_95_percent_intervals[metricKey];
                          const seed = entry.seed_metrics_mean_std?.[metricKey];
                          return (
                            <tr key={`${family}-${metricKey}`}>
                              <td>{i === 0 ? <strong>{family}</strong> : ""}</td>
                              <td>{metricKey}</td>
                              <td>{fmtMetric(metricVal, 4)}</td>
                              <td>
                                {ci && ci.low !== null && ci.high !== null
                                  ? `[${ci.low.toFixed(4)}, ${ci.high.toFixed(4)}]`
                                  : "—"}
                              </td>
                              <td>
                                {seed
                                  ? `${seed.mean.toFixed(4)} ± ${seed.std.toFixed(4)}`
                                  : "—"}
                              </td>
                            </tr>
                          );
                        });
                      },
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        <section className="panel" aria-label="Model prediction and drivers">
          <div className="panel-header">
            <h2>
              Model Prediction ({symbol} · {timeframe})
            </h2>
            <label className="compact-field">
              <span>Family</span>
              <select
                aria-label="Model family"
                value={modelFamily}
                onChange={(e) => onChangeModelFamily(e.target.value)}
              >
                {MODEL_FAMILIES.map((fam) => (
                  <option key={fam} value={fam}>
                    {fam}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {timeframe !== "1h" && (
            <div className="notice-banner" role="status">
              Supervised model inference is supported only on the primary{" "}
              <strong>1h</strong> timeframe (selected: {timeframe}).
            </div>
          )}

          {predictionLoading && (
            <StatePanel
              variant="loading"
              title="Loading causal prediction"
              message={`Evaluating ${modelFamily} on closed ${symbol} ${timeframe} features...`}
            />
          )}

          {!predictionLoading && predictionError !== null && (
            <StatePanel
              variant="error"
              title="Model prediction unavailable"
              error={predictionError}
              onRetry={onRetry}
              actionLabel={timeframe !== "1h" ? "Switch to 1h" : undefined}
              onAction={timeframe !== "1h" ? onSwitchTo1h : undefined}
            />
          )}

          {!predictionLoading && !predictionError && prediction && (
            <div className="evidence-panel-body">
              <div className="provenance-strip">
                <span>Model: {prediction.model_family}</span>
                <span>Version: {prediction.model_version}</span>
                <span>Dataset: {prediction.dataset_version}</span>
                <span>As-of (UTC): {prediction.as_of}</span>
              </div>

              <div className="metric-grid">
                <div className="metric-card">
                  <span>
                    Probability Up ({prediction.label_horizon_candles}h)
                  </span>
                  <strong>
                    {(prediction.probability_up * 100).toFixed(2)}%
                  </strong>
                </div>
                <div className="metric-card">
                  <span>Timeframe</span>
                  <strong>{prediction.timeframe}</strong>
                </div>
                <div className="metric-card">
                  <span>Calibration Note</span>
                  <strong>{prediction.calibration_note}</strong>
                </div>
              </div>

              <div className="subpanel-block">
                <h4>Feature Driver Evidence</h4>
                {prediction.feature_driver_evidence.length === 0 ? (
                  <p className="panel-meta">No feature drivers returned.</p>
                ) : (
                  <ul className="list-plain">
                    {prediction.feature_driver_evidence.map((driver) => (
                      <li key={driver.feature}>
                        <span>
                          {driver.feature}{" "}
                          <span className="panel-meta">({driver.scale})</span>
                        </span>
                        <strong
                          className={
                            driver.impact >= 0 ? "driver-pos" : "driver-neg"
                          }
                        >
                          {driver.impact >= 0 ? "+" : ""}
                          {driver.impact.toFixed(4)}
                        </strong>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <p className="panel-meta">{prediction.disclaimer}</p>
            </div>
          )}
        </section>
      </div>

      <section className="panel" aria-label="Daily bias validation baselines">
        <div className="panel-header">
          <h2>Daily Bias Research Status ({symbol} · 1h source)</h2>
          <span className="panel-meta">
            {dailyBias
              ? `Dataset ${dailyBias.dataset_version} · As-of (UTC): ${dailyBias.as_of}`
              : "GET /bias/daily"}
          </span>
        </div>

        {dailyBiasLoading && (
          <StatePanel
            variant="loading"
            title="Loading daily-bias baselines"
            message="Fetching validation baselines and model retention status..."
          />
        )}

        {!dailyBiasLoading && dailyBiasError !== null && (
          <StatePanel
            variant="error"
            title="Daily-bias status unavailable"
            error={dailyBiasError}
            onRetry={onRetry}
          />
        )}

        {!dailyBiasLoading && !dailyBiasError && dailyBias && (
          <div className="evidence-panel-body">
            <div className="metric-grid">
              <div className="metric-card">
                <span>Daily Bullish Probability</span>
                <strong>Unavailable ({dailyBias.model_status})</strong>
              </div>
              <div className="metric-card">
                <span>Status</span>
                <strong>{dailyBias.status}</strong>
              </div>
              <div className="metric-card">
                <span>Train / Val Days</span>
                <strong>
                  {dailyBias.train_sample_count} / {dailyBias.validation_sample_count}
                </strong>
              </div>
              <div className="metric-card">
                <span>Eval Split Days</span>
                <strong>{dailyBias.evaluation_sample_count}</strong>
              </div>
            </div>

            <div className="notice-banner" role="note">
              No daily-bias model met the predeclared validation retention rule,
              so <code>prediction_probability_bullish</code> is{" "}
              <strong>unavailable</strong> (never rendered as 0% or a directional
              prediction).
            </div>

            {dailyBias.baselines.length > 0 && (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Baseline</th>
                      <th>Train Bullish Rate</th>
                      <th>Eval N</th>
                      <th>Validation Accuracy</th>
                      <th>95% Wilson CI</th>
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
                            ? `${(b.training_bullish_rate * 100).toFixed(2)}%`
                            : "—"}
                        </td>
                        <td>{b.validation_accuracy.n}</td>
                        <td>
                          {b.validation_accuracy.status === "ok" &&
                          b.validation_accuracy.rate !== null
                            ? `${(b.validation_accuracy.rate * 100).toFixed(2)}% (${b.validation_accuracy.events}/${b.validation_accuracy.n})`
                            : "Insufficient evidence (N < 30)"}
                        </td>
                        <td>
                          {b.validation_accuracy.ci_low !== null &&
                          b.validation_accuracy.ci_high !== null
                            ? `[${(b.validation_accuracy.ci_low * 100).toFixed(1)}%, ${(b.validation_accuracy.ci_high * 100).toFixed(1)}%]`
                            : "—"}
                        </td>
                        <td>
                          {b.validation_accuracy_bootstrap_95.low !== null &&
                          b.validation_accuracy_bootstrap_95.high !== null
                            ? `[${(b.validation_accuracy_bootstrap_95.low * 100).toFixed(1)}%, ${(b.validation_accuracy_bootstrap_95.high * 100).toFixed(1)}%]`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <p className="panel-meta">{dailyBias.disclaimer}</p>
          </div>
        )}
      </section>
    </div>
  );
}
