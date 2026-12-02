import pandas as pd
from fastapi.testclient import TestClient

from app.main import create_app
from app.schemas.evidence import EvidencePayload
from app.services.narration.explainer import (
    FORBIDDEN_ADVICE_PATTERN,
    contains_only_payload_numbers,
    explain_evidence,
)


def _evidence_payload(synthetic_market):
    settings, timestamps, _, _ = synthetic_market
    response = TestClient(create_app(settings)).get(
        "/evidence",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "t": (timestamps[54] + pd.Timedelta(hours=1)).isoformat(),
        },
    )
    assert response.status_code == 200
    return EvidencePayload.model_validate(response.json())


def test_explainer_uses_only_numbers_from_validated_evidence(synthetic_market):
    payload = _evidence_payload(synthetic_market)

    explanation = explain_evidence(payload)

    assert not explanation.used_fallback
    assert explanation.sections
    assert all(
        contains_only_payload_numbers(section.text, payload)
        for section in explanation.sections
    )


def test_numeric_validator_rejects_fabricated_and_altered_values(synthetic_market):
    payload = _evidence_payload(synthetic_market)
    supported = str(payload.latest_candle.close)

    assert contains_only_payload_numbers(f"The close is {supported}.", payload)
    assert not contains_only_payload_numbers("The close is 987654321.0.", payload)
    assert not contains_only_payload_numbers("The close is 987654321.1.", payload)


def test_invalid_or_incomplete_payload_uses_safe_fallback():
    explanation = explain_evidence({"symbol": "BTC/USDT"})

    assert explanation.used_fallback
    assert len(explanation.sections) == 1
    assert "unavailable" in explanation.sections[0].title.lower()
    assert explanation.symbol is None


def test_forbidden_trade_advice_phrasing_is_detected():
    assert FORBIDDEN_ADVICE_PATTERN.search("Buy now")
    assert FORBIDDEN_ADVICE_PATTERN.search("set a stop loss")
    assert not FORBIDDEN_ADVICE_PATTERN.search(
        "The evidence reports a bullish structure."
    )


def test_explainer_endpoint_returns_glossary_and_disclaimer(synthetic_market):
    payload = _evidence_payload(synthetic_market)
    client = TestClient(create_app(synthetic_market[0]))

    response = client.get(
        "/explain",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "t": payload.as_of.isoformat(),
        },
    )

    assert response.status_code == 200
    result = response.json()
    assert result["used_fallback"] is False
    assert "RSI" in result["glossary"]
    assert result["disclaimer"].startswith("For educational use only")
