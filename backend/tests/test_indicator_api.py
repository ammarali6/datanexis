import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.schemas.evidence import EDUCATIONAL_DISCLAIMER
from conftest import make_authenticated_client


def _client_and_market(synthetic_market):
    settings, timestamps, candles, _ = synthetic_market
    return make_authenticated_client(settings), timestamps, candles


def _selection(indicator_id="ema", instance_id="ema-main", params=None):
    defaults = {
        "ema": {"period": 20},
        "rsi": {"period": 14},
        "volume": {},
    }.get(indicator_id, {})
    return {
        "id": indicator_id,
        "instance_id": instance_id,
        "params": defaults if params is None else params,
    }


def test_indicator_registry_matches_supported_output_contract(synthetic_market):
    client, _, _ = _client_and_market(synthetic_market)

    response = client.get("/indicators")

    assert response.status_code == 200
    body = response.json()
    assert body["schema_version"] == "1"
    definitions = {item["id"]: item for item in body["indicators"]}
    assert set(definitions) == {"ema", "rsi", "macd", "bollinger", "atr", "volume"}
    assert definitions["macd"]["outputs"] == [
        {
            "id": "macd",
            "name": "MACD",
            "render": "line",
            "placement": "pane",
            "unit": "value",
        },
        {
            "id": "signal",
            "name": "Signal",
            "render": "line",
            "placement": "pane",
            "unit": "value",
        },
        {
            "id": "histogram",
            "name": "Histogram",
            "render": "histogram",
            "placement": "pane",
            "unit": "value",
        },
    ]
    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    assert "IndicatorRegistryPayload" in schemas


