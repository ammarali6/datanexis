import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  apiRequest,
  type AccountDataItem,
  type AuthTokens,
  type Candle,
  type Drawing,
  type Evidence,
  type Explanation,
  type FeatureRow,
  type ModelPrediction,
  type ModelValidation,
  queryString,
} from "./api";

type ThemeName = "classic" | "colorblind" | "dark" | "monochrome";
type FeedState = "off" | "connecting" | "live" | "reconnecting" | "offline";
type DrawingTool = "none" | "horizontal" | "vertical";
type TabName = "dashboard" | "model-lab";
type WidgetId = "chart" | "structure" | "models" | "analogs" | "explanation";

type DrawingState = {
  past: Drawing[][];
  index: number;
};

const TOKEN_STORAGE_KEY = "datanexis-session";
const SYMBOLS = ["BTC/USDT", "ETH/USDT"];
const TIMEFRAMES = ["5m", "15m", "1h", "4h", "1d"];
const MODEL_FAMILIES = ["logistic_regression", "lightgbm", "gru_ensemble"];
const WIDGETS: Array<{ id: WidgetId; title: string }> = [
  { id: "chart", title: "Price chart" },
  { id: "structure", title: "Market structure" },
  { id: "models", title: "Model evidence" },
  { id: "analogs", title: "Historical analogues" },
  { id: "explanation", title: "Evidence explanation" },
];
const THEMES: Array<{ id: ThemeName; label: string }> = [
  { id: "classic", label: "Classic" },
  { id: "colorblind", label: "Blue / orange" },
  { id: "dark", label: "Dark" },
  { id: "monochrome", label: "Monochrome" },
];
const DRAWING_COLORS = ["#2563eb", "#b45309", "#7c3aed", "#111827"];

function readStoredTokens(): AuthTokens | null {
  try {
    const stored = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!stored) return null;
    const tokens = JSON.parse(stored) as AuthTokens;
    return tokens.access_token && tokens.refresh_token ? tokens : null;
  } catch {
    return null;
  }
}

function toApiCutoff(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? undefined : date.toISOString();
}

function formatNumber(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function drawingKey(symbol: string, timeframe: string): string {
  return `${symbol.replace("/", "")}-${timeframe}`;
}

function validDrawings(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Drawing => {
    if (typeof item !== "object" || item === null) return false;
    const drawing = item as Partial<Drawing>;
    return (
      typeof drawing.id === "string" &&
      (drawing.type === "horizontal" || drawing.type === "vertical") &&
      typeof drawing.value === "number" &&
      Number.isFinite(drawing.value) &&
      typeof drawing.color === "string" &&
      DRAWING_COLORS.includes(drawing.color) &&
      typeof drawing.visible === "boolean" &&
      typeof drawing.locked === "boolean"
    );
  });
}

