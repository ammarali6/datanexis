import type { Timeframe } from "../api/types";

export type LiveFeedState =
  | "off"
  | "connecting"
  | "live"
  | "reconnecting"
  | "offline"
  | "paused-replay";

export type LiveCandleUpdate = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isClosed: boolean;
  updatedAtUtc: string;
};

type BinanceKlinePayload = {
  e?: string;
  k?: {
    t?: number;
    o?: string;
    h?: string;
    l?: string;
    c?: string;
    v?: string;
    x?: boolean;
  };
};

const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 16000;

export function buildBinanceKlineWsUrl(
  symbol: string,
  timeframe: Timeframe,
): string {
  const streamSymbol = symbol.replace("/", "").toLowerCase();
  return `wss://stream.binance.com:9443/ws/${streamSymbol}@kline_${timeframe}`;
}

export class BinanceLiveClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private attempts = 0;
  private disposed = false;
  private activeSymbol = "";
  private activeTimeframe: Timeframe = "1h";

  private readonly onStateChange: (
    state: LiveFeedState,
    attempt: number,
    detail?: string,
  ) => void;
  private readonly onCandle: (bar: LiveCandleUpdate) => void;

  constructor(options: {
    onStateChange: (
      state: LiveFeedState,
      attempt: number,
      detail?: string,
    ) => void;
    onCandle: (bar: LiveCandleUpdate) => void;
  }) {
    this.onStateChange = options.onStateChange;
    this.onCandle = options.onCandle;
  }

  connect(symbol: string, timeframe: Timeframe): void {
    this.clearTimers();
    this.closeSocket();
    this.disposed = false;
    this.attempts = 0;
    this.activeSymbol = symbol;
    this.activeTimeframe = timeframe;
    this.openSocket(false);
  }

  disconnect(nextState: LiveFeedState = "off", detail?: string): void {
    this.disposed = true;
    this.clearTimers();
    this.closeSocket();
    this.attempts = 0;
    this.onStateChange(nextState, 0, detail);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocket(): void {
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // Ignore close errors on already-closed sockets.
      }
      this.ws = null;
    }
  }

  private openSocket(isReconnect: boolean): void {
    if (this.disposed) return;

    const url = buildBinanceKlineWsUrl(
      this.activeSymbol,
      this.activeTimeframe,
    );
    this.onStateChange(
      isReconnect ? "reconnecting" : "connecting",
      this.attempts,
      isReconnect
        ? `Reconnecting (${this.attempts}/${MAX_RECONNECT_ATTEMPTS})...`
        : "Connecting to Binance Spot stream...",
    );

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect("Unable to open WebSocket connection.");
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.disposed || this.ws !== socket) return;
      this.attempts = 0;
      this.onStateChange("live", 0, "Connected (display-only)");
    };

    socket.onmessage = (event) => {
      if (this.disposed || this.ws !== socket) return;
      try {
        const parsed = JSON.parse(String(event.data)) as BinanceKlinePayload;
        const k = parsed.k;
        if (!k || typeof k.t !== "number") return;

        const open = Number(k.o);
        const high = Number(k.h);
        const low = Number(k.l);
        const close = Number(k.c);
        const volume = Number(k.v);
        if (
          !Number.isFinite(open) ||
          !Number.isFinite(high) ||
          !Number.isFinite(low) ||
          !Number.isFinite(close) ||
          !Number.isFinite(volume)
        ) {
          return;
        }

        this.onCandle({
          timestamp: k.t,
          open,
          high,
          low,
          close,
          volume,
          isClosed: Boolean(k.x),
          updatedAtUtc: new Date().toISOString(),
        });
      } catch {
        // Ignore malformed tick payloads cleanly.
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect transitions deterministically.
    };

    socket.onclose = () => {
      if (this.disposed || this.ws !== socket) return;
      this.ws = null;
      this.scheduleReconnect("Live WebSocket disconnected.");
    };
  }

  private scheduleReconnect(reason: string): void {
    if (this.disposed) return;
    if (this.attempts >= MAX_RECONNECT_ATTEMPTS) {
      this.onStateChange(
        "offline",
        this.attempts,
        `${reason} Max reconnect attempts reached.`,
      );
      return;
    }
    this.attempts += 1;
    const delayMs = Math.min(
      MAX_BACKOFF_MS,
      BASE_BACKOFF_MS * 2 ** (this.attempts - 1),
    );
    this.onStateChange(
      "reconnecting",
      this.attempts,
      `${reason} Retrying in ${Math.round(delayMs / 1000)}s (${this.attempts}/${MAX_RECONNECT_ATTEMPTS})...`,
    );
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(true);
    }, delayMs);
  }
}