def test_indicator_series_returns_closed_aligned_points_and_null_warmup(
    synthetic_market,
):
    client, timestamps, candles = _client_and_market(synthetic_market)
    end = timestamps[40] + pd.Timedelta(minutes=30)

    response = client.post(
        "/indicators/series",
        json={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "limit": 30,
            "end": end.isoformat(),
            "indicators": [_selection()],
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    points = body["series"][0]["outputs"][0]["points"]
    assert len(points) == 30
    assert pd.Timestamp(body["as_of"]) == timestamps[39] + pd.Timedelta(hours=1)
    assert pd.Timestamp(points[-1]["timestamp"]) == timestamps[39]
    assert all(point["value"] is None for point in points[:9])
    assert all(point["value"] is not None for point in points[9:])
    assert points[-1]["value"] is not None
    assert body["dataset_version"] == "synthetic"
    assert candles.iloc[39]["timestamp"] == timestamps[39]


def test_all_registered_indicator_series_match_protocol_formulas(synthetic_market):
    client, timestamps, candles = _client_and_market(synthetic_market)
    selections = [
        _selection("ema", "ema-main", {"period": 20}),
        _selection("rsi", "rsi-main", {"period": 14}),
        _selection("macd", "macd-main", {"fast": 12, "slow": 26, "signal": 9}),
        _selection("bollinger", "bb-main", {"period": 20, "std": 2}),
        _selection("atr", "atr-main", {"period": 14}),
        _selection("volume", "volume-main", {}),
    ]
    response = client.post(
        "/indicators/series",
        json={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "limit": 96,
            "end": (timestamps[-1] + pd.Timedelta(hours=1)).isoformat(),
            "indicators": selections,
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    by_id = {
        item["indicator_id"]: {
            output["output_id"]: [point["value"] for point in output["points"]]
            for output in item["outputs"]
        }
        for item in body["series"]
    }
    close = candles["close"]
    high = candles["high"]
    low = candles["low"]

    ema = close.ewm(span=20, adjust=False).mean()
    change = close.diff()
    avg_gain = change.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    avg_loss = -change.clip(upper=0).ewm(alpha=1 / 14, adjust=False).mean()
    rsi = 100 - 100 / (1 + avg_gain / avg_loss)
    macd = close.ewm(span=12, adjust=False).mean() - close.ewm(
        span=26, adjust=False
    ).mean()
    macd.iloc[:25] = float("nan")
    signal = macd.ewm(span=9, adjust=False).mean()
    signal.iloc[:33] = float("nan")
    middle = close.rolling(window=20).mean()
    deviation = close.rolling(window=20).std(ddof=0)
    previous_close = close.shift(1)
    true_range = pd.concat(
        [
            high - low,
            (high - previous_close).abs(),
            (low - previous_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    atr = true_range.ewm(alpha=1 / 14, adjust=False).mean()

    assert all(value is None for value in by_id["ema"]["value"][:19])
    assert by_id["ema"]["value"][-1] == pytest.approx(float(ema.iloc[-1]))
    assert all(value is None for value in by_id["rsi"]["value"][:14])
    assert by_id["rsi"]["value"][-1] == pytest.approx(float(rsi.iloc[-1]))
    assert all(value is None for value in by_id["macd"]["macd"][:25])
    assert all(value is None for value in by_id["macd"]["signal"][:33])
    assert by_id["macd"]["macd"][-1] == pytest.approx(float(macd.iloc[-1]))
    assert by_id["macd"]["signal"][-1] == pytest.approx(float(signal.iloc[-1]))
    assert by_id["macd"]["histogram"][-1] == pytest.approx(
        float(macd.iloc[-1] - signal.iloc[-1])
    )
    assert by_id["bollinger"]["middle"][-1] == pytest.approx(float(middle.iloc[-1]))
    assert by_id["bollinger"]["upper"][-1] == pytest.approx(
        float(middle.iloc[-1] + 2 * deviation.iloc[-1])
    )
    assert by_id["bollinger"]["lower"][-1] == pytest.approx(
        float(middle.iloc[-1] - 2 * deviation.iloc[-1])
    )
    assert all(value is None for value in by_id["atr"]["value"][:13])
    assert by_id["atr"]["value"][-1] == pytest.approx(float(atr.iloc[-1]))
    assert by_id["volume"]["value"][-1] == pytest.approx(
        float(candles["volume"].iloc[-1])
    )


def test_indicator_series_is_causal_at_requested_end(synthetic_market):
    client, timestamps, _ = _client_and_market(synthetic_market)
    early_end = timestamps[40] + pd.Timedelta(minutes=30)

    early = client.post(
        "/indicators/series",
        json={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "limit": 100,
            "end": early_end.isoformat(),
            "indicators": [_selection("bollinger", "bb", {"period": 10, "std": 2})],
        },
    )
    later = client.post(
        "/indicators/series",
        json={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "limit": 100,
            "end": (timestamps[70] + pd.Timedelta(minutes=30)).isoformat(),
            "indicators": [_selection("bollinger", "bb", {"period": 10, "std": 2})],
        },
    )

    assert early.status_code == later.status_code == 200
    early_points = early.json()["series"][0]["outputs"][0]["points"]
    later_points = later.json()["series"][0]["outputs"][0]["points"]
    assert early_points == later_points[: len(early_points)]


def test_indicator_series_rejects_unknown_ids_bad_params_and_macd_order(
    synthetic_market,
):
    client, _, _ = _client_and_market(synthetic_market)
    base = {"symbol": "BTC/USDT", "timeframe": "1h"}

    unknown = client.post(
        "/indicators/series",
        json={**base, "indicators": [_selection("unknown", "u", {})]},
    )
    out_of_range = client.post(
        "/indicators/series",
        json={**base, "indicators": [_selection(params={"period": 0})]},
    )
    invalid_macd = client.post(
        "/indicators/series",
        json={
            **base,
            "indicators": [
                _selection(
                    "macd",
                    "bad-macd",
                    {"fast": 26, "slow": 26, "signal": 9},
                )
            ],
        },
    )

    assert unknown.status_code == 422
    assert "Unknown indicator id" in unknown.json()["detail"]
    assert out_of_range.status_code == 422
    assert "at least 1" in out_of_range.json()["detail"]
    assert invalid_macd.status_code == 422
    assert '"fast" must be smaller' in invalid_macd.json()["detail"]


def test_indicator_series_missing_partition_is_404_and_no_mock_values(synthetic_market):
    client, timestamps, _ = _client_and_market(synthetic_market)

    response = client.post(
        "/indicators/series",
        json={
            "symbol": "BTC/USDT",
            "timeframe": "5m",
            "end": timestamps[-1].isoformat(),
            "indicators": [_selection()],
        },
    )

    assert response.status_code == 404
    assert "No 5m data" in response.json()["detail"]


def test_missing_15m_derived_features_are_an_explicit_404(synthetic_market):
    settings, timestamps, _, _ = synthetic_market
    client = TestClient(create_app(settings))

    response = client.get(
        "/features",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "15m",
            "limit": 50,
            "end": (timestamps[-1] + pd.Timedelta(hours=1)).isoformat(),
        },
    )

    assert response.status_code == 404
    detail = response.json()["detail"]
    assert "15m precomputed feature data" in detail
    assert str(settings.paths.derived) not in detail


def test_missing_5m_candle_history_is_a_clean_404(synthetic_market):
    settings, timestamps, _, _ = synthetic_market
    client = TestClient(create_app(settings))

    response = client.get(
        "/candles",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "5m",
            "limit": 50,
            "end": (timestamps[-1] + pd.Timedelta(hours=1)).isoformat(),
        },
    )

    assert response.status_code == 404
    detail = response.json()["detail"]
    assert "5m candle history" in detail
    assert str(settings.paths.cleaned) not in detail


def test_candle_and_feature_routes_skip_post_validation_partitions(synthetic_market):
    settings, timestamps, _, _ = synthetic_market
    for directory in (settings.paths.cleaned, settings.paths.derived):
        locked_partition = directory / "BTCUSDT" / "1h" / "2025-07.parquet"
        locked_partition.parent.mkdir(parents=True, exist_ok=True)
        locked_partition.write_bytes(b"locked partition sentinel; must not be opened")

    client = TestClient(create_app(settings))
    safe_end = (timestamps[-1] + pd.Timedelta(hours=1)).isoformat()
    candles = client.get(
        "/candles",
        params={"symbol": "BTC/USDT", "timeframe": "1h", "limit": 50, "end": safe_end},
    )
    features = client.get(
        "/features",
        params={"symbol": "BTC/USDT", "timeframe": "1h", "limit": 50, "end": safe_end},
    )
    evidence = client.get(
        "/evidence",
        params={"symbol": "BTC/USDT", "timeframe": "1h", "t": safe_end},
    )
    analogs = client.get(
        "/analogs",
        params={"symbol": "BTC/USDT", "timeframe": "1h", "t": safe_end},
    )
    zones = client.get(
        "/zones",
        params={"symbol": "BTC/USDT", "timeframe": "1h", "t": safe_end},
    )

    assert candles.status_code == 200
    assert features.status_code == 200
    assert evidence.status_code == 200
    assert analogs.status_code == 200
    assert zones.status_code == 200
    assert len(candles.json()["rows"]) == 50
    assert len(features.json()["rows"]) == 50


def test_indicator_explanation_is_deterministic_and_uses_series_readings(
    synthetic_market,
):
    client, timestamps, _ = _client_and_market(synthetic_market)
    request = {
        "symbol": "BTC/USDT",
        "timeframe": "1h",
        "as_of": (timestamps[-1] + pd.Timedelta(hours=1)).isoformat(),
        "indicators": [
            _selection("ema", "ema-20", {"period": 20}),
            _selection("volume", "volume-main", {}),
        ],
    }

    first = client.post("/explain/indicators", json=request)
    second = client.post("/explain/indicators", json=request)
    series = client.post(
        "/indicators/series",
        json={
            "symbol": request["symbol"],
            "timeframe": request["timeframe"],
            "limit": 1,
            "end": request["as_of"],
            "indicators": request["indicators"],
        },
    )

    assert first.status_code == second.status_code == series.status_code == 200
    body = first.json()
    assert body == second.json()
    assert body["disclaimer"] == EDUCATIONAL_DISCLAIMER
    assert len(body["sections"]) == 2
    ema_value = series.json()["series"][0]["outputs"][0]["points"][-1]["value"]
    assert f"value {ema_value:.8g}" in body["sections"][0]["text"]
    volume_value = series.json()["series"][1]["outputs"][0]["points"][-1]["value"]
    assert f"value {volume_value:.8g}" in body["sections"][1]["text"]
    assert "buy" not in body["sections"][0]["text"].lower()
    assert "sell" not in body["sections"][0]["text"].lower()


def test_indicator_explanation_rejects_invalid_selection_and_missing_market(
    synthetic_market,
):
    client, timestamps, _ = _client_and_market(synthetic_market)
    payload = {
        "symbol": "BTC/USDT",
        "timeframe": "1h",
        "as_of": timestamps[-1].isoformat(),
        "indicators": [_selection(params={"period": 501})],
    }

    invalid = client.post("/explain/indicators", json=payload)
    missing = client.post(
        "/explain/indicators",
        json={**payload, "timeframe": "5m", "indicators": [_selection()]},
    )

    assert invalid.status_code == 422
    assert missing.status_code == 404
