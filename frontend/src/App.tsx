import { useCallback, useEffect, useRef, useState } from "react";
import { readStoredTokens, toUtcIso, writeStoredTokens } from "./api/client";
import { createDataService } from "./api/service";
import type {
  AnalogsResponse,
  AuthTokens,
  Candle,
  EvidenceResponse,
  ExplanationResponse,
  IndicatorSeriesResponse,
  ModelPrediction,
  ModelValidation,
  Timeframe,
  UserResponse,
} from "./api/types";
import {
  BinanceLiveClient,
  type LiveCandleUpdate,
  type LiveFeedState,
} from "./chart/binanceLive";
import { KlineChartCanvas } from "./chart/KlineChartCanvas";
import { DisclaimerFooter } from "./components/DisclaimerFooter";
import { MockBanner } from "./components/MockBanner";
import { StatePanel } from "./components/StatePanel";
import { type AppRoute, TopBar } from "./components/TopBar";
import {
  canRedoDrawing,
  canUndoDrawing,
  createDrawingHistory,
  currentDrawings,
  type DrawingHistoryState,
  pushDrawingSnapshot,
  redoDrawingSnapshot,
  undoDrawingSnapshot,
} from "./drawings/history";
import {
  type ActiveDrawingTool,
  type DrawingPoint,
  type DrawingRecord,
  drawingStorageItemId,
  validateDrawingsPayload,
} from "./drawings/types";
import { DrawingPanel } from "./features/drawings/DrawingPanel";
import { AccountPanel } from "./features/account/AccountPanel";
import { AnalogsPanel } from "./features/evidence/AnalogsPanel";
import { StructureQualityPanel } from "./features/evidence/StructureQualityPanel";
import { ZonesPanel } from "./features/evidence/ZonesPanel";
import { IndicatorsDialog } from "./features/indicators/IndicatorsDialog";
import { ThemeDialog } from "./features/themes/ThemeDialog";
import {
  DEFAULT_CANDLE_PRESET_ID,
  DEFAULT_CANVAS_THEME_ID,
  getCandlePreset,
  getCanvasTheme,
} from "./themes/registry";
import {
  DEFAULT_INDICATOR_SET,
  getIndicatorAdapter,
} from "./indicators/registry";
import type { ActiveIndicatorConfig } from "./indicators/types";
import { isMockModeEnabled, type MockScenarioId } from "./mocks/config";
import { MockDataService } from "./mocks/mockClient";