function App() {
  const [tokens, setTokens] = useState<AuthTokens | null>(readStoredTokens);
  const tokenRef = useRef<AuthTokens | null>(tokens);
  const [account, setAccount] = useState<{ username: string; role: string } | null>(
    null,
  );
  const [accountLoading, setAccountLoading] = useState(Boolean(tokens));
  const [authMessage, setAuthMessage] = useState("");
  const [usernameInput, setUsernameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [bootstrapInput, setBootstrapInput] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "bootstrap">("login");
  const [newUsername, setNewUsername] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [adminMessage, setAdminMessage] = useState("");

  const [tab, setTab] = useState<TabName>("dashboard");
  const [symbol, setSymbol] = useState("BTC/USDT");
  const [timeframe, setTimeframe] = useState("1h");
  const [replayInput, setReplayInput] = useState("");
  const cutoff = toApiCutoff(replayInput);
  const [theme, setTheme] = useState<ThemeName>("classic");
  const [market, setMarket] = useState<{
    candles: Candle[];
    features: FeatureRow[];
    evidence: Evidence;
    explanation: Explanation;
  } | null>(null);
  const [marketBusy, setMarketBusy] = useState(true);
  const [marketError, setMarketError] = useState("");
  const [feedState, setFeedState] = useState<FeedState>("off");
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [liveCandle, setLiveCandle] = useState<Candle | null>(null);
  const [feedNotice, setFeedNotice] = useState("");
  const [widgetOrder, setWidgetOrder] = useState<WidgetId[]>(
    WIDGETS.map((widget) => widget.id),
  );
  const [hiddenWidgets, setHiddenWidgets] = useState<WidgetId[]>([]);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>("none");
  const [drawingHistory, setDrawingHistory] = useState<DrawingState>({
    past: [[]],
    index: 0,
  });
  const drawings = drawingHistory.past[drawingHistory.index] ?? [];
  const [drawingMessage, setDrawingMessage] = useState("");
  const [selectedModel, setSelectedModel] = useState("gru_ensemble");
  const [prediction, setPrediction] = useState<ModelPrediction | null>(null);
  const [modelValidation, setModelValidation] = useState<ModelValidation | null>(
    null,
  );
  const [modelBusy, setModelBusy] = useState(false);
  const [modelError, setModelError] = useState("");
  const [layoutMessage, setLayoutMessage] = useState("");

  const setAuth = useCallback((next: AuthTokens | null) => {
    tokenRef.current = next;
    setTokens(next);
    if (next) sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }, []);

  const request = useCallback(
    async <T,>(
      path: string,
      options: RequestInit = {},
      authenticated = false,
    ): Promise<T> => {
      const currentTokens = authenticated ? tokenRef.current : null;
      try {
        return await apiRequest<T>(path, options, currentTokens?.access_token);
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !authenticated ||
          !error.message.includes("(401)") ||
          !currentTokens?.refresh_token ||
          path === "/auth/refresh"
        ) {
          throw error;
        }
        try {
          const renewed = await apiRequest<AuthTokens>("/auth/refresh", {
            method: "POST",
            body: JSON.stringify({ refresh_token: currentTokens.refresh_token }),
          });
          setAuth(renewed);
          return await apiRequest<T>(path, options, renewed.access_token);
        } catch (refreshError) {
          setAuth(null);
          setAccount(null);
          throw refreshError;
        }
      }
    },
    [setAuth],
  );

  useEffect(() => {
    if (!tokens) {
      setAccountLoading(false);
      return;
    }
    let active = true;
    setAccountLoading(true);
    void request<{ username: string; role: string }>(
      "/auth/me",
      {},
      true,
    )
      .then((profile) => {
        if (active) setAccount(profile);
      })
      .catch(() => {
        if (active) {
          setAccount(null);
          setAuth(null);
        }
      })
      .finally(() => {
        if (active) setAccountLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request, setAuth, tokens]);

  useEffect(() => {
    let active = true;
    const params = queryString({
      symbol,
      timeframe,
      limit: "120",
      end: cutoff,
    });
    const evidenceParams = queryString({ symbol, timeframe, t: cutoff });
    setMarketBusy(true);
    setMarketError("");
    setPrediction(null);
    setLiveCandle(null);
    void Promise.all([
      request<{ rows: Candle[] }>(`/candles${params}`),
      request<{ rows: FeatureRow[] }>(`/features${params}`),
      request<Evidence>(`/evidence${evidenceParams}`),
      request<Explanation>(`/explain${evidenceParams}`),
    ])
      .then(([candles, features, evidence, explanation]) => {
        if (active) {
          setMarket({
            candles: candles.rows,
            features: features.rows,
            evidence,
            explanation,
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setMarket(null);
          setMarketError(
            error instanceof Error ? error.message : "Unable to load market data.",
          );
        }
      })
      .finally(() => {
        if (active) setMarketBusy(false);
      });
    return () => {
      active = false;
    };
  }, [cutoff, request, symbol, timeframe]);

  useEffect(() => {
    if (!account || !tokens) {
      setTheme("classic");
      setWidgetOrder(WIDGETS.map((widget) => widget.id));
      setHiddenWidgets([]);
      setDrawingHistory({ past: [[]], index: 0 });
      return;
    }
    let active = true;
    void Promise.all([
      request<{ items: AccountDataItem<{ theme?: ThemeName }>[] }>(
        "/account/data/preferences",
        {},
        true,
      ),
      request<{ items: AccountDataItem<{ order?: WidgetId[]; hidden?: WidgetId[] }>[] }>(
        "/account/data/layouts",
        {},
        true,
      ),
    ])
      .then(([preferences, layouts]) => {
        if (!active) return;
        const savedTheme = preferences.items.find((item) => item.item_id === "default");
        if (savedTheme?.data.theme && THEMES.some((item) => item.id === savedTheme.data.theme)) {
          setTheme(savedTheme.data.theme);
        }
        const savedLayout = layouts.items.find((item) => item.item_id === "default");
        if (savedLayout?.data.order) {
          const valid = savedLayout.data.order.filter((id) =>
            WIDGETS.some((widget) => widget.id === id),
          );
          if (valid.length === WIDGETS.length) setWidgetOrder(valid);
        }
        if (savedLayout?.data.hidden) {
          setHiddenWidgets(
            savedLayout.data.hidden.filter((id) =>
              WIDGETS.some((widget) => widget.id === id),
            ),
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLayoutMessage(
            error instanceof Error
              ? `Could not load saved layout: ${error.message}`
              : "Could not load saved account settings.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [account, request, tokens]);

  useEffect(() => {
    if (!account || !tokens || tab !== "dashboard") {
      setDrawingHistory({ past: [[]], index: 0 });
      return;
    }
    let active = true;
    const key = drawingKey(symbol, timeframe);
    void request<{ items: AccountDataItem<{ drawings?: unknown }>[] }>(
      `/account/data/drawings`,
      {},
      true,
    )
      .then((result) => {
        if (!active) return;
        const saved = result.items.find((item) => item.item_id === key);
        const parsed = validDrawings(saved?.data.drawings);
        setDrawingHistory({ past: [parsed], index: 0 });
      })
      .catch((error: unknown) => {
        if (active) {
          setDrawingMessage(
            error instanceof Error ? error.message : "Could not load saved drawings.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [account, request, symbol, tab, timeframe, tokens]);

  useEffect(() => {
    if (!liveEnabled || replayInput || !market) {
      setFeedState("off");
      setLiveCandle(null);
      return;
    }
    let cancelled = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let retryCount = 0;
    const streamSymbol = symbol.replace("/", "").toLowerCase();
    const stream = `${streamSymbol}@kline_${timeframe}`;
    const connect = () => {
      if (cancelled) return;
      setFeedState(retryCount ? "reconnecting" : "connecting");
      socket = new WebSocket(`wss://stream.binance.com:9443/ws/${stream}`);
      socket.onopen = () => {
        retryCount = 0;
        setFeedState("live");
        setFeedNotice("");
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as {
            k?: {
              t: number;
              o: string;
              h: string;
              l: string;
              c: string;
              v: string;
            };
          };
          if (!message.k) return;
          const candle: Candle = {
            timestamp: new Date(message.k.t).toISOString(),
            open: Number(message.k.o),
            high: Number(message.k.h),
            low: Number(message.k.l),
            close: Number(message.k.c),
            volume: Number(message.k.v),
          };
          if (
            Object.values(candle)
              .filter((value) => typeof value === "number")
              .every(Number.isFinite)
          ) {
            setLiveCandle(candle);
          }
        } catch {
          setFeedNotice("Received an unreadable live update; stored evidence is unchanged.");
        }
      };
      socket.onerror = () => {
        setFeedNotice("Live feed connection failed. Historical evidence remains available.");
        socket?.close();
      };
      socket.onclose = () => {
        if (cancelled) return;
        retryCount += 1;
        if (retryCount > 6) {
          setFeedState("offline");
          setFeedNotice("Live feed is offline. Retry by toggling live mode.");
          return;
        }
        setFeedState("reconnecting");
        reconnectTimer = window.setTimeout(
          connect,
          Math.min(1_000 * 2 ** (retryCount - 1), 30_000),
        );
      };
    };
    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [liveEnabled, market, replayInput, symbol, timeframe]);

  const setDrawings = useCallback(
    (next: Drawing[]) => {
      setDrawingHistory((current) => {
        const past = current.past.slice(0, current.index + 1);
        past.push(next);
        return { past, index: past.length - 1 };
      });
      setDrawingMessage("");
    },
    [],
  );

  const persistDrawings = useCallback(
    async (next: Drawing[]) => {
      if (!account) {
        setDrawingMessage("Sign in to save drawings to your account.");
        return;
      }
      try {
        await request(`/account/data/drawings/${drawingKey(symbol, timeframe)}`, {
          method: "PUT",
          body: JSON.stringify({ data: { drawings: next } }),
        }, true);
        setDrawingMessage("Drawings saved to your account.");
      } catch (error) {
        setDrawingMessage(
          error instanceof Error ? error.message : "Could not save drawings.",
        );
      }
    },
    [account, request, symbol, timeframe],
  );

  const saveLayout = useCallback(
    async (order: WidgetId[], hidden: WidgetId[]) => {
      setWidgetOrder(order);
      setHiddenWidgets(hidden);
      if (!account) {
        setLayoutMessage("Sign in to save your dashboard layout.");
        return;
      }
      try {
        await request("/account/data/layouts/default", {
          method: "PUT",
          body: JSON.stringify({ data: { order, hidden } }),
        }, true);
        setLayoutMessage("Dashboard layout saved.");
      } catch (error) {
        setLayoutMessage(
          error instanceof Error ? error.message : "Could not save dashboard layout.",
        );
      }
    },
    [account, request],
  );

  const saveTheme = useCallback(
    async (nextTheme: ThemeName) => {
      setTheme(nextTheme);
      if (!account) return;
      try {
        await request("/account/data/preferences/default", {
          method: "PUT",
          body: JSON.stringify({ data: { theme: nextTheme } }),
        }, true);
      } catch (error) {
        setLayoutMessage(
          error instanceof Error ? error.message : "Could not save theme.",
        );
      }
    },
    [account, request],
  );

  const authenticate = async () => {
    setAuthMessage("");
    try {
      const path = authMode === "login" ? "/auth/login" : "/auth/bootstrap";
      const body =
        authMode === "login"
          ? { username: usernameInput, password: passwordInput }
          : {
              username: usernameInput,
              password: passwordInput,
              bootstrap_token: bootstrapInput,
            };
      const next = await request<AuthTokens>(path, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setAuth(next);
      const profile = await request<{ username: string; role: string }>(
        "/auth/me",
        {},
        true,
      );
      setAccount(profile);
      setPasswordInput("");
      setBootstrapInput("");
      setAuthMessage(`Signed in as ${profile.username}.`);
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "Authentication failed.");
    }
  };

  const logout = async () => {
    try {
      await request("/auth/logout", { method: "POST" }, true);
    } catch {
      setAuthMessage("Your local session was cleared; the server may already have expired it.");
    } finally {
      setAuth(null);
      setAccount(null);
      setAuthMessage("Signed out.");
    }
  };

  const loadModelLab = async () => {
    if (timeframe !== "1h") {
      setModelError("Model outputs use the primary 1h timeframe. Change timeframe to 1h.");
      return;
    }
    setModelBusy(true);
    setModelError("");
    try {
      const params = queryString({ symbol });
      const validation = await request<ModelValidation>(`/model/validation${params}`);
      const results = await Promise.all(
        MODEL_FAMILIES.map((family) =>
          request<ModelPrediction>(
            `/model/predict${queryString({ symbol, timeframe, family, t: cutoff })}`,
          ),
        ),
      );
      setModelValidation(validation);
      const chosen =
        results.find((result) => result.model_family === selectedModel) ?? results[0];
      setPrediction(chosen);
    } catch (error) {
      setModelError(error instanceof Error ? error.message : "Unable to load model results.");
      setPrediction(null);
    } finally {
      setModelBusy(false);
    }
  };

  useEffect(() => {
    if (tab === "model-lab") void loadModelLab();
    // Load only when the user enters the Model Lab or changes its data selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, symbol, timeframe, cutoff, selectedModel]);

  const selectedPrediction = useMemo(
    () => prediction?.model_family === selectedModel ? prediction : null,
    [prediction, selectedModel],
  );

  const moveWidget = (id: WidgetId, direction: -1 | 1) => {
    const current = widgetOrder.indexOf(id);
    const destination = current + direction;
    if (current < 0 || destination < 0 || destination >= widgetOrder.length) return;
    const next = [...widgetOrder];
    [next[current], next[destination]] = [next[destination], next[current]];
    void saveLayout(next, hiddenWidgets);
  };

  const toggleWidget = (id: WidgetId) => {
    const next = hiddenWidgets.includes(id)
      ? hiddenWidgets.filter((item) => item !== id)
      : [...hiddenWidgets, id];
    void saveLayout(widgetOrder, next);
  };

  const saveDrawingsNow = () => void persistDrawings(drawings);

  const addLatestBarTemplate = () => {
    if (!market) return;
    const candle = market.candles.at(-1);
    if (!candle) return;
    const next = [
      ...drawings,
      {
        id: crypto.randomUUID(),
        type: "horizontal" as const,
        value: candle.close,
        color: DRAWING_COLORS[drawings.length % DRAWING_COLORS.length],
        visible: true,
        locked: false,
      },
      {
        id: crypto.randomUUID(),
        type: "vertical" as const,
        value: new Date(candle.timestamp).valueOf(),
        color: DRAWING_COLORS[(drawings.length + 1) % DRAWING_COLORS.length],
        visible: true,
        locked: false,
      },
    ];
    setDrawings(next);
  };

  const createUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAdminMessage("");
    try {
      const user = await request<{ username: string; role: string }>(
        "/auth/admin/users",
        {
          method: "POST",
          body: JSON.stringify({
            username: newUsername,
            password: newUserPassword,
          }),
        },
        true,
      );
      setAdminMessage(`Created ${user.role} account ${user.username}.`);
      setNewUsername("");
      setNewUserPassword("");
    } catch (error) {
      setAdminMessage(
        error instanceof Error ? error.message : "Could not create account.",
      );
    }
  };

  const undoDrawing = () => {
    setDrawingHistory((current) => ({
      ...current,
      index: Math.max(0, current.index - 1),
    }));
  };

  const redoDrawing = () => {
    setDrawingHistory((current) => ({
      ...current,
      index: Math.min(current.past.length - 1, current.index + 1),
    }));
  };

  const importDrawings = async (file: File | undefined) => {
    if (!file) return;
    try {
      const decoded: unknown = JSON.parse(await file.text());
      const imported = validDrawings(decoded);
      if (!Array.isArray(decoded) || imported.length !== decoded.length) {
        throw new Error("The selected file contains invalid drawing data.");
      }
      setDrawings(imported);
      await persistDrawings(imported);
    } catch (error) {
      setDrawingMessage(error instanceof Error ? error.message : "Import failed.");
    }
  };

  const exportDrawings = () => {
    const blob = new Blob([JSON.stringify(drawings, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${drawingKey(symbol, timeframe)}-drawings.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const drawAtChartPoint = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!market || drawingTool === "none") return;
    const svg = event.currentTarget;
    const screenPoint = svg.createSVGPoint();
    screenPoint.x = event.clientX;
    screenPoint.y = event.clientY;
    const screenMatrix = svg.getScreenCTM();
    if (!screenMatrix) return;
    const point = screenPoint.matrixTransform(screenMatrix.inverse());
    const visibleCandles = market.candles.slice(-100);
    const chart = marketChartValues(visibleCandles, liveCandle);
    const plot = chartPlot(chart);
    const plotLeft = 34;
    const plotRight = 988;
    const plotTop = 18;
    const plotBottom = 382;
    let value: number;
    if (drawingTool === "horizontal") {
      const fraction = Math.max(
        0,
        Math.min(1, (point.y - plotTop) / (plotBottom - plotTop)),
      );
      value = plot.maxPrice - fraction * (plot.maxPrice - plot.minPrice);
    } else {
      const fraction = Math.max(
        0,
        Math.min(1, (point.x - plotLeft) / (plotRight - plotLeft)),
      );
      const index = Math.round(fraction * Math.max(visibleCandles.length - 1, 0));
      value = new Date(visibleCandles[index]?.timestamp ?? Date.now()).valueOf();
    }
    const newDrawing: Drawing = {
      id: crypto.randomUUID(),
      type: drawingTool,
      value,
      color: DRAWING_COLORS[drawings.length % DRAWING_COLORS.length],
      visible: true,
      locked: false,
    };
    setDrawings([...drawings, newDrawing]);
    setDrawingTool("none");
  };

  const renderWidget = (id: WidgetId) => {
    if (!market) return null;
    const { evidence, explanation } = market;
    switch (id) {
      case "chart":
        return (
          <section className="panel chart-panel" key={id}>
            <PanelHeading title="Price chart" />
            <div className="chart-toolbar">
              <label>
                Drawing tool
                <select
                  value={drawingTool}
                  onChange={(event) => setDrawingTool(event.target.value as DrawingTool)}
                >
                  <option value="none">Off</option>
                  <option value="horizontal">Horizontal line</option>
                  <option value="vertical">Vertical marker</option>
                </select>
              </label>
              <button onClick={undoDrawing} disabled={drawingHistory.index === 0}>
                Undo
              </button>
              <button
                onClick={redoDrawing}
                disabled={drawingHistory.index >= drawingHistory.past.length - 1}
              >
                Redo
              </button>
              <button onClick={saveDrawingsNow} disabled={!account}>
                Save drawings
              </button>
              <button onClick={addLatestBarTemplate} disabled={!market?.candles.length}>
                Add latest-bar template
              </button>
              <button onClick={exportDrawings}>Export JSON</button>
              <label className="file-button">
                Import JSON
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(event) => {
                    void importDrawings(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </label>
            </div>
            <div className="chart-wrap">
              <CandleChart
                candles={market.candles}
                features={market.features}
                drawings={drawings}
                liveCandle={liveCandle}
                onChartClick={drawAtChartPoint}
              />
            </div>
            <div className="drawing-list">
              <strong>Drawings for {symbol} · {timeframe}</strong>
              {drawings.length === 0 && <span className="muted">No drawings yet.</span>}
              {drawings.map((drawing) => (
                <div className="drawing-row" key={drawing.id}>
                  <span>
                    <i className="color-dot" style={{ backgroundColor: drawing.color }} />
                    {drawing.type === "horizontal" ? "Horizontal" : "Vertical"} ·{" "}
                    {formatNumber(drawing.value, 5)}
                  </span>
                  <button
                    onClick={() =>
                      setDrawings(
                        drawings.map((item) =>
                          item.id === drawing.id
                            ? { ...item, visible: !item.visible }
                            : item,
                        ),
                      )
                    }
                  >
                    {drawing.visible ? "Hide" : "Show"}
                  </button>
                  <button
                    onClick={() =>
                      setDrawings(
                        drawings.map((item) =>
                          item.id === drawing.id
                            ? { ...item, locked: !item.locked }
                            : item,
                        ),
                      )
                    }
                  >
                    {drawing.locked ? "Unlock" : "Lock"}
                  </button>
                  <button
                    disabled={drawing.locked}
                    onClick={() =>
                      setDrawings(drawings.filter((item) => item.id !== drawing.id))
                    }
                  >
                    Delete
                  </button>
                </div>
              ))}
              {drawingMessage && <p className="inline-message">{drawingMessage}</p>}
            </div>
            <p className="muted chart-note">
              Stored candles and evidence use closed bars only. Live candles are display-only.
            </p>
          </section>
        );
      case "structure":
        return (
          <section className="panel" key={id}>
            <PanelHeading title="Market structure" />
            <div className="metric-grid">
              <Metric label="Trend state" value={evidence.structure.trend_state} />
              <Metric label="Latest high" value={evidence.structure.last_high_structure ?? "—"} />
              <Metric label="Latest low" value={evidence.structure.last_low_structure ?? "—"} />
              <Metric
                label="Break of structure"
                value={
                  evidence.structure.bullish_bos
                    ? "Bullish"
                    : evidence.structure.bearish_bos
                      ? "Bearish"
                      : "None marked"
                }
              />
            </div>
            {evidence.data_quality.is_warmup && (
              <p className="warning">Selected row is inside the indicator warm-up period.</p>
            )}
            {evidence.data_quality.gap_in_lookback && (
              <p className="warning">A data gap exists inside the configured lookback.</p>
            )}
          </section>
        );
      case "models":
        return (
          <section className="panel" key={id}>
            <PanelHeading title="Model evidence" />
            {timeframe !== "1h" ? (
              <p className="muted">Model predictions are available on the primary 1h timeframe.</p>
            ) : (
              <>
                <div className="inline-controls">
                  <label>
                    Model family
                    <select
                      value={selectedModel}
                      onChange={(event) => setSelectedModel(event.target.value)}
                    >
                      {MODEL_FAMILIES.map((family) => (
                        <option key={family} value={family}>{family.replaceAll("_", " ")}</option>
                      ))}
                    </select>
                  </label>
                  <button onClick={() => void loadModelLab()}>Get model evidence</button>
                </div>
                {selectedPrediction && (
                  <div className="prediction-summary">
                    <Metric
                      label="Probability of higher close"
                      value={formatNumber(selectedPrediction.probability_up, 4)}
                    />
                    <p>{selectedPrediction.calibration_note}</p>
                    <p className="muted">
                      Model version {selectedPrediction.model_version} · Dataset{" "}
                      {selectedPrediction.dataset_version}
                    </p>
                    <DriverList prediction={selectedPrediction} />
                  </div>
                )}
                {modelBusy && <p role="status">Loading model evidence…</p>}
                {modelError && <p className="error">{modelError}</p>}
              </>
            )}
          </section>
        );
      case "analogs":
        return (
          <section className="panel" key={id}>
            <PanelHeading title="Historical analogues" />
            {evidence.analogs.status === "ok" ? (
              <div className="metric-grid">
                <Metric label="Independent analogues" value={String(evidence.analogs.n)} />
                <Metric
                  label="Up-outcome share"
                  value={formatNumber(evidence.analogs.up_share, 4)}
                />
                <Metric label="Dataset version" value={evidence.dataset_version} />
              </div>
            ) : (
              <p className="muted">
                {evidence.analogs.status === "not_available"
                  ? "Historical analogues are available on the primary timeframe only."
                  : "There is not enough historical analogue evidence for this selection."}
              </p>
            )}
            {evidence.analogs.ci_low !== null && evidence.analogs.ci_high !== null && (
              <p className="muted">
                Interval: {formatNumber(evidence.analogs.ci_low, 4)} to{" "}
                {formatNumber(evidence.analogs.ci_high, 4)}.
              </p>
            )}
          </section>
        );
      case "explanation":
        return (
          <section className="panel" key={id}>
            <PanelHeading title="Evidence explanation" />
            {explanation.sections.map((section) => (
              <p key={section.title}><strong>{section.title}.</strong> {section.text}</p>
            ))}
            <details>
              <summary>Indicator and evidence glossary</summary>
              <dl className="glossary-list">
                {Object.entries(explanation.glossary).map(([term, definition]) => (
                  <div key={term}><dt>{term}</dt><dd>{definition}</dd></div>
                ))}
              </dl>
            </details>
          </section>
        );
    }
  };

  const visibleWidgets = widgetOrder.filter((id) => !hiddenWidgets.includes(id));

  return (
    <main className={`app-shell theme-${theme}`}>
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">D</div>
          <div><h1>DATANEXIS</h1><p>Market evidence dashboard</p></div>
        </div>
        <nav className="tab-nav" aria-label="Main navigation">
          <button
            className={tab === "dashboard" ? "active" : ""}
            onClick={() => setTab("dashboard")}
          >
            Dashboard
          </button>
          <button
            className={tab === "model-lab" ? "active" : ""}
            onClick={() => setTab("model-lab")}
          >
            Model Lab
          </button>
        </nav>
        <div className="account-block">
          <label>
            Theme
            <select value={theme} onChange={(event) => void saveTheme(event.target.value as ThemeName)}>
              {THEMES.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          {accountLoading ? (
            <span className="muted">Checking session…</span>
          ) : account ? (
            <>
              <span className="account-name">{account.username} · {account.role}</span>
              <button className="quiet-button" onClick={() => void logout()}>Sign out</button>
            </>
          ) : (
            <button className="quiet-button" onClick={() => document.getElementById("auth-panel")?.scrollIntoView({ behavior: "smooth" })}>
              Sign in
            </button>
          )}
        </div>
      </header>

      <section className="control-panel" aria-label="Market controls">
        <label>
          Market
          <select value={symbol} onChange={(event) => setSymbol(event.target.value)}>
            {SYMBOLS.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>
          Timeframe
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)}>
            {TIMEFRAMES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>
          Replay as of (local time)
          <input
            type="datetime-local"
            value={replayInput}
            onChange={(event) => {
              setReplayInput(event.target.value);
              if (event.target.value) setLiveEnabled(false);
            }}
          />
        </label>
        <button
          className="quiet-button"
          onClick={() => setReplayInput("")}
          disabled={!replayInput}
        >
          Return to latest
        </button>
        <label className="check-label">
          <input
            type="checkbox"
            checked={liveEnabled && !replayInput}
            disabled={Boolean(replayInput)}
            onChange={(event) => setLiveEnabled(event.target.checked)}
          />
          Live display only
        </label>
        <span className={`feed-status feed-${feedState}`} role="status">
          {feedState === "live" ? "Live feed connected" : `Live feed ${feedState}`}
        </span>
      </section>
      {feedNotice && <div className="notice">{feedNotice}</div>}
      {layoutMessage && <div className="notice">{layoutMessage}</div>}

      <div className="workspace">
        {tab === "dashboard" ? (
          <div className="dashboard-column">
            {marketBusy && <div className="panel loading-panel" role="status">Loading stored market evidence…</div>}
            {marketError && <div className="panel error" role="alert">{marketError}</div>}
            {market && (
              <>
                <div className="widget-stack">
                  {visibleWidgets.map((id) => {
                    return (
                      <div
                        className="widget-frame"
                        key={id}
                      >
                        {renderWidget(id)}
                      </div>
                    );
                  })}
                </div>
                <details className="panel widget-manager">
                  <summary>Dashboard panel layout</summary>
                  <p className="muted">Show or hide panels and move them in the list order.</p>
                  {widgetOrder.map((id) => {
                    const widget = WIDGETS.find((item) => item.id === id);
                    if (!widget) return null;
                    return (
                      <div className="widget-row" key={id}>
                        <label className="check-label">
                          <input
                            type="checkbox"
                            checked={!hiddenWidgets.includes(id)}
                            onChange={() => toggleWidget(id)}
                          />
                          {widget.title}
                        </label>
                        <button onClick={() => moveWidget(id, -1)} aria-label={`Move ${widget.title} up`}>↑</button>
                        <button onClick={() => moveWidget(id, 1)} aria-label={`Move ${widget.title} down`}>↓</button>
                      </div>
                    );
                  })}
                </details>
              </>
            )}
          </div>
        ) : (
          <ModelLab
            symbol={symbol}
            timeframe={timeframe}
            validation={modelValidation}
            prediction={selectedPrediction}
            busy={modelBusy}
            error={modelError}
            selectedModel={selectedModel}
            onSelectModel={setSelectedModel}
            onRefresh={() => void loadModelLab()}
          />
        )}

        <aside className="side-column">
          <section className="panel" id="auth-panel">
            <PanelHeading title={account ? "Account" : "Account access"} />
            {account ? (
              <>
                <p>Signed in as <strong>{account.username}</strong> ({account.role}).</p>
                <p className="muted">Saved layouts, themes, and drawings are private to this account.</p>
                {account.role === "admin" && (
                  <form className="auth-form admin-user-form" onSubmit={(event) => void createUser(event)}>
                    <h3>Create user account</h3>
                    <label>
                      Username
                      <input
                        autoComplete="off"
                        value={newUsername}
                        onChange={(event) => setNewUsername(event.target.value)}
                        minLength={3}
                        maxLength={32}
                        pattern="[A-Za-z0-9._-]+"
                        required
                      />
                    </label>
                    <label>
                      Temporary password
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={newUserPassword}
                        onChange={(event) => setNewUserPassword(event.target.value)}
                        minLength={12}
                        maxLength={128}
                        required
                      />
                    </label>
                    <button type="submit">Create account</button>
                    {adminMessage && <p className="inline-message" role="status">{adminMessage}</p>}
                    <p className="muted small">Share the password privately. Password reset is not available in this local demo.</p>
                  </form>
                )}
                <button className="danger-button" onClick={() => void deleteCurrentAccount(request, setAuth, setAccount, setAuthMessage)}>
                  Delete my account
                </button>
              </>
            ) : (
              <>
                <div className="auth-tabs">
                  <button className={authMode === "login" ? "active" : ""} onClick={() => setAuthMode("login")}>Sign in</button>
                  <button className={authMode === "bootstrap" ? "active" : ""} onClick={() => setAuthMode("bootstrap")}>First admin setup</button>
                </div>
                <form
                  className="auth-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void authenticate();
                  }}
                >
                  <label>Username<input autoComplete="username" value={usernameInput} onChange={(event) => setUsernameInput(event.target.value)} minLength={3} maxLength={32} required /></label>
                  <label>Password<input type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} value={passwordInput} onChange={(event) => setPasswordInput(event.target.value)} minLength={12} maxLength={128} required /></label>
                  {authMode === "bootstrap" && (
                    <label>Bootstrap secret<input type="password" value={bootstrapInput} onChange={(event) => setBootstrapInput(event.target.value)} minLength={32} required /></label>
                  )}
                  <button type="submit">{authMode === "login" ? "Sign in" : "Create first administrator"}</button>
                </form>
                <p className="muted small">
                  First-admin setup works only before the first account and requires the secret configured in the local <code>.env</code>.
                </p>
              </>
            )}
            {authMessage && <p className="inline-message" role="status">{authMessage}</p>}
          </section>

          <section className="panel">
            <PanelHeading title="Current data" />
            {market ? (
              <>
                <Metric label="As of (UTC)" value={new Date(market.evidence.as_of).toISOString()} />
                <Metric label="Dataset version" value={market.evidence.dataset_version} />
                <Metric label="Closed bars loaded" value={String(market.candles.length)} />
              </>
            ) : <p className="muted">No current data loaded.</p>}
            <p className="disclaimer">
              For educational use only. This dashboard is not financial advice.
            </p>
          </section>
        </aside>
      </div>
      <footer className="page-footer">
        <span>Source: stored local data{feedState === "live" ? " and public Binance live candles (chart only)" : ""}.</span>
        <span>Live candles never alter the evidence calculations.</span>
      </footer>
    </main>
  );
}

function PanelHeading({ title }: { title: string }) {
  return <div className="panel-heading"><h2>{title}</h2></div>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong></div>;
}

function DriverList({ prediction }: { prediction: ModelPrediction }) {
  return (
    <details>
      <summary>Feature-driver evidence</summary>
      <ul className="driver-list">
        {prediction.feature_driver_evidence.map((driver) => (
          <li key={driver.feature}>
            <span>{driver.feature}</span>
            <strong>{formatNumber(driver.impact, 5)}</strong>
            <small>{driver.scale.replaceAll("_", " ")}</small>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ModelLab({
  symbol,
  timeframe,
  validation,
  prediction,
  busy,
  error,
  selectedModel,
  onSelectModel,
  onRefresh,
}: {
  symbol: string;
  timeframe: string;
  validation: ModelValidation | null;
  prediction: ModelPrediction | null;
  busy: boolean;
  error: string;
  selectedModel: string;
  onSelectModel: (value: string) => void;
  onRefresh: () => void;
}) {
  const calibrationRows = validation
    ? Object.entries(validation.models)
        .map(([family, report]) => ({
          family,
          error: report.metrics.expected_calibration_error,
        }))
        .filter(
          (row): row is { family: string; error: number } =>
            typeof row.error === "number" && Number.isFinite(row.error),
        )
    : [];
  const maxCalibrationError = Math.max(
    ...calibrationRows.map((row) => row.error),
    Number.EPSILON,
  );

  return (
    <section className="model-lab panel">
      <div className="panel-heading">
        <div><h2>Model Lab</h2><p className="muted">Validation results and current research estimates</p></div>
        <button onClick={onRefresh} disabled={busy}>Refresh results</button>
      </div>
      {timeframe !== "1h" && <p className="notice">Model predictions require the primary 1h timeframe.</p>}
      {busy && <p role="status">Loading model reports and predictions…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {validation && (
        <>
          <p>Validation report for <strong>{symbol}</strong>, dataset {validation.dataset_version}.</p>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Model</th><th>Balanced accuracy</th><th>ROC-AUC</th><th>ROC-AUC interval</th><th>Log loss</th><th>Brier score</th><th>Expected calibration error</th></tr></thead>
              <tbody>
                {Object.entries(validation.models).map(([family, report]) => (
                  <tr key={family}>
                    <th scope="row">{family.replaceAll("_", " ")}</th>
                    <td>{formatNumber(report.metrics.balanced_accuracy, 4)}</td>
                    <td>{formatNumber(report.metrics.roc_auc, 4)}</td>
                    <td>
                      {formatNumber(report.bootstrap_95_percent_intervals.roc_auc?.low ?? null, 4)}
                      {" – "}
                      {formatNumber(report.bootstrap_95_percent_intervals.roc_auc?.high ?? null, 4)}
                    </td>
                    <td>{formatNumber(report.metrics.log_loss, 4)}</td>
                    <td>{formatNumber(report.metrics.brier_score, 4)}</td>
                    <td>{formatNumber(report.metrics.expected_calibration_error, 4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">These are validation-only metrics. The locked test set is not used by this page.</p>
          <h3>Validation calibration error (lower is better)</h3>
          {calibrationRows.length ? (
            <ul className="calibration-chart">
              {calibrationRows.map((row) => (
                <li key={row.family}>
                  <span>{row.family.replaceAll("_", " ")}</span>
                  <div className="calibration-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.max(3, (row.error / maxCalibrationError) * 100)}%`,
                      }}
                    />
                  </div>
                  <strong>{formatNumber(row.error, 4)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Validation calibration error is not available for these models.</p>
          )}
          <p className="muted">Bars compare the reported expected calibration error; they are not a reliability curve.</p>
        </>
      )}
      <label className="model-select">
        Current model evidence
        <select value={selectedModel} onChange={(event) => onSelectModel(event.target.value)}>
          {MODEL_FAMILIES.map((family) => <option key={family} value={family}>{family.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      {prediction && (
        <>
          <div className="metric-grid">
            <Metric label="Probability of higher close" value={formatNumber(prediction.probability_up, 4)} />
            <Metric label="Horizon (candles)" value={String(prediction.label_horizon_candles)} />
            <Metric label="Model version" value={prediction.model_version} />
            <Metric label="As of (UTC)" value={new Date(prediction.as_of).toISOString()} />
          </div>
          <p>{prediction.calibration_note}</p>
          <DriverImpactChart prediction={prediction} />
          <DriverList prediction={prediction} />
        </>
      )}
      <p className="disclaimer">Probabilities are uncalibrated research outputs, not trading advice.</p>
    </section>
  );
}

function DriverImpactChart({ prediction }: { prediction: ModelPrediction }) {
  const drivers = [...prediction.feature_driver_evidence]
    .sort((left, right) => Math.abs(right.impact) - Math.abs(left.impact))
    .slice(0, 8);
  const maxImpact = Math.max(
    ...drivers.map((driver) => Math.abs(driver.impact)),
    Number.EPSILON,
  );

  return (
    <div className="driver-impact-chart">
      <h3>Largest current feature impacts</h3>
      <p className="muted">Model-behavior evidence only; impact is not market causation.</p>
      {drivers.map((driver) => (
        <div className="driver-impact-row" key={driver.feature}>
          <span>{driver.feature}</span>
          <div
            className="driver-impact-track"
            role="img"
            aria-label={`${driver.feature}: signed impact ${formatNumber(driver.impact, 5)}`}
          >
            <span
              className={driver.impact >= 0 ? "impact-positive" : "impact-negative"}
              style={{
                width: `${Math.max(3, (Math.abs(driver.impact) / maxImpact) * 100)}%`,
              }}
            />
          </div>
          <strong>{formatNumber(driver.impact, 5)}</strong>
        </div>
      ))}
    </div>
  );
}

function marketChartValues(candles: Candle[], live: Candle | null): Candle[] {
  const values = live ? [...candles, live] : candles;
  return values.slice(-100);
}

function chartPlot(candles: Candle[]) {
  const allPrices = candles.flatMap((candle) => [candle.high, candle.low]);
  const rawMin = Math.min(...allPrices);
  const rawMax = Math.max(...allPrices);
  const padding = (rawMax - rawMin) * 0.04 || Math.abs(rawMax) * 0.001 || 1;
  return { minPrice: rawMin - padding, maxPrice: rawMax + padding };
}

function CandleChart({
  candles,
  features,
  drawings,
  liveCandle,
  onChartClick,
}: {
  candles: Candle[];
  features: FeatureRow[];
  drawings: Drawing[];
  liveCandle: Candle | null;
  onChartClick: (event: React.MouseEvent<SVGSVGElement>) => void;
}) {
  const data = marketChartValues(candles, liveCandle);
  if (data.length === 0) return <div className="chart-empty">No candles available.</div>;
  const width = 1000;
  const height = 420;
  const left = 34;
  const right = 988;
  const top = 18;
  const bottom = 382;
  const plot = chartPlot(data);
  const x = (index: number) => left + (index * (right - left)) / Math.max(data.length - 1, 1);
  const y = (price: number) => bottom - ((price - plot.minPrice) / (plot.maxPrice - plot.minPrice)) * (bottom - top);
  const barWidth = Math.max(3, Math.min(9, (right - left) / data.length * 0.55));
  const featureByTime = new Map(
    features.slice(-100).map((feature) => [feature.timestamp, feature]),
  );
  const indicatorPath = (key: "ema_20" | "ema_50") =>
    data
      .map((candle, index) => {
        const value = featureByTime.get(candle.timestamp)?.[key];
        return typeof value === "number" && Number.isFinite(value)
          ? `${index === 0 ? "M" : "L"}${x(index)},${y(value)}`
          : "";
      })
      .filter(Boolean)
      .join(" ");

  return (
    <div className="chart-accessible">
      <svg
        className="price-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Candlestick chart for ${data.length} recent closed and optional live candles`}
        onClick={onChartClick}
      >
        {[0, 1, 2, 3, 4].map((step) => {
          const price = plot.maxPrice - (step / 4) * (plot.maxPrice - plot.minPrice);
          const yPoint = y(price);
          return (
            <g key={step}>
              <line className="chart-grid" x1={left} x2={right} y1={yPoint} y2={yPoint} />
              <text className="chart-label" x={left} y={yPoint - 4}>{formatNumber(price, 5)}</text>
            </g>
          );
        })}
        <path className="ema-line ema-fast" d={indicatorPath("ema_20")} />
        <path className="ema-line ema-slow" d={indicatorPath("ema_50")} />
        {data.map((candle, index) => {
          const up = candle.close >= candle.open;
          const topBody = y(Math.max(candle.open, candle.close));
          const bottomBody = y(Math.min(candle.open, candle.close));
          const bodyHeight = Math.max(1.5, bottomBody - topBody);
          return (
            <g key={`${candle.timestamp}-${index}`} className={up ? "candle-up" : "candle-down"}>
              <line x1={x(index)} x2={x(index)} y1={y(candle.high)} y2={y(candle.low)} />
              <rect
                x={x(index) - barWidth / 2}
                y={topBody}
                width={barWidth}
                height={bodyHeight}
              />
            </g>
          );
        })}
        {drawings.filter((drawing) => drawing.visible).map((drawing) => {
          if (drawing.type === "horizontal") {
            if (drawing.value < plot.minPrice || drawing.value > plot.maxPrice) return null;
            return (
              <line
                key={drawing.id}
                className="user-drawing"
                x1={left}
                x2={right}
                y1={y(drawing.value)}
                y2={y(drawing.value)}
                stroke={drawing.color}
              />
            );
          }
          const timestamp = new Date(drawing.value).valueOf();
          const index = data.findIndex((candle) => new Date(candle.timestamp).valueOf() >= timestamp);
          if (index < 0) return null;
          return (
            <line
              key={drawing.id}
              className="user-drawing"
              x1={x(index)}
              x2={x(index)}
              y1={top}
              y2={bottom}
              stroke={drawing.color}
            />
          );
        })}
        <text className="chart-legend" x={left + 6} y={height - 13}>EMA fast</text>
        <text className="chart-legend" x={left + 90} y={height - 13}>EMA slow</text>
        {liveCandle && <text className="live-tag" x={right - 130} y={height - 13}>FORMING · DISPLAY ONLY</text>}
      </svg>
      <div className="sr-only">
        Recent close {formatNumber(data.at(-1)?.close)}. Chart includes EMA overlays and user drawings.
      </div>
    </div>
  );
}

async function deleteCurrentAccount(
  request: <T,>(path: string, options?: RequestInit, authenticated?: boolean) => Promise<T>,
  setAuth: (tokens: AuthTokens | null) => void,
  setAccount: (account: { username: string; role: string } | null) => void,
  setMessage: (message: string) => void,
) {
  const password = window.prompt("Enter your password to permanently delete this account and its saved data.");
  if (!password) return;
  try {
    await request("/auth/me", {
      method: "DELETE",
      body: JSON.stringify({ password }),
    }, true);
    setAuth(null);
    setAccount(null);
    setMessage("Account deleted.");
  } catch (error) {
    setMessage(error instanceof Error ? error.message : "Account deletion failed.");
  }
}

export default App;
