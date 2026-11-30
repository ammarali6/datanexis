"""HTML component builder for the pinned KLineChart browser chart."""

from __future__ import annotations

import json
import math
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd
import streamlit.components.v1 as components


DASHBOARD_ROOT = Path(__file__).resolve().parent
STATIC_ROOT = DASHBOARD_ROOT / "static"
KLINECHARTS_VERSION = "10.1.1"
TIMEFRAME_MILLISECONDS = {
    "5m": 5 * 60 * 1000,
    "15m": 15 * 60 * 1000,
    "1h": 60 * 60 * 1000,
    "4h": 4 * 60 * 60 * 1000,
    "1d": 24 * 60 * 60 * 1000,
}
CANDLE_FIELDS = (
    "open",
    "high",
    "low",
    "close",
    "volume",
    "ema_20",
    "ema_50",
    "bollinger_upper",
    "bollinger_middle",
    "bollinger_lower",
    "rsi_14",
)


def _utc_milliseconds(value: Any) -> int:
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        timestamp = timestamp.tz_localize("UTC")
    else:
        timestamp = timestamp.tz_convert("UTC")
    return int(timestamp.timestamp() * 1000)


def _number_or_none(value: Any) -> float | None:
    if value is None or pd.isna(value):
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def _normalize_candles(
    candles: list[dict[str, Any]],
    timeframe: str,
    as_of: datetime | str | pd.Timestamp | None,
) -> list[dict[str, Any]]:
    try:
        candle_duration = TIMEFRAME_MILLISECONDS[timeframe]
    except KeyError as exc:
        raise ValueError(f"Unsupported chart timeframe: {timeframe}") from exc

    cutoff_ms = None if as_of is None else _utc_milliseconds(as_of)
    normalized: list[dict[str, Any]] = []
    for source in candles:
        timestamp = _utc_milliseconds(source["timestamp"])
        if cutoff_ms is not None and timestamp + candle_duration > cutoff_ms:
            continue
        candle = {"timestamp": timestamp}
        for field in CANDLE_FIELDS:
            candle[field] = _number_or_none(source.get(field))
        normalized.append(candle)
    normalized.sort(key=lambda candle: candle["timestamp"])
    return normalized


def _normalize_timed_items(
    values: list[dict[str, Any]],
    as_of: datetime | str | pd.Timestamp | None,
    time_fields: tuple[str, ...],
) -> list[dict[str, Any]]:
    cutoff_ms = None if as_of is None else _utc_milliseconds(as_of)
    result: list[dict[str, Any]] = []
    for value in values:
        item = dict(value)
        for field in time_fields:
            if item.get(field) is not None:
                item[field] = _utc_milliseconds(item[field])
        for field in ("lower", "upper", "price"):
            if field in item:
                item[field] = _number_or_none(item[field])
        if "touch_count" in item:
            item["touch_count"] = int(item["touch_count"])
        known_time = item.get("confirmed_time", item.get("first_time"))
        if cutoff_ms is not None and known_time is not None and known_time > cutoff_ms:
            continue
        result.append(item)
    return result


def build_interactive_chart_html(
    candles: list[dict[str, Any]],
    zones: list[dict[str, Any]],
    pivots: list[dict[str, Any]],
    symbol: str,
    timeframe: str,
    live: bool,
    height: int,
    as_of: datetime | str | pd.Timestamp | None = None,
) -> str:
    """Build the self-contained chart document without making network requests."""
    bundle_path = STATIC_ROOT / "klinecharts.min.js"
    template_path = STATIC_ROOT / "chart.html"
    if not bundle_path.is_file():
        raise FileNotFoundError(f"KLineChart bundle not found: {bundle_path}")
    if not template_path.is_file():
        raise FileNotFoundError(f"KLineChart template not found: {template_path}")
    if height <= 0:
        raise ValueError("Chart height must be positive.")
    if live and as_of is not None:
        raise ValueError("Live updates cannot be enabled in replay mode.")

    normalized_candles = _normalize_candles(candles, timeframe, as_of)
    normalized_zones = _normalize_timed_items(zones, as_of, ("first_time",))
    normalized_pivots = _normalize_timed_items(
        pivots,
        as_of,
        ("pivot_time", "confirmed_time"),
    )
    config = {
        "candles": normalized_candles,
        "zones": normalized_zones,
        "pivots": normalized_pivots,
        "symbol": symbol,
        "timeframe": timeframe,
        "live": live,
        "height": height,
        "asOf": None if as_of is None else pd.Timestamp(as_of).isoformat(),
        "libraryVersion": KLINECHARTS_VERSION,
    }
    config_json = json.dumps(
        config,
        ensure_ascii=True,
        allow_nan=False,
        separators=(",", ":"),
    ).replace("</", "<\\/")
    template = template_path.read_text(encoding="utf-8")
    bundle = bundle_path.read_text(encoding="utf-8")
    live_script = (
        _live_script()
        if live
        else ""
    )
    replacements = {
        "__KLINECHARTS_BUNDLE__": bundle,
        "__DATANEXIS_CONFIG__": config_json,
        "__LIVE_SCRIPT__": live_script,
        "__HEIGHT__": str(height),
    }
    for placeholder, replacement in replacements.items():
        if placeholder not in template:
            raise ValueError(f"Chart template is missing placeholder {placeholder}.")
        template = template.replace(placeholder, replacement)
    return template


