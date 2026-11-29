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
