import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toUtcIso } from "./api/client";
import { createDataService } from "./api/service";
import type {
  AnalogsResponse,
  Candle,
  DailyBiasResponse,
  EvidenceResponse,
  ExplanationResponse,
  IndicatorExplanationResponse,
  IndicatorSeriesResponse,
  ModelPrediction,
  ModelValidation,
  SymbolsAvailabilityResponse,
  Timeframe,
  UserResponse,
} from "./api/types";
import { getSupabaseAccessToken } from "./lib/supabase";
import { useAuth } from "./auth/AuthProvider";
import {
  BinanceLiveClient,
  type LiveCandleUpdate,
  type LiveFeedState,
} from "./chart/binanceLive";
import { DisclaimerFooter } from "./components/DisclaimerFooter";
import { MockBanner } from "./components/MockBanner";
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
import { AccountPanel } from "./features/account/AccountPanel";
import { SupabaseAccountPanel } from "./features/account/SupabaseAccountPanel";
import { IndicatorsDialog } from "./features/indicators/IndicatorsDialog";
import { LayoutDialog } from "./features/layout/LayoutDialog";
import { ModelLabPanel } from "./features/model-lab/ModelLabPanel";
import { ThemeDialog } from "./features/themes/ThemeDialog";
import {
  DEFAULT_CANDLE_PRESET_ID,
  DEFAULT_CANVAS_THEME_ID,
  getCandlePreset,
  getCanvasTheme,
} from "./themes/registry";
import { DEFAULT_INDICATOR_SET } from "./indicators/registry";
import {
  type ActiveIndicatorConfig,
  indicatorSetStorageItemId,
  parseSavedIndicatorSet,
} from "./indicators/types";
import { isMockModeEnabled, type MockScenarioId } from "./mocks/config";
import { MockDataService } from "./mocks/mockClient";
import {
  createDefaultLayout,
  normalizeSavedLayout,
  type WidgetLayoutItem,
} from "./widgets/layout";
import { getWidget, listWidgets } from "./widgets/registry";
import type { WidgetRenderContext } from "./widgets/types";

const DEFAULT_SYMBOLS = ["BTC/USDT", "ETH/USDT"];
const DEFAULT_TIMEFRAMES: Timeframe[] = ["5m", "15m", "1h", "4h", "1d"];

