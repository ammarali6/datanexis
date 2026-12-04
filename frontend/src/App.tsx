import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readStoredTokens, writeStoredTokens } from "./api/client";
import { createDataService } from "./api/service";
import type {
  AuthTokens,
  Candle,
  EvidenceResponse,
  ExplanationResponse,
  ModelPrediction,
  ModelValidation,
  Timeframe,
  UserResponse,
  ZonesResponse,
  AnalogsResponse,
} from "./api/types";
import { DisclaimerFooter } from "./components/DisclaimerFooter";
import { MockBanner } from "./components/MockBanner";
import { StatePanel } from "./components/StatePanel";
import { type AppRoute, TopBar } from "./components/TopBar";
import { isMockModeEnabled, type MockScenarioId } from "./mocks/config";
import { MockDataService } from "./mocks/mockClient";

const DEFAULT_SYMBOLS = ["BTC/USDT", "ETH/USDT"];
const DEFAULT_TIMEFRAMES: Timeframe[] = ["5m", "15m", "1h", "4h", "1d"];

type MarketBundle = {
  candles: Candle[];
  asOfUtc: string;
  evidence: EvidenceResponse;
  zones: ZonesResponse;
  analogs: AnalogsResponse;
  explanation: ExplanationResponse;
};

function fmtNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export default function App() {
  const mockEnabled = isMockModeEnabled();
  const [mockScenario, setMockScenario] =
    useState<MockScenarioId>("success");
  const [tokens, setTokens] = useState<AuthTokens | null>(() =>
    mockEnabled ? null : readStoredTokens(),
  );

  const serviceRef = useRef(
    createDataService({
      initialScenario: mockScenario,
      onTokensChanged: (next) => {
        setTokens(next);
      },
    }),
  );
  const service = serviceRef.current;

  const [route, setRoute] = useState<AppRoute>("dashboard");
  const [symbols, setSymbols] = useState<string[]>(DEFAULT_SYMBOLS);
  const [timeframes, setTimeframes] =
    useState<Timeframe[]>(DEFAULT_TIMEFRAMES);
  const [symbol, setSymbol] = useState<string>("BTC/USDT");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [marketLoading, setMarketLoading] = useState(true);
  const [marketError, setMarketError] = useState<unknown>(null);
  const [market, setMarket] = useState<MarketBundle | null>(null);

  const [validationLoading, setValidationLoading] = useState(false);
  const [validationError, setValidationError] = useState<unknown>(null);
  const [validation, setValidation] = useState<ModelValidation | null>(null);
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState<unknown>(null);
  const [prediction, setPrediction] = useState<ModelPrediction | null>(null);

  const [account, setAccount] = useState<UserResponse | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<unknown>(null);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [accountMessage, setAccountMessage] = useState("");

  const handleScenarioChange = useCallback(
    (next: MockScenarioId) => {
      setMockScenario(next);
      if (service instanceof MockDataService) {
        service.setScenario(next);
      }
      if (next === "missing-5m") {
        setTimeframe("5m");
        setRoute("dashboard");
      } else if (next === "model-missing" || next === "model-validation") {
        setTimeframe("1h");
        setRoute("model-lab");
      } else if (
        next === "expired-session" ||
        next === "no-account" ||
        next === "authenticated-user" ||
        next === "admin"
      ) {
        setRoute("account");
      } else {
        if (timeframe === "5m") setTimeframe("1h");
        setRoute("dashboard");
      }
      setRefreshTick((n) => n + 1);
    },
    [service, timeframe],
  );

  // Health & symbols bootstrap
  useEffect(() => {
    let active = true;
    void service
      .getHealth()
      .then(() => {
        if (active) setApiHealthy(true);
      })
      .catch(() => {
        if (active) setApiHealthy(false);
      });

    void service
      .getSymbols()
      .then((res) => {
        if (!active) return;
        if (res.symbols.length > 0) setSymbols(res.symbols);
        if (res.timeframes.length > 0) setTimeframes(res.timeframes);
      })
      .catch(() => {
        // Keep configured defaults if symbols call fails; primary market panel handles errors explicitly.
      });

    return () => {
      active = false;
    };
  }, [service, refreshTick]);

  // Dashboard market & evidence fetch
  useEffect(() => {
    let active = true;
    setMarketLoading(true);
    setMarketError(null);

    void Promise.all([
      service.getCandles({ symbol, timeframe, limit: 160 }),
      service.getEvidence({ symbol, timeframe }),
      service.getZones({ symbol, timeframe }),
      service.getAnalogs({ symbol, timeframe }),
      service.getExplain({ symbol, timeframe }),
    ])
      .then(([candlesRes, evidence, zones, analogs, explanation]) => {
        if (!active) return;
        setMarket({
          candles: candlesRes.rows,
          asOfUtc: candlesRes.as_of,
          evidence,
          zones,
          analogs,
          explanation,
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setMarket(null);
        setMarketError(err);
      })
      .finally(() => {
        if (active) setMarketLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, symbol, timeframe, refreshTick]);

  // Model Lab fetch
  useEffect(() => {
    if (route !== "model-lab") return;
    let active = true;

    setValidationLoading(true);
    setValidationError(null);
    void service
      .getModelValidation({ symbol })
      .then((res) => {
        if (active) setValidation(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setValidation(null);
          setValidationError(err);
        }
      })
      .finally(() => {
        if (active) setValidationLoading(false);
      });

    setPredictionLoading(true);
    setPredictionError(null);
    void service
      .getModelPredict({ symbol, timeframe, family: "gru_ensemble" })
      .then((res) => {
        if (active) setPrediction(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setPrediction(null);
          setPredictionError(err);
        }
      })
      .finally(() => {
        if (active) setPredictionLoading(false);
      });

    return () => {
      active = false;
    };
  }, [route, service, symbol, timeframe, refreshTick]);

  // Account check
  useEffect(() => {
    if (!mockEnabled && !tokens) {
      setAccount(null);
      setAccountError(null);
      setAccountLoading(false);
      return;
    }

    let active = true;
    setAccountLoading(true);
    setAccountError(null);

    void service
      .getMe()
      .then((profile) => {
        if (active) setAccount(profile);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setAccount(null);
        setAccountError(err);
        if (!mockEnabled) {
          writeStoredTokens(null);
          setTokens(null);
        }
      })
      .finally(() => {
        if (active) setAccountLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mockEnabled, service, tokens, refreshTick]);

  const latestCandle = useMemo(() => {
    if (!market?.candles.length) return null;
    return market.candles[market.candles.length - 1];
  }, [market]);

  async function handleLoginSubmit(event: React.FormEvent) {
    event.preventDefault();
    setAccountMessage("");
    setAccountError(null);
    try {
      const nextTokens = await service.login({
        username: loginUsername,
        password: loginPassword,
      });
      if (!mockEnabled) {
        setTokens(nextTokens);
      }
      const profile = await service.getMe();
      setAccount(profile);
      setLoginPassword("");
      setAccountMessage(
        mockEnabled
          ? "Simulated mock sign-in only (no server account created or verified)."
          : `Signed in as ${profile.username}.`,
      );
    } catch (err: unknown) {
      setAccountError(err);
    }
  }

  async function handleSignOut() {
    setAccountMessage("");
    try {
      await service.logout();
    } finally {
      setAccount(null);
      if (!mockEnabled) {
        writeStoredTokens(null);
        setTokens(null);
      }
      setAccountMessage("Signed out.");
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-workspace">
        Skip to workspace
      </a>

      {mockEnabled && (
        <MockBanner
          scenario={mockScenario}
          onChangeScenario={handleScenarioChange}
        />
      )}

      <TopBar
        route={route}
        onChangeRoute={setRoute}
        symbols={symbols}
        timeframes={timeframes}
        symbol={symbol}
        timeframe={timeframe}
        onChangeSymbol={setSymbol}
        onChangeTimeframe={setTimeframe}
        account={account}
        apiHealthy={apiHealthy}
        isMock={mockEnabled}
      />

      <div className="workspace-toolbar" role="toolbar" aria-label="Chart tools">
        <div className="toolbar-group">
          <button type="button" disabled title="Drawing tools added in Phase 4">
            Drawings (Phase 4)
          </button>
          <button type="button" disabled title="Indicators dialog added in Phase 3">
            Indicators (Phase 3)
          </button>
          <button type="button" disabled title="Theme presets added in Phase 5">
            Theme: Midnight
          </button>
          <button type="button" disabled title="UTC Replay added in Phase 7">
            Replay UTC (Phase 7)
          </button>
        </div>
        <span className="toolbar-note">
          Closed backend history · Live Binance Spot overlay is display-only
        </span>
      </div>

      <main id="main-workspace" className="main-content">
        {route === "dashboard" && (
          <div className="dashboard-grid">
            <section className="panel" aria-label="Chart workspace">
              <div className="panel-header">
                <h2>
                  {symbol} · {timeframe} Chart Workspace
                </h2>
                <span className="panel-meta">
                  As-of (UTC): {market?.asOfUtc ?? "—"}
                </span>
              </div>

              {marketLoading && (
                <StatePanel
                  variant="loading"
                  title="Loading closed historical candles"
                  message={`Fetching ${symbol} ${timeframe} closed bars and evidence from ${mockEnabled ? "development mock fixtures" : "FastAPI backend"}...`}
                />
              )}

              {!marketLoading && marketError !== null && (
                <StatePanel
                  variant="error"
                  title={`Unable to load ${symbol} (${timeframe})`}
                  error={marketError}
                  onRetry={() => setRefreshTick((n) => n + 1)}
                  actionLabel={timeframe === "5m" ? "Switch to 1h" : undefined}
                  onAction={
                    timeframe === "5m" ? () => setTimeframe("1h") : undefined
                  }
                />
              )}

              {!marketLoading &&
                marketError === null &&
                market &&
                market.candles.length === 0 && (
                  <StatePanel
                    variant="empty"
                    title="No closed candles available"
                    message={`The API returned 0 closed candles for ${symbol} (${timeframe}).`}
                  />
                )}

              {!marketLoading &&
                marketError === null &&
                market &&
                market.candles.length > 0 && (
                  <div className="chart-placeholder">
                    <div className="chart-summary-box">
                      <h3>
                        Phase 1 Shell Ready · {market.candles.length} Closed Bars
                        Loaded
                      </h3>
                      <p className="panel-meta">
                        Interactive KLineCharts canvas and optional Binance Spot
                        live feed will render here in Phase 2.
                      </p>
                      {latestCandle && (
                        <div className="metric-grid">
                          <div className="metric-card">
                            <span>Latest Open (UTC)</span>
                            <strong>{latestCandle.timestamp}</strong>
                          </div>
                          <div className="metric-card">
                            <span>Close</span>
                            <strong>{fmtNumber(latestCandle.close)}</strong>
                          </div>
                          <div className="metric-card">
                            <span>High / Low</span>
                            <strong>
                              {fmtNumber(latestCandle.high)} /{" "}
                              {fmtNumber(latestCandle.low)}
                            </strong>
                          </div>
                          <div className="metric-card">
                            <span>Volume</span>
                            <strong>{fmtNumber(latestCandle.volume)}</strong>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
            </section>

            <aside className="sidebar-stack" aria-label="Evidence sidebar">
              <section className="panel">
                <div className="panel-header">
                  <h3>Market Evidence</h3>
                  <span className="panel-meta">
                    {market?.evidence.dataset_version ?? "—"}
                  </span>
                </div>
                {market ? (
                  <div className="metric-grid">
                    <div className="metric-card">
                      <span>Trend State</span>
                      <strong>{market.evidence.structure.trend_state}</strong>
                    </div>
                    <div className="metric-card">
                      <span>Zones Detected</span>
                      <strong>{market.zones.zones.length}</strong>
                    </div>
                    <div className="metric-card">
                      <span>Analogs (n)</span>
                      <strong>{market.analogs.summary.n}</strong>
                    </div>
                    <div className="metric-card">
                      <span>Data Quality</span>
                      <strong>
                        {market.evidence.data_quality.is_warmup
                          ? "Warmup"
                          : market.evidence.data_quality.gap_in_lookback
                            ? "Gap detected"
                            : "Verified"}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <p className="panel-meta">
                    Evidence loads alongside closed market candles.
                  </p>
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <h3>Backend Explanation</h3>
                  <span className="panel-meta">
                    {market?.explanation.used_fallback ? "Fallback" : "Template"}
                  </span>
                </div>
                {market ? (
                  <ul className="list-plain">
                    {market.explanation.sections.map((section) => (
                      <li key={section.title}>
                        <div>
                          <strong>{section.title}</strong>
                          <div className="panel-meta">{section.text}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="panel-meta">
                    Waiting for backend explanation response.
                  </p>
                )}
              </section>
            </aside>
          </div>
        )}

        {route === "model-lab" && (
          <div className="two-col-grid">
            <section className="panel" aria-label="Model validation">
              <div className="panel-header">
                <h2>Model Validation ({symbol})</h2>
                <span className="panel-meta">Validation split only</span>
              </div>
              {validationLoading && (
                <StatePanel
                  variant="loading"
                  title="Loading validation metrics"
                  message="Fetching validation-only model evaluation report..."
                />
              )}
              {!validationLoading && validationError !== null && (
                <StatePanel
                  variant="error"
                  title="Validation report unavailable"
                  error={validationError}
                  onRetry={() => setRefreshTick((n) => n + 1)}
                />
              )}
              {!validationLoading && !validationError && validation && (
                <div className="metric-grid">
                  {Object.entries(validation.models).map(([family, entry]) => (
                    <div className="metric-card" key={family}>
                      <span>{family}</span>
                      <strong>
                        ROC AUC:{" "}
                        {fmtNumber(
                          entry.metrics.roc_auc as number | undefined,
                          3,
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel" aria-label="Model prediction">
              <div className="panel-header">
                <h2>Model Prediction ({symbol} · {timeframe})</h2>
                <span className="panel-meta">Primary 1h timeframe only</span>
              </div>
              {predictionLoading && (
                <StatePanel
                  variant="loading"
                  title="Loading model prediction"
                  message="Requesting causal 1h prediction from backend registry..."
                />
              )}
              {!predictionLoading && predictionError !== null && (
                <StatePanel
                  variant="error"
                  title="Prediction unavailable"
                  error={predictionError}
                  actionLabel={timeframe !== "1h" ? "Switch to 1h" : undefined}
                  onAction={
                    timeframe !== "1h" ? () => setTimeframe("1h") : undefined
                  }
                />
              )}
              {!predictionLoading && !predictionError && prediction && (
                <div className="metric-grid">
                  <div className="metric-card">
                    <span>Probability Up ({prediction.label_horizon_candles}h)</span>
                    <strong>{(prediction.probability_up * 100).toFixed(1)}%</strong>
                  </div>
                  <div className="metric-card">
                    <span>Model Version</span>
                    <strong>{prediction.model_version}</strong>
                  </div>
                  <div className="metric-card">
                    <span>Note</span>
                    <strong>{prediction.calibration_note}</strong>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {route === "account" && (
          <div className="two-col-grid">
            <section className="panel" aria-label="Account status">
              <div className="panel-header">
                <h2>Account &amp; Session</h2>
                <span className="panel-meta">
                  {mockEnabled
                    ? "Simulated local fixtures (no server account)"
                    : "FastAPI owner-scoped session"}
                </span>
              </div>

              {accountLoading && (
                <StatePanel
                  variant="loading"
                  title="Checking session"
                  message="Verifying current session profile..."
                />
              )}

              {!accountLoading && accountError !== null && (
                <StatePanel
                  variant="error"
                  title="Session requires sign-in"
                  error={accountError}
                />
              )}

              {!accountLoading && account && (
                <div className="form-stack">
                  <div className="metric-grid">
                    <div className="metric-card">
                      <span>Username</span>
                      <strong>{account.username}</strong>
                    </div>
                    <div className="metric-card">
                      <span>Role</span>
                      <strong>{account.role}</strong>
                    </div>
                  </div>
                  <button type="button" onClick={() => void handleSignOut()}>
                    Sign out
                  </button>
                </div>
              )}

              {!accountLoading && !account && (
                <form
                  className="form-stack"
                  onSubmit={(event) => void handleLoginSubmit(event)}
                >
                  <label>
                    Username
                    <input
                      type="text"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      autoComplete="username"
                      required
                    />
                  </label>
                  <label>
                    Password
                    <input
                      type="password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <button type="submit" className="primary-btn">
                    Sign in
                  </button>
                </form>
              )}

              {accountMessage && <p className="panel-meta">{accountMessage}</p>}
            </section>
          </div>
        )}
      </main>

      <DisclaimerFooter
        disclaimer={market?.evidence.disclaimer}
        datasetVersion={market?.evidence.dataset_version}
        asOfUtc={market?.asOfUtc}
        source={
          mockEnabled
            ? `Mock fixtures (${mockScenario})`
            : market?.evidence.source
        }
      />
    </div>
  );
}
