import pandas as pd
from fastapi.testclient import TestClient

from app.main import create_app


def test_health_symbols_and_unknown_market(synthetic_market):
    settings, _, _, _ = synthetic_market
    client = TestClient(create_app(settings))

    assert client.get("/health").json() == {"status": "ok"}
    symbols = client.get("/symbols").json()
    assert "BTC/USDT" in symbols["symbols"]
    assert "1h" in symbols["timeframes"]
    assert client.get(
        "/evidence",
        params={"symbol": "UNKNOWN", "timeframe": "1h"},
    ).status_code == 404


def test_symbols_availability_reports_installed_closed_history_without_later_reads(
    synthetic_market,
):
    settings, timestamps, _, _ = synthetic_market
    later_partition = settings.paths.cleaned / "BTCUSDT" / "1h" / "2025-07.parquet"
    later_partition.write_text("not a parquet file; this must not be opened")
    client = TestClient(create_app(settings))

    response = client.get("/symbols/availability")

    assert response.status_code == 200
    payload = response.json()
    assert payload["dataset_version"] == "synthetic"
    assert pd.Timestamp(payload["history_cutoff"]) == pd.Timestamp(
        "2025-07-01T00:00:00Z"
    )
    btc = next(item for item in payload["symbols"] if item["symbol"] == "BTC/USDT")
    assert btc["available_timeframes"] == ["1h"]
    by_timeframe = {item["timeframe"]: item for item in btc["timeframes"]}
    assert by_timeframe["1h"]["available"] is True
    assert pd.Timestamp(by_timeframe["1h"]["earliest_closed_at"]) == (
        timestamps[0] + pd.Timedelta(hours=1)
    )
    assert pd.Timestamp(by_timeframe["1h"]["latest_closed_at"]) == (
        timestamps[-1] + pd.Timedelta(hours=1)
    )
    assert by_timeframe["5m"]["available"] is False
    assert by_timeframe["5m"]["latest_closed_at"] is None
    assert str(settings.paths.cleaned) not in response.text


def test_candles_features_and_evidence_respect_past_cutoff(synthetic_market):
    settings, timestamps, _, _ = synthetic_market
    client = TestClient(create_app(settings))
    cutoff = timestamps[40] + pd.Timedelta(minutes=30)

    candles_response = client.get(
        "/candles",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "limit": 10,
            "end": cutoff.isoformat(),
        },
    )
    features_response = client.get(
        "/features",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "limit": 10,
            "end": cutoff.isoformat(),
        },
    )
    evidence_response = client.get(
        "/evidence",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "t": cutoff.isoformat(),
        },
    )

    assert candles_response.status_code == 200
    assert features_response.status_code == 200
    assert evidence_response.status_code == 200
    assert len(candles_response.json()["rows"]) <= 10
    assert len(features_response.json()["rows"]) <= 10
    assert (
        pd.Timestamp(candles_response.json()["rows"][-1]["timestamp"])
        <= timestamps[39]
    )
    evidence = evidence_response.json()
    assert (
        pd.Timestamp(evidence["latest_candle"]["timestamp"])
        == timestamps[39]
    )
    assert pd.Timestamp(evidence["as_of"]) <= cutoff