export default function App() {
  const auth = useAuth();
  const mockEnabled = isMockModeEnabled();
  const [mockScenario, setMockScenario] =
    useState<MockScenarioId>("success");

  const serviceRef = useRef(
    createDataService({
      initialScenario: mockScenario,
      accessTokenProvider: getSupabaseAccessToken,
    }),
  );
  const service = serviceRef.current;

  const [route, setRoute] = useState<AppRoute>("dashboard");
  const [symbols, setSymbols] = useState<string[]>(DEFAULT_SYMBOLS);
  const [timeframes, setTimeframes] =
    useState<Timeframe[]>(DEFAULT_TIMEFRAMES);
  const [symbolsAvailability, setSymbolsAvailability] =
    useState<SymbolsAvailabilityResponse | null>(null);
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
  const [indicatorRetrySeq, setIndicatorRetrySeq] = useState(0);
  const [indicatorSaveStatus, setIndicatorSaveStatus] = useState("");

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
  const [modelFamily, setModelFamily] = useState("gru_ensemble");
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState<unknown>(null);
  const [prediction, setPrediction] = useState<ModelPrediction | null>(null);
  const [dailyBiasLoading, setDailyBiasLoading] = useState(false);
  const [dailyBiasError, setDailyBiasError] = useState<unknown>(null);
  const [dailyBias, setDailyBias] = useState<DailyBiasResponse | null>(null);

  const [indicatorExplain, setIndicatorExplain] =
    useState<IndicatorExplanationResponse | null>(null);
  const [indicatorExplainLoading, setIndicatorExplainLoading] = useState(false);
  const [indicatorExplainError, setIndicatorExplainError] =
    useState<unknown>(null);

  // One-file discovered widgets & per-user layout
  const widgetDescriptors = useMemo(() => listWidgets(), []);
  const [layoutDialogOpen, setLayoutDialogOpen] = useState(false);
  const [layoutItems, setLayoutItems] = useState<WidgetLayoutItem[]>(
    () => createDefaultLayout(widgetDescriptors).items,
  );
  const [ignoredUnknownWidgets, setIgnoredUnknownWidgets] = useState<string[]>(
    [],
  );
  const [layoutStatusMessage, setLayoutStatusMessage] = useState("");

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
      setIndicatorSetsByMarket({});
      setIndicatorSaveStatus("");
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

    void service
      .getSymbolsAvailability()
      .then((res) => {
        if (active) setSymbolsAvailability(res);
      })
      .catch(() => {
        if (active) setSymbolsAvailability(null);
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
    setIndicatorExplain(null);
    setIndicatorExplainError(null);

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

  const handleExplainIndicators = useCallback(() => {
    setIndicatorExplainLoading(true);
    setIndicatorExplainError(null);
    void service
      .postExplainIndicators({
        symbol,
        timeframe,
        as_of: replayUtc ?? indicatorSeries?.as_of ?? evidence?.as_of,
        indicators: activeIndicators.map((i) => ({
          id: i.id,
          instance_id: i.instance_id,
          params: i.params,
        })),
      })
      .then((res) => {
        setIndicatorExplain(res);
      })
      .catch((err: unknown) => {
        setIndicatorExplain(null);
        setIndicatorExplainError(err);
      })
      .finally(() => {
        setIndicatorExplainLoading(false);
      });
  }, [
    service,
    symbol,
    timeframe,
    replayUtc,
    indicatorSeries?.as_of,
    evidence?.as_of,
    activeIndicators,
  ]);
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
    indicatorRetrySeq,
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
        family: modelFamily,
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

    setDailyBiasLoading(true);
    setDailyBiasError(null);
    void service
      .getDailyBias({
        symbol,
        t: replayUtc,
      })
      .then((res) => {
        if (active) setDailyBias(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setDailyBias(null);
          setDailyBiasError(err);
        }
      })
      .finally(() => {
        if (active) setDailyBiasLoading(false);
      });

    return () => {
      active = false;
    };
  }, [route, service, symbol, timeframe, modelFamily, replayUtc, refreshTick]);

  // Account check
  useEffect(() => {
    if (!mockEnabled && auth.loading) {
      setAccountLoading(true);
      return;
    }
    if (!mockEnabled) {
      setAccount(
        auth.user
          ? {
              id: auth.user.id,
              username: auth.user.email ?? auth.user.id,
              role: "user",
            }
          : null,
      );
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
        setIndicatorSetsByMarket({});
        setIndicatorSaveStatus("");
        setDrawingHistoriesByScope({});
        setSelectedDrawingId(null);
        setSessionNotice("The simulated account is unavailable.");
      })
      .finally(() => {
        if (active) setAccountLoading(false);
      });

    return () => {
      active = false;
    };
  }, [auth.loading, auth.user, mockEnabled, service, refreshTick]);

  // Load saved preferences (themes) & drawings for authenticated user
  useEffect(() => {
    setSelectedDrawingId(null);
    setDrawingSaveStatus("");
    setDrawingImportError("");
    setLayoutStatusMessage("");
    setIgnoredUnknownWidgets([]);
    setIndicatorSaveStatus("");
    if (!account) {
      setCanvasThemeId(DEFAULT_CANVAS_THEME_ID);
      setCandlePresetId(DEFAULT_CANDLE_PRESET_ID);
      setLayoutItems(createDefaultLayout(widgetDescriptors).items);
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

    void service
      .listAccountData<Record<string, unknown>>("layouts")
      .then((res) => {
        if (!active) return;
        const saved = res.items.find((item) => item.item_id === "default");
        if (!saved) {
          setLayoutItems(createDefaultLayout(widgetDescriptors).items);
          return;
        }
        const normalized = normalizeSavedLayout(saved.data, widgetDescriptors);
        setLayoutItems(normalized.items);
        setIgnoredUnknownWidgets(normalized.ignoredUnknownIds);
      })
      .catch(() => {
        // Keep current layout on load error.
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

    const indicatorItemId = indicatorSetStorageItemId(symbol, timeframe);
    const activeMarketKey = `${symbol}:${timeframe}`;
    void service
      .listAccountData<{ indicators?: unknown }>("indicator_sets")
      .then((res) => {
        if (!active) return;
        const found = res.items.find((item) => item.item_id === indicatorItemId);
        if (!found) {
          setIndicatorSaveStatus("");
          return;
        }
        const parsed = parseSavedIndicatorSet(found.data);
        if (parsed.ok) {
          setIndicatorSetsByMarket((prev) => ({
            ...prev,
            [activeMarketKey]: parsed.indicators,
          }));
          setIndicatorSaveStatus(
            `Loaded ${parsed.indicators.length} saved indicators (${indicatorItemId}; generic JSON, not yet registry-validated).`,
          );
        } else {
          setIndicatorSaveStatus(
            `Saved indicator set ignored (${parsed.error}).`,
          );
        }
      })
      .catch(() => {
        // Keep defaults cleanly if indicator_sets list fails.
      });

    return () => {
      active = false;
    };
  }, [account, service, symbol, timeframe, widgetDescriptors]);

  async function handleSaveLayout(
    nextItems: WidgetLayoutItem[],
    persistToAccount: boolean,
  ) {
    setLayoutItems(nextItems);
    setLayoutStatusMessage("");
    if (!persistToAccount || !account) return;
    try {
      await service.saveAccountData("layouts", "default", {
        schema_version: "1",
        items: nextItems,
      });
      setLayoutStatusMessage(`Layout saved to ${account.username}.`);
    } catch (err: unknown) {
      setLayoutStatusMessage(
        err instanceof Error
          ? `Could not save layout: ${err.message}`
          : "Could not save layout.",
      );
    }
  }

  function handleMoveWidget(id: string, delta: -1 | 1) {
    setLayoutItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      if (idx < 0) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  function handleToggleWidgetVisible(id: string) {
    setLayoutItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, visible: !i.visible } : i)),
    );
  }

  function handleStepWidgetHeight(id: string, deltaPx: number) {
    const desc = getWidget(id);
    if (!desc) return;
    const minH = desc.minHeightPx ?? 240;
    const maxH = desc.maxHeightPx ?? 860;
    setLayoutItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const base = item.heightPx ?? desc.defaultHeightPx ?? 460;
        const nextH = Math.max(minH, Math.min(maxH, base + deltaPx));
        return { ...item, heightPx: nextH };
      }),
    );
  }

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
      if (mockEnabled) await service.logout();
      else await auth.signOut();
    } finally {
      setAccount(null);
      setIndicatorSetsByMarket({});
      setIndicatorSaveStatus("");
      setDrawingHistoriesByScope({});
      setSelectedDrawingId(null);
      setCanvasThemeId(DEFAULT_CANVAS_THEME_ID);
      setCandlePresetId(DEFAULT_CANDLE_PRESET_ID);
      setLayoutItems(createDefaultLayout(widgetDescriptors).items);
      setIgnoredUnknownWidgets([]);
      setLayoutStatusMessage("");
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
        symbolsAvailability={symbolsAvailability}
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
          <button
            type="button"
            onClick={() => setLayoutDialogOpen(true)}
            aria-haspopup="dialog"
          >
            Layout ({layoutItems.filter((i) => i.visible).length}/
            {widgetDescriptors.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setRoute("dashboard");
              setLayoutItems((prev) =>
                prev.map((i) =>
                  i.id === "explanation" ? { ...i, visible: true } : i,
                ),
              );
              window.setTimeout(() => {
                document
                  .getElementById("widget-explanation")
                  ?.scrollIntoView({ behavior: "smooth" });
              }, 50);
            }}
          >
            Explain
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
        {route === "dashboard" && (() => {
          const widgetContext: WidgetRenderContext = {
            service,
            replayUtc,
            refreshTick,
            symbol,
            timeframe,
            symbols,
            symbolsAvailability,
            onSelectSymbol: setSymbol,
            onSelectTimeframe: setTimeframe,
            mockEnabled,
            candles,
            candlesLoading,
            candlesError,
            candlesAsOfUtc,
            onRetryMarket: () => setRefreshTick((n) => n + 1),
            liveBar,
            liveActive,
            activeIndicators,
            indicatorSeries,
            indicatorLoading,
            indicatorError,
            onRetryIndicators: () => setIndicatorRetrySeq((n) => n + 1),
            activeDrawingTool,
            onSelectDrawingTool: setActiveDrawingTool,
            magnetEnabled,
            onToggleMagnet: () => setMagnetEnabled((v) => !v),
            activeDrawings,
            selectedDrawingId,
            onSelectDrawing: setSelectedDrawingId,
            onDrawingCreated: (created) => {
              commitDrawings([...activeDrawings, created]);
              setSelectedDrawingId(created.id);
              setActiveDrawingTool("cursor");
            },
            onDrawingMoved: (id, points: DrawingPoint[]) => {
              commitDrawings(
                activeDrawings.map((item) =>
                  item.id === id ? { ...item, points } : item,
                ),
              );
            },
            onUpdateDrawing: (id, patch) => {
              commitDrawings(
                activeDrawings.map((item) =>
                  item.id === id ? { ...item, ...patch } : item,
                ),
              );
            },
            onDeleteDrawing: (id) => {
              commitDrawings(activeDrawings.filter((item) => item.id !== id));
              if (selectedDrawingId === id) {
                setSelectedDrawingId(null);
              }
            },
            onClearUnlockedDrawings: () => {
              commitDrawings(activeDrawings.filter((item) => item.locked));
              setSelectedDrawingId(null);
            },
            canUndoDrawing: canUndoDrawing(currentHistory),
            canRedoDrawing: canRedoDrawing(currentHistory),
            onUndoDrawing: () =>
              setDrawingHistoriesByScope((prev) => ({
                ...prev,
                [drawingScopeKey]: undoDrawingSnapshot(
                  prev[drawingScopeKey] ?? createDrawingHistory(),
                ),
              })),
            onRedoDrawing: () =>
              setDrawingHistoriesByScope((prev) => ({
                ...prev,
                [drawingScopeKey]: redoDrawingSnapshot(
                  prev[drawingScopeKey] ?? createDrawingHistory(),
                ),
              })),
            signedIn: Boolean(account),
            accountUsername: account?.username ?? null,
            drawingSaveStatus,
            drawingSaveBusy,
            onSaveDrawings: () => void handleSaveDrawings(),
            onImportDrawings: (imported) => {
              commitDrawings(imported);
              setSelectedDrawingId(null);
            },
            drawingImportError,
            onSetDrawingImportError: setDrawingImportError,
            canvasTheme: activeCanvasTheme,
            candlePreset: activeCandlePreset,
            evidence,
            evidenceLoading,
            evidenceError,
            showZonesOnChart,
            onToggleZonesOnChart: () => setShowZonesOnChart((v) => !v),
            analogsDetail,
            analogsLoading,
            analogsError,
            onLoadAnalogs: handleLoadAnalogs,
            explanation,
            indicatorExplain,
            indicatorExplainLoading,
            indicatorExplainError,
            onExplainIndicators: handleExplainIndicators,
          };

          const visibleLayoutItems = layoutItems.filter((i) => i.visible);
          const hiddenLayoutItems = layoutItems.filter((i) => !i.visible);
          const mainWidgets = visibleLayoutItems.filter(
            (i) => getWidget(i.id)?.defaultSlot === "main",
          );
          const sidebarWidgets = visibleLayoutItems.filter(
            (i) => getWidget(i.id)?.defaultSlot !== "main",
          );

          const renderWidgetCard = (item: WidgetLayoutItem) => {
            const desc = getWidget(item.id);
            if (!desc) return null;
            const WidgetComponent = desc.Component;
            return (
              <section
                key={desc.id}
                id={`widget-${desc.id}`}
                className="panel"
                aria-label={desc.title}
              >
                <div className="panel-header">
                  <h2>{desc.title}</h2>
                  <div className="widget-header-actions">
                    {desc.defaultHeightPx !== undefined && (
                      <>
                        <button
                          type="button"
                          className="mini-btn"
                          title="Decrease widget height"
                          onClick={() => handleStepWidgetHeight(desc.id, -60)}
                        >
                          −H
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          title="Increase widget height"
                          onClick={() => handleStepWidgetHeight(desc.id, 60)}
                        >
                          +H
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="mini-btn"
                      title="Move widget up"
                      onClick={() => handleMoveWidget(desc.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      title="Move widget down"
                      onClick={() => handleMoveWidget(desc.id, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      title={`Hide ${desc.title}`}
                      onClick={() => handleToggleWidgetVisible(desc.id)}
                    >
                      Hide
                    </button>
                  </div>
                </div>
                <WidgetComponent {...widgetContext} heightPx={item.heightPx} />
              </section>
            );
          };

          return (
            <>
              {(layoutStatusMessage || ignoredUnknownWidgets.length > 0) && (
                <div className="notice-banner" role="status">
                  {layoutStatusMessage}
                  {ignoredUnknownWidgets.length > 0 &&
                    ` Ignored unknown widget IDs: ${ignoredUnknownWidgets.join(", ")}`}
                </div>
              )}

              {hiddenLayoutItems.length > 0 && (
                <div className="hidden-widgets-bar">
                  <span>Hidden widgets:</span>
                  {hiddenLayoutItems.map((item) => {
                    const desc = getWidget(item.id);
                    if (!desc) return null;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="mini-btn"
                        onClick={() => handleToggleWidgetVisible(item.id)}
                      >
                        + Restore {desc.title}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="dashboard-grid">
                <div className="sidebar-stack">
                  {mainWidgets.length === 0 ? (
                    <section className="panel">
                      <p className="panel-meta">
                        All main widgets are hidden. Restore one above or open
                        Layout to reset to default.
                      </p>
                    </section>
                  ) : (
                    mainWidgets.map(renderWidgetCard)
                  )}
                </div>

                <aside className="sidebar-stack" aria-label="Evidence sidebar">
                  {sidebarWidgets.map(renderWidgetCard)}
                </aside>
              </div>
            </>
          );
        })()}

        {route === "model-lab" && (
          <ModelLabPanel
            symbol={symbol}
            timeframe={timeframe}
            modelFamily={modelFamily}
            onChangeModelFamily={setModelFamily}
            onSwitchTo1h={() => setTimeframe("1h")}
            validation={validation}
            validationLoading={validationLoading}
            validationError={validationError}
            prediction={prediction}
            predictionLoading={predictionLoading}
            predictionError={predictionError}
            dailyBias={dailyBias}
            dailyBiasLoading={dailyBiasLoading}
            dailyBiasError={dailyBiasError}
            onRetry={() => setRefreshTick((n) => n + 1)}
          />
        )}

        {route === "account" && (
          mockEnabled ? <AccountPanel
            service={service}
            mockEnabled={mockEnabled}
            account={account}
            accountLoading={accountLoading}
            accountError={accountError}
            sessionNotice={sessionNotice}
            onLoginSuccess={(profile, message) => {
              setAccount(profile);
              setAccountError(null);
              setSessionNotice(message);
            }}
            onSignOut={handleSignOut}
            onAccountDeleted={() => {
              setAccount(null);
              setIndicatorSetsByMarket({});
              setIndicatorSaveStatus("");
              setDrawingHistoriesByScope({});
              setSelectedDrawingId(null);
              setSessionNotice("Account deleted.");
            }}
            canvasThemeId={canvasThemeId}
            candlePresetId={candlePresetId}
            defaultSymbol={symbol}
            defaultTimeframe={timeframe}
            savedDrawingsCount={activeDrawings.length}
            indicatorSaveStatus={indicatorSaveStatus}
            onSavePreferences={() => handleSavePreferences()}
            prefSaveStatus={prefSaveStatus}
          />
          : <SupabaseAccountPanel
            email={auth.user?.email ?? auth.user?.id ?? ""}
            onSignOut={handleSignOut}
            canvasThemeId={canvasThemeId}
            candlePresetId={candlePresetId}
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
        signedIn={Boolean(account)}
        saveStatus={indicatorSaveStatus}
        onApply={(next) => {
          setIndicatorSetsByMarket((prev) => ({
            ...prev,
            [marketKey]: next,
          }));
          if (!account) {
            setIndicatorSaveStatus(
              "Applied locally for this session only (sign in to save).",
            );
            return;
          }
          const itemId = indicatorSetStorageItemId(symbol, timeframe);
          setIndicatorSaveStatus("Saving indicator set...");
          void service
            .saveAccountData("indicator_sets", itemId, {
              schema_version: "1",
              symbol,
              timeframe,
              indicators: next,
            })
            .then(() => {
              setIndicatorSaveStatus(
                `Saved ${next.length} indicators to ${account.username} (${itemId}; owner-scoped JSON).`,
              );
            })
            .catch((err: unknown) => {
              setIndicatorSaveStatus(
                err instanceof Error
                  ? `Applied locally; save failed: ${err.message}`
                  : "Applied locally; save failed.",
              );
            });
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

      <LayoutDialog
        open={layoutDialogOpen}
        onClose={() => setLayoutDialogOpen(false)}
        descriptors={widgetDescriptors}
        layoutItems={layoutItems}
        ignoredUnknownIds={ignoredUnknownWidgets}
        signedIn={Boolean(account)}
        onApply={(nextItems, persist) =>
          void handleSaveLayout(nextItems, persist)
        }
      />
    </div>
  );
}