def _live_script() -> str:
    return r"""
    let activeSocket = null;
    let retryTimer = null;
    let restTimer = null;
    let retryCount = 0;
    let liveCallback = null;
    let liveCandleTimestamp = null;
    const retryDelays = [2000, 4000, 8000, 16000, 30000];
    const websocketHosts = [
      "wss://stream.binance.com:9443/ws/",
      "wss://data-stream.binance.vision/ws/"
    ];

    function setFeedState(state) {
      statusBadge.textContent = state;
      statusBadge.className = "status " + state.toLowerCase();
    }

    function setLastUpdate() {
      const time = new Date().toISOString().replace("T", " ").replace("Z", " UTC");
      lastUpdate.textContent = "Last update: " + time;
    }

    function mapLiveKline(k) {
      return {
        timestamp: Number(k.t),
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
        ema_20: null,
        ema_50: null,
        bollinger_upper: null,
        bollinger_middle: null,
        bollinger_lower: null,
        rsi_14: null,
        forming: !k.x
      };
    }

    function sendLiveCandle(candle) {
      if (typeof liveCallback === "function") {
        liveCallback(candle);
        liveCandleTimestamp = candle.timestamp;
        formingBadge.textContent = candle.forming ? "FORMING" : "";
        setLastUpdate();
      }
    }

    async function pollBinance() {
      const query = new URLSearchParams({
        symbol: CONFIG.symbol.replace("/", "").toUpperCase(),
        interval: CONFIG.timeframe,
        limit: "1"
      });
      const response = await fetch("https://api.binance.com/api/v3/klines?" + query);
      if (!response.ok) {
        throw new Error("Binance REST returned " + response.status);
      }
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error("Binance REST returned no candles");
      }
      const row = rows[0];
      sendLiveCandle({
        timestamp: Number(row[0]),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[5]),
        ema_20: null,
        ema_50: null,
        bollinger_upper: null,
        bollinger_middle: null,
        bollinger_lower: null,
        rsi_14: null,
        forming: Date.now() < Number(row[0]) + timeframeMilliseconds
      });
      setFeedState("RECONNECTING");
    }

    function beginRestPolling() {
      if (restTimer !== null) return;
      const run = async () => {
        try {
          await pollBinance();
        } catch (_error) {
          setFeedState("OFFLINE");
        }
      };
      run();
      restTimer = window.setInterval(run, 5000);
    }

    function stopRestPolling() {
      if (restTimer !== null) {
        window.clearInterval(restTimer);
        restTimer = null;
      }
    }

    function connectFeed() {
      if (!CONFIG.live || !liveCallback) return;
      setFeedState("RECONNECTING");
      const host = websocketHosts[retryCount % websocketHosts.length];
      const stream = CONFIG.symbol.replace("/", "").toLowerCase()
        + "@kline_" + CONFIG.timeframe;
      try {
        activeSocket = new WebSocket(host + stream);
      } catch (_error) {
        scheduleRetry();
        return;
      }
      activeSocket.onopen = () => {
        retryCount = 0;
        stopRestPolling();
        setFeedState("LIVE");
      };
      activeSocket.onmessage = event => {
        try {
          const message = JSON.parse(event.data);
          if (message.k) {
            const candle = mapLiveKline(message.k);
            sendLiveCandle(candle);
            setFeedState("LIVE");
          }
        } catch (_error) {
          setFeedState("RECONNECTING");
        }
      };
      activeSocket.onerror = () => {
        if (activeSocket) activeSocket.close();
      };
      activeSocket.onclose = scheduleRetry;
    }

    function scheduleRetry() {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (activeSocket) {
        activeSocket.onclose = null;
        activeSocket = null;
      }
      retryCount += 1;
      if (retryCount >= 2) beginRestPolling();
      const delay = retryDelays[Math.min(retryCount - 1, retryDelays.length - 1)];
      setFeedState("RECONNECTING");
      retryTimer = window.setTimeout(connectFeed, delay);
    }

    chart.setDataLoader({
      getBars: params => {
        if (params.type === "init") {
          params.callback(chartData, { backward: false, forward: false });
        } else {
          params.callback([], false);
        }
      },
      subscribeBar: params => {
        liveCallback = params.callback;
        fetch("https://api.binance.com/api/v3/klines?" + new URLSearchParams({
          symbol: CONFIG.symbol.replace("/", "").toUpperCase(),
          interval: CONFIG.timeframe,
          limit: "1"
        })).then(response => {
          if (!response.ok) throw new Error("Binance REST returned " + response.status);
          return response.json();
        }).then(rows => {
          if (Array.isArray(rows) && rows.length) {
            const row = rows[0];
            sendLiveCandle({
              timestamp: Number(row[0]),
              open: Number(row[1]),
              high: Number(row[2]),
              low: Number(row[3]),
              close: Number(row[4]),
              volume: Number(row[5]),
              ema_20: null,
              ema_50: null,
              bollinger_upper: null,
              bollinger_middle: null,
              bollinger_lower: null,
              rsi_14: null,
              forming: Date.now() < Number(row[0]) + timeframeMilliseconds
            });
          }
        }).catch(() => setFeedState("RECONNECTING"));
        connectFeed();
      },
      unsubscribeBar: () => {
        liveCallback = null;
        if (activeSocket) activeSocket.close();
        if (retryTimer !== null) window.clearTimeout(retryTimer);
        stopRestPolling();
      }
    });
    window.addEventListener("beforeunload", () => {
      if (activeSocket) activeSocket.close();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      stopRestPolling();
    });
    """


def render_interactive_chart(
    candles: list[dict[str, Any]],
    zones: list[dict[str, Any]],
    pivots: list[dict[str, Any]],
    symbol: str,
    timeframe: str,
    live: bool,
    height: int,
    as_of: datetime | str | pd.Timestamp | None = None,
) -> None:
    """Render the local KLineChart build inside a Streamlit HTML component."""
    html = build_interactive_chart_html(
        candles=candles,
        zones=zones,
        pivots=pivots,
        symbol=symbol,
        timeframe=timeframe,
        live=live,
        height=height,
        as_of=as_of,
    )
    components.html(html, height=height, scrolling=False)