const DEFAULT_SYMBOLS = ["BTC/USDT", "ETH/USDT"];
const DEFAULT_TIMEFRAMES: Timeframe[] = ["5m", "15m", "1h", "4h", "1d"];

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
  const [replayLocalInput, setReplayLocalInput] = useState("");
  const replayUtc = toUtcIso(replayLocalInput);
  const isReplay = Boolean(replayUtc);

  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Separate fast candle state from heavier evidence/explain state
  const [candlesLoading, setCandlesLoading] = useState(true);
  const [candlesError, setCandlesError] = useState<unknown>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [candlesAsOfUtc, setCandlesAsOfUtc] = useState<string>("—");

  const [evidenceLoading, setEvidenceLoading] = useState(true);
  const [evidenceError, setEvidenceError] = useState<unknown>(null);
  const [evidence, setEvidence] = useState<EvidenceResponse | null>(null);
  const [explanation, setExplanation] = useState<ExplanationResponse | null>(
    null,
  );
  const [showZonesOnChart, setShowZonesOnChart] = useState(true);
  const [analogsDetail, setAnalogsDetail] = useState<AnalogsResponse | null>(
    null,
  );
  const [analogsLoading, setAnalogsLoading] = useState(false);
  const [analogsError, setAnalogsError] = useState<unknown>(null);

  // Optional Binance display-only live WebSocket feed
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [liveState, setLiveState] = useState<LiveFeedState>("off");
  const [liveDetail, setLiveDetail] = useState("");
  const [liveBar, setLiveBar] = useState<LiveCandleUpdate | null>(null);
  const [liveReconnectSeq, setLiveReconnectSeq] = useState(0);
  const liveClientRef = useRef<BinanceLiveClient | null>(null);

  // Indicators per (symbol, timeframe)
  const [indicatorsDialogOpen, setIndicatorsDialogOpen] = useState(false);
  const [indicatorSetsByMarket, setIndicatorSetsByMarket] = useState<
    Record<string, ActiveIndicatorConfig[]>
  >({});
  const marketKey = `${symbol}:${timeframe}`;
  const activeIndicators =
    indicatorSetsByMarket[marketKey] ?? DEFAULT_INDICATOR_SET;
  const [indicatorSeries, setIndicatorSeries] =
    useState<IndicatorSeriesResponse | null>(null);
  const [indicatorError, setIndicatorError] = useState<unknown>(null);
  const [indicatorLoading, setIndicatorLoading] = useState(false);

  // Drawings per user + symbol + timeframe with bounded undo/redo
  const [activeDrawingTool, setActiveDrawingTool] =
    useState<ActiveDrawingTool>("cursor");
  const [magnetEnabled, setMagnetEnabled] = useState(false);
  const [drawingHistoriesByScope, setDrawingHistoriesByScope] = useState<
    Record<string, DrawingHistoryState>
  >({});
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(
    null,
  );
  const [drawingSaveBusy, setDrawingSaveBusy] = useState(false);
  const [drawingSaveStatus, setDrawingSaveStatus] = useState("");
  const [drawingImportError, setDrawingImportError] = useState("");

  // Themes (committed + live preview)
  const [themeDialogOpen, setThemeDialogOpen] = useState(false);
  const [canvasThemeId, setCanvasThemeId] = useState(DEFAULT_CANVAS_THEME_ID);
  const [candlePresetId, setCandlePresetId] = useState(DEFAULT_CANDLE_PRESET_ID);
  const [previewCanvasThemeId, setPreviewCanvasThemeId] = useState<string | null>(
    null,
  );
  const [previewCandlePresetId, setPreviewCandlePresetId] = useState<string | null>(
    null,
  );
  const activeCanvasTheme = getCanvasTheme(
    previewCanvasThemeId ?? canvasThemeId,
  );
  const activeCandlePreset = getCandlePreset(
    previewCandlePresetId ?? candlePresetId,
  );

  // Apply CSS custom properties for active canvas theme
  useEffect(() => {
    const root = document.documentElement;
    root.style.colorScheme = activeCanvasTheme.colorScheme;
    for (const [token, value] of Object.entries(activeCanvasTheme.tokens)) {
      root.style.setProperty(token, value);
    }
  }, [activeCanvasTheme]);

  const [validationLoading, setValidationLoading] = useState(false);
  const [validationError, setValidationError] = useState<unknown>(null);
  const [validation, setValidation] = useState<ModelValidation | null>(null);
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState<unknown>(null);
  const [prediction, setPrediction] = useState<ModelPrediction | null>(null);

  const [account, setAccount] = useState<UserResponse | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<unknown>(null);
  const [sessionNotice, setSessionNotice] = useState("");
  const [prefSaveStatus, setPrefSaveStatus] = useState("");

  const drawingScopeKey = account
    ? `${account.username}:${drawingStorageItemId(symbol, timeframe)}`
    : `anon:${drawingStorageItemId(symbol, timeframe)}`;
  const currentHistory =
    drawingHistoriesByScope[drawingScopeKey] ?? createDrawingHistory();
  const activeDrawings = currentDrawings(currentHistory);

  const commitDrawings = useCallback(
    (next: DrawingRecord[]) => {
      setDrawingSaveStatus("Unsaved changes");
      setDrawingHistoriesByScope((prev) => {
        const base = prev[drawingScopeKey] ?? createDrawingHistory();
        return {
          ...prev,
          [drawingScopeKey]: pushDrawingSnapshot(base, next),
        };
      });
    },
    [drawingScopeKey],
  );

  const handleScenarioChange = useCallback(
    (next: MockScenarioId) => {
      setMockScenario(next);
      setSessionNotice("");
      setPrefSaveStatus("");
      setDrawingHistoriesByScope({});
      setSelectedDrawingId(null);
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
        // Retain configured defaults on startup failure; main panel surfaces errors explicitly.
      });

    return () => {
      active = false;
    };
  }, [service, refreshTick]);

  // 1) Fast closed-candle history load
  useEffect(() => {
    let active = true;
    setCandlesLoading(true);
    setCandlesError(null);
    setLiveBar(null);

    void service
      .getCandles({
        symbol,
        timeframe,
        limit: 500,
        end: replayUtc,
      })
      .then((res) => {
        if (!active) return;
        setCandles(res.rows);
        setCandlesAsOfUtc(res.as_of);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setCandles([]);
        setCandlesAsOfUtc("—");
        setCandlesError(err);
      })
      .finally(() => {
        if (active) setCandlesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, symbol, timeframe, replayUtc, refreshTick]);

  // 2) Sequential/independent evidence + explanation load (Evidence includes zones + analogs summary)
  useEffect(() => {
    let active = true;
    setEvidenceLoading(true);
    setEvidenceError(null);
    setAnalogsDetail(null);
    setAnalogsError(null);

    void service
      .getEvidence({ symbol, timeframe, t: replayUtc })
      .then(async (ev) => {
        if (!active) return;
        setEvidence(ev);
        try {
          const ex = await service.getExplain({
            symbol,
            timeframe,
            t: replayUtc,
          });
          if (active) setExplanation(ex);
        } catch {
          if (active) setExplanation(null);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setEvidence(null);
        setExplanation(null);
        setEvidenceError(err);
      })
      .finally(() => {
        if (active) setEvidenceLoading(false);
      });

    return () => {
      active = false;
    };
  }, [service, symbol, timeframe, replayUtc, refreshTick]);

  const handleLoadAnalogs = useCallback(() => {
    setAnalogsLoading(true);
    setAnalogsError(null);
    void service
      .getAnalogs({ symbol, timeframe, t: replayUtc })
      .then((res) => {
        setAnalogsDetail(res);
      })
      .catch((err: unknown) => {
        setAnalogsDetail(null);
        setAnalogsError(err);
      })
      .finally(() => {
        setAnalogsLoading(false);
      });
  }, [service, symbol, timeframe, replayUtc]);

  function stepReplayByHours(deltaHours: number) {
    const baseMs = replayUtc
      ? Date.parse(replayUtc)
      : Date.parse(candlesAsOfUtc);
    if (Number.isNaN(baseMs)) return;
    const target = new Date(baseMs + deltaHours * 3600 * 1000);
    // Format for datetime-local in local timezone (YYYY-MM-DDTHH:MM)
    const pad = (n: number) => String(n).padStart(2, "0");
    const localFormatted = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
    setReplayLocalInput(localFormatted);
  }

  // 3) Optional Binance Spot WebSocket (display-only; stopped during replay or missing history)
  useEffect(() => {
    if (!liveClientRef.current) {
      liveClientRef.current = new BinanceLiveClient({
        onStateChange: (state, _attempt, detail) => {
          setLiveState(state);
          setLiveDetail(detail ?? "");
        },
        onCandle: (bar) => {
          setLiveBar(bar);
        },
      });
    }
    const client = liveClientRef.current;

    if (isReplay) {
      setLiveBar(null);
      client.disconnect(
        "paused-replay",
        "Live feed paused while historical UTC replay is active.",
      );
      return;
    }

    if (!liveEnabled || candlesError !== null || candles.length === 0) {
      setLiveBar(null);
      client.disconnect("off", "Live feed off.");
      return;
    }

    client.connect(symbol, timeframe);

    return () => {
      client.disconnect("off", "Live feed disconnected.");
    };
  }, [
    liveEnabled,
    isReplay,
    symbol,
    timeframe,
    candlesError,
    candles.length,
    liveReconnectSeq,
  ]);

  // 4) Backend indicator series fetch (zero browser calculation fallback)
  useEffect(() => {
    if (candlesError !== null || candles.length === 0) {
      setIndicatorSeries(null);
      setIndicatorError(null);
      setIndicatorLoading(false);
      return;
    }
    if (activeIndicators.length === 0) {
      setIndicatorSeries(null);
      setIndicatorError(null);
      setIndicatorLoading(false);
      return;
    }

    let active = true;
    setIndicatorLoading(true);
    setIndicatorError(null);

    void service
      .postIndicatorSeries({
        symbol,
        timeframe,
        limit: 500,
        end: replayUtc,
        indicators: activeIndicators.map((item) => ({
          id: item.id,
          instance_id: item.instance_id,
          params: item.params,
        })),
      })
      .then((res) => {
        if (active) setIndicatorSeries(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setIndicatorSeries(null);
          setIndicatorError(err);
        }
      })
      .finally(() => {
        if (active) setIndicatorLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    service,
    symbol,
    timeframe,
    replayUtc,
    candlesError,
    candles.length,
    activeIndicators,
    refreshTick,
  ]);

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
      .getModelPredict({
        symbol,
        timeframe,
        family: "gru_ensemble",
        t: replayUtc,
      })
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
  }, [route, service, symbol, timeframe, replayUtc, refreshTick]);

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
        if (active) {
          setAccount(profile);
          setSessionNotice("");
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setAccount(null);
        setAccountError(err);
        setDrawingHistoriesByScope({});
        setSelectedDrawingId(null);
        if (!mockEnabled) {
          writeStoredTokens(null);
          setTokens(null);
          setSessionNotice("Your session expired or was revoked. Please sign in again.");
        }
      })
      .finally(() => {
        if (active) setAccountLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mockEnabled, service, tokens, refreshTick]);

  // Load saved preferences (themes) & drawings for authenticated user
  useEffect(() => {
    setSelectedDrawingId(null);
    setDrawingSaveStatus("");
    setDrawingImportError("");
    if (!account) {
      setCanvasThemeId(DEFAULT_CANVAS_THEME_ID);
      setCandlePresetId(DEFAULT_CANDLE_PRESET_ID);
      return;
    }

    let active = true;
    void service
      .listAccountData<{ canvasTheme?: unknown; candlePreset?: unknown }>(
        "preferences",
      )
      .then((res) => {
        if (!active) return;
        const pref = res.items.find((item) => item.item_id === "default");
        if (typeof pref?.data.canvasTheme === "string") {
          setCanvasThemeId(getCanvasTheme(pref.data.canvasTheme).id);
        }
        if (typeof pref?.data.candlePreset === "string") {
          setCandlePresetId(getCandlePreset(pref.data.candlePreset).id);
        }
      })
      .catch(() => {
        // Keep defaults on preference load error.
      });

    const itemId = drawingStorageItemId(symbol, timeframe);
    const scopeKey = `${account.username}:${itemId}`;

    void service
      .listAccountData<{ drawings?: unknown }>("drawings")
      .then((res) => {
        if (!active) return;
        const found = res.items.find((item) => item.item_id === itemId);
        if (!found) {
          setDrawingHistoriesByScope((prev) => ({
            ...prev,
            [scopeKey]: createDrawingHistory([]),
          }));
          return;
        }
        const validated = validateDrawingsPayload(found.data.drawings ?? []);
        if (validated.ok) {
          setDrawingHistoriesByScope((prev) => ({
            ...prev,
            [scopeKey]: createDrawingHistory(validated.drawings),
          }));
          setDrawingSaveStatus(`Loaded ${validated.drawings.length} saved`);
        } else {
          setDrawingImportError(`Saved drawing data rejected: ${validated.error}`);
        }
      })
      .catch(() => {
        // Keep current session state cleanly if list fails.
      });

    return () => {
      active = false;
    };
  }, [account, service, symbol, timeframe]);

  async function handleSaveDrawings() {
    if (!account) return;
    setDrawingSaveBusy(true);
    setDrawingSaveStatus("");
    const itemId = drawingStorageItemId(symbol, timeframe);
    try {
      await service.saveAccountData("drawings", itemId, {
        drawings: activeDrawings,
      });
      setDrawingSaveStatus(`Saved (${activeDrawings.length}) to ${account.username}`);
    } catch (err: unknown) {
      setDrawingSaveStatus(
        err instanceof Error ? `Save failed: ${err.message}` : "Save failed",
      );
    } finally {
      setDrawingSaveBusy(false);
    }
  }

  async function handleSavePreferences(
    cTheme = canvasThemeId,
    cPreset = candlePresetId,
  ) {
    if (!account) return;
    setPrefSaveStatus("");
    try {
      await service.saveAccountData("preferences", "default", {
        canvasTheme: cTheme,
        candlePreset: cPreset,
        defaultSymbol: symbol,
        defaultTimeframe: timeframe,
      });
      setPrefSaveStatus(`Preferences saved for ${account.username}.`);
    } catch (err: unknown) {
      setPrefSaveStatus(
        err instanceof Error
          ? `Could not save preferences: ${err.message}`
          : "Could not save preferences.",
      );
    }
  }

  async function handleSignOut() {
    setSessionNotice("");
    setPrefSaveStatus("");
    try {
      await service.logout();
    } finally {
      setAccount(null);
      setDrawingHistoriesByScope({});
      setSelectedDrawingId(null);
      setCanvasThemeId(DEFAULT_CANVAS_THEME_ID);
      setCandlePresetId(DEFAULT_CANDLE_PRESET_ID);
      if (!mockEnabled) {
        writeStoredTokens(null);
        setTokens(null);
      }
      setSessionNotice("Signed out cleanly.");
    }
  }

  const liveActive = liveEnabled && !isReplay && candlesError === null;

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
        liveEnabled={liveEnabled}
        onToggleLive={setLiveEnabled}
        liveState={liveState}
        liveDetail={liveDetail}
        onReconnectLive={() => setLiveReconnectSeq((n) => n + 1)}
        isReplay={isReplay}
        account={account}
        apiHealthy={apiHealthy}
        isMock={mockEnabled}
      />

      <div className="workspace-toolbar" role="toolbar" aria-label="Chart tools">
        <div className="toolbar-group">
          <button
            type="button"
            onClick={() => setIndicatorsDialogOpen(true)}
            aria-haspopup="dialog"
          >
            Indicators ({activeIndicators.length})
          </button>
          <button
            type="button"
            disabled={!canUndoDrawing(currentHistory)}
            onClick={() =>
              setDrawingHistoriesByScope((prev) => ({
                ...prev,
                [drawingScopeKey]: undoDrawingSnapshot(
                  prev[drawingScopeKey] ?? createDrawingHistory(),
                ),
              }))
            }
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!canRedoDrawing(currentHistory)}
            onClick={() =>
              setDrawingHistoriesByScope((prev) => ({
                ...prev,
                [drawingScopeKey]: redoDrawingSnapshot(
                  prev[drawingScopeKey] ?? createDrawingHistory(),
                ),
              }))
            }
          >
            Redo
          </button>
          <button
            type="button"
            onClick={() => setThemeDialogOpen(true)}
            aria-haspopup="dialog"
          >
            Theme: {activeCanvasTheme.name} · {activeCandlePreset.name}
          </button>

          <label className="replay-field">
            <span>Replay (local time &rarr; UTC)</span>
            <input
              type="datetime-local"
              aria-label="Replay local cutoff time"
              value={replayLocalInput}
              onChange={(event) => setReplayLocalInput(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="mini-btn"
            title="Step replay back 24 hours"
            onClick={() => stepReplayByHours(-24)}
          >
            -24h
          </button>
          <button
            type="button"
            className="mini-btn"
            disabled={!isReplay}
            title="Step replay forward 4 hours"
            onClick={() => stepReplayByHours(4)}
          >
            +4h
          </button>
          {isReplay && (
            <button
              type="button"
              className="mini-btn primary-btn"
              onClick={() => setReplayLocalInput("")}
            >
              Return to latest
            </button>
          )}
        </div>
        <span className="toolbar-note">
          {isReplay
            ? `Replay UTC cutoff: ${replayUtc}`
            : "Latest closed backend bars"}
        </span>
      </div>

      {isReplay && (
        <div className="replay-banner" role="status">
          <span>
            <strong>REPLAY MODE ACTIVE</strong> · Historical closed candles at{" "}
            {replayUtc} · Live Binance updates paused
          </span>
          <span>
            Source: {evidence?.source ?? "backend"} · Dataset:{" "}
            {evidence?.dataset_version ?? "—"}
          </span>
        </div>
      )}

      <main id="main-workspace" className="main-content">
        {route === "dashboard" && (
          <div className="dashboard-grid">
            <section className="panel" aria-label="Chart workspace">
              <div className="panel-header">
                <h2>
                  {symbol} · {timeframe} Price Chart
                </h2>
                <span className="panel-meta">
                  Closed As-of (UTC): {candlesAsOfUtc} ·{" "}
                  {candles.length > 0 ? `${candles.length} bars` : "0 bars"}
                </span>
              </div>

              {candlesLoading && (
                <StatePanel
                  variant="loading"
                  title="Loading closed historical candles"
                  message={`Fetching ${symbol} ${timeframe} closed bars from ${mockEnabled ? "development mock fixtures" : "FastAPI backend"}...`}
                />
              )}

              {!candlesLoading && candlesError !== null && (
                <StatePanel
                  variant="error"
                  title={`Unable to load ${symbol} (${timeframe})`}
                  error={candlesError}
                  onRetry={() => setRefreshTick((n) => n + 1)}
                  actionLabel={timeframe === "5m" ? "Switch to 1h" : undefined}
                  onAction={
                    timeframe === "5m" ? () => setTimeframe("1h") : undefined
                  }
                />
              )}

              {!candlesLoading &&
                candlesError === null &&
                candles.length === 0 && (
                  <StatePanel
                    variant="empty"
                    title="No closed candles available"
                    message={`The API returned 0 closed candles for ${symbol} (${timeframe}).`}
                  />
                )}

              {!candlesLoading &&
                candlesError === null &&
                candles.length > 0 && (
                  <>
                    <div
                      className="indicator-strip"
                      aria-label="Active backend indicators"
                    >
                      {activeIndicators.map((ind) => {
                        const adapter = getIndicatorAdapter(ind.id);
                        return (
                          <span
                            key={ind.instance_id}
                            className={`indicator-chip ${ind.visible ? "" : "is-hidden"}`}
                          >
                            {adapter ? adapter.formatSummary(ind) : ind.id} ·{" "}
                            {ind.placement}
                            {!ind.visible ? " (hidden)" : ""}
                          </span>
                        );
                      })}
                      {indicatorLoading && (
                        <span className="panel-meta">
                          Loading backend indicator series...
                        </span>
                      )}
                    </div>

                    {indicatorError !== null && (
                      <StatePanel
                        variant="error"
                        title="Backend indicator series unavailable"
                        error={indicatorError}
                      />
                    )}

                    <KlineChartCanvas
                      symbol={symbol}
                      timeframe={timeframe}
                      candles={candles}
                      liveBar={liveBar}
                      liveActive={liveActive}
                      asOfUtc={candlesAsOfUtc}
                      activeIndicators={activeIndicators}
                      indicatorSeries={indicatorSeries}
                      activeTool={activeDrawingTool}
                      magnet={magnetEnabled}
                      drawings={activeDrawings}
                      onDrawingCreated={(created) => {
                        commitDrawings([...activeDrawings, created]);
                        setSelectedDrawingId(created.id);
                        setActiveDrawingTool("cursor");
                      }}
                      onDrawingMoved={(id, points: DrawingPoint[]) => {
                        commitDrawings(
                          activeDrawings.map((item) =>
                            item.id === id ? { ...item, points } : item,
                          ),
                        );
                      }}
                      onSelectDrawing={setSelectedDrawingId}
                      canvasTheme={activeCanvasTheme}
                      candlePreset={activeCandlePreset}
                      zones={evidence?.zones ?? []}
                      showZones={showZonesOnChart}
                    />

                    <DrawingPanel
                      symbol={symbol}
                      timeframe={timeframe}
                      activeTool={activeDrawingTool}
                      onSelectTool={setActiveDrawingTool}
                      magnet={magnetEnabled}
                      onToggleMagnet={() => setMagnetEnabled((v) => !v)}
                      drawings={activeDrawings}
                      selectedId={selectedDrawingId}
                      onSelectDrawing={setSelectedDrawingId}
                      onUpdateDrawing={(id, patch) => {
                        commitDrawings(
                          activeDrawings.map((item) =>
                            item.id === id ? { ...item, ...patch } : item,
                          ),
                        );
                      }}
                      onDeleteDrawing={(id) => {
                        commitDrawings(
                          activeDrawings.filter((item) => item.id !== id),
                        );
                        if (selectedDrawingId === id) {
                          setSelectedDrawingId(null);
                        }
                      }}
                      onClearUnlocked={() => {
                        commitDrawings(
                          activeDrawings.filter((item) => item.locked),
                        );
                        setSelectedDrawingId(null);
                      }}
                      canUndo={canUndoDrawing(currentHistory)}
                      canRedo={canRedoDrawing(currentHistory)}
                      onUndo={() =>
                        setDrawingHistoriesByScope((prev) => ({
                          ...prev,
                          [drawingScopeKey]: undoDrawingSnapshot(
                            prev[drawingScopeKey] ?? createDrawingHistory(),
                          ),
                        }))
                      }
                      onRedo={() =>
                        setDrawingHistoriesByScope((prev) => ({
                          ...prev,
                          [drawingScopeKey]: redoDrawingSnapshot(
                            prev[drawingScopeKey] ?? createDrawingHistory(),
                          ),
                        }))
                      }
                      signedIn={Boolean(account)}
                      saveStatus={drawingSaveStatus}
                      saveBusy={drawingSaveBusy}
                      onSaveToProfile={() => void handleSaveDrawings()}
                      onImportDrawings={(imported) => {
                        commitDrawings(imported);
                        setSelectedDrawingId(null);
                      }}
                      importError={drawingImportError}
                      onSetImportError={setDrawingImportError}
                    />
                  </>
                )}
            </section>

            <aside className="sidebar-stack" aria-label="Evidence sidebar">
              <section className="panel">
                <div className="panel-header">
                  <h3>Structure &amp; Data Quality</h3>
                  <span className="panel-meta">
                    {evidence?.dataset_version ?? "—"}
                  </span>
                </div>
                {evidenceLoading && (
                  <StatePanel
                    variant="loading"
                    title="Computing historical evidence"
                    message="Loading structure, zones, and historical analogs..."
                  />
                )}
                {!evidenceLoading && evidenceError !== null && (
                  <StatePanel
                    variant="error"
                    title="Evidence unavailable"
                    error={evidenceError}
                  />
                )}
                {!evidenceLoading && evidenceError === null && evidence && (
                  <StructureQualityPanel evidence={evidence} />
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <h3>Support &amp; Resistance Zones</h3>
                  <span className="panel-meta">
                    {evidence ? `${evidence.zones.length} zones` : "—"}
                  </span>
                </div>
                {evidence ? (
                  <ZonesPanel
                    zones={evidence.zones}
                    asOfUtc={evidence.as_of}
                    showOnChart={showZonesOnChart}
                    onToggleOnChart={() => setShowZonesOnChart((v) => !v)}
                  />
                ) : (
                  <p className="panel-meta">
                    Zones load alongside backend evidence.
                  </p>
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <h3>Historical Analogs</h3>
                  <span className="panel-meta">
                    {evidence ? `n = ${evidence.analogs.n}` : "—"}
                  </span>
                </div>
                {evidence ? (
                  <AnalogsPanel
                    summary={evidence.analogs}
                    asOfUtc={evidence.as_of}
                    analogsDetail={analogsDetail}
                    analogsLoading={analogsLoading}
                    analogsError={analogsError}
                    onLoadAnalogs={handleLoadAnalogs}
                  />
                ) : (
                  <p className="panel-meta">
                    Analogs load alongside backend evidence.
                  </p>
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <h3>Backend Explanation</h3>
                  <span className="panel-meta">
                    {explanation?.used_fallback ? "Fallback" : "Template"}
                  </span>
                </div>
                {explanation ? (
                  <ul className="list-plain">
                    {explanation.sections.map((section) => (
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
                    {evidenceLoading
                      ? "Waiting for backend explanation..."
                      : "Explanation unavailable for this market selection."}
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
                <h2>
                  Model Prediction ({symbol} · {timeframe})
                </h2>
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
                    <span>
                      Probability Up ({prediction.label_horizon_candles}h)
                    </span>
                    <strong>
                      {(prediction.probability_up * 100).toFixed(1)}%
                    </strong>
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
          <AccountPanel
            service={service}
            mockEnabled={mockEnabled}
            account={account}
            accountLoading={accountLoading}
            accountError={accountError}
            sessionNotice={sessionNotice}
            onLoginSuccess={(profile, message) => {
              if (!mockEnabled) {
                setTokens(readStoredTokens());
              }
              setAccount(profile);
              setAccountError(null);
              setSessionNotice(message);
            }}
            onSignOut={handleSignOut}
            onAccountDeleted={() => {
              setAccount(null);
              setDrawingHistoriesByScope({});
              setSelectedDrawingId(null);
              if (!mockEnabled) {
                writeStoredTokens(null);
                setTokens(null);
              }
              setSessionNotice("Account deleted.");
            }}
            canvasThemeId={canvasThemeId}
            candlePresetId={candlePresetId}
            defaultSymbol={symbol}
            defaultTimeframe={timeframe}
            savedDrawingsCount={activeDrawings.length}
            onSavePreferences={() => handleSavePreferences()}
            prefSaveStatus={prefSaveStatus}
          />
        )}
      </main>

      <DisclaimerFooter
        disclaimer={evidence?.disclaimer}
        datasetVersion={evidence?.dataset_version}
        asOfUtc={candlesAsOfUtc}
        source={
          mockEnabled
            ? `Mock fixtures (${mockScenario})`
            : evidence?.source
        }
      />

      <IndicatorsDialog
        open={indicatorsDialogOpen}
        onClose={() => setIndicatorsDialogOpen(false)}
        service={service}
        activeIndicators={activeIndicators}
        onApply={(next) => {
          setIndicatorSetsByMarket((prev) => ({
            ...prev,
            [marketKey]: next,
          }));
        }}
      />

      <ThemeDialog
        open={themeDialogOpen}
        canvasThemeId={canvasThemeId}
        candlePresetId={candlePresetId}
        onPreviewChange={(cId, candleId) => {
          setPreviewCanvasThemeId(cId);
          setPreviewCandlePresetId(candleId);
        }}
        onApply={(cId, candleId) => {
          setPreviewCanvasThemeId(null);
          setPreviewCandlePresetId(null);
          setCanvasThemeId(cId);
          setCandlePresetId(candleId);
          if (account) {
            void handleSavePreferences(cId, candleId);
          }
        }}
        onClose={() => {
          setPreviewCanvasThemeId(null);
          setPreviewCandlePresetId(null);
          setThemeDialogOpen(false);
        }}
        signedIn={Boolean(account)}
      />
    </div>
  );
}
