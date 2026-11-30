import json
import re
from pathlib import Path

from dashboard.chart_component import (
    KLINECHARTS_VERSION,
    STATIC_ROOT,
    build_interactive_chart_html,
)


def _candles() -> list[dict[str, object]]:
    return [
        {
            "timestamp": f"2024-01-01T0{hour}:00:00+00:00",
            "open": 100 + hour,
            "high": 102 + hour,
            "low": 99 + hour,
            "close": 101 + hour,
            "volume": 10 + hour,
            "ema_20": 100.5 + hour,
            "ema_50": 99.5 + hour,
            "bollinger_upper": 103 + hour,
            "bollinger_middle": 100 + hour,
            "bollinger_lower": 97 + hour,
            "rsi_14": 50 + hour,
        }
        for hour in range(3)
    ]


def _config_from_html(html: str) -> dict[str, object]:
    match = re.search(r"const CONFIG = (\{[^\n]+\});", html)
    assert match is not None
    return json.loads(match.group(1))


def test_html_builder_embeds_valid_json_and_pinned_local_library() -> None:
    html = build_interactive_chart_html(
        candles=_candles(),
        zones=[],
        pivots=[],
        symbol="BTC/USDT",
        timeframe="1h",
        live=False,
        height=650,
    )

    config = _config_from_html(html)
    assert config["libraryVersion"] == KLINECHARTS_VERSION
    assert config["candles"][0]["timestamp"] == 1704067200000
    assert Path(STATIC_ROOT / "klinecharts.min.js").is_file()
    assert "__KLINECHARTS_BUNDLE__" not in html
    assert "__DATANEXIS_CONFIG__" not in html
    assert "__HEIGHT__" not in html


def test_replay_html_excludes_candles_not_closed_by_as_of() -> None:
    html = build_interactive_chart_html(
        candles=_candles(),
        zones=[],
        pivots=[],
        symbol="BTC/USDT",
        timeframe="1h",
        live=False,
        height=650,
        as_of="2024-01-01T02:00:00+00:00",
    )

    config = _config_from_html(html)
    assert [candle["timestamp"] for candle in config["candles"]] == [
        1704067200000,
        1704070800000,
    ]
    assert config["live"] is False


def test_five_minute_chart_uses_five_minute_period() -> None:
    html = build_interactive_chart_html(
        candles=_candles(),
        zones=[],
        pivots=[],
        symbol="BTC/USDT",
        timeframe="5m",
        live=False,
        height=650,
    )

    config = _config_from_html(html)
    assert config["timeframe"] == "5m"
    assert '"5m": { type: "minute", span: 5 }' in html


def test_static_and_replay_html_do_not_include_live_feed_script() -> None:
    html = build_interactive_chart_html(
        candles=_candles(),
        zones=[],
        pivots=[],
        symbol="BTC/USDT",
        timeframe="1h",
        live=False,
        height=650,
    )

    assert "wss://stream.binance.com" not in html
    assert "wss://data-stream.binance.vision" not in html
    assert "https://api.binance.com/api/v3/klines" not in html


def test_chart_html_contains_no_trade_action_language() -> None:
    html = build_interactive_chart_html(
        candles=_candles(),
        zones=[],
        pivots=[],
        symbol="BTC/USDT",
        timeframe="1h",
        live=False,
        height=650,
    )

    assert re.search(r"\b(?:buy|sell)\b", html, flags=re.IGNORECASE) is None
