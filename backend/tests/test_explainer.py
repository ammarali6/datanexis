import pandas as pd
from fastapi.testclient import TestClient

from app.main import create_app
from conftest import make_authenticated_client
from app.schemas.evidence import EvidencePayload
from app.services.bias import build_daily_bias
from app.services.key_levels import build_key_levels
from app.services.statistics import build_daily_statistics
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


def test_explainer_adds_grounded_statistics_levels_and_bias(synthetic_market):
    settings, _, _, _ = synthetic_market
    evidence = _evidence_payload(synthetic_market)
    context = (
        build_daily_statistics("BTC/USDT", evidence.as_of, settings=settings),
        build_key_levels("BTC/USDT", evidence.as_of, settings=settings),
        build_daily_bias("BTC/USDT", evidence.as_of, settings=settings),
    )

    explanation = explain_evidence(
        evidence,
        statistics=context[0],
        levels=context[1],
        bias=context[2],
    )

    assert explanation.used_fallback is False
    titles = {section.title for section in explanation.sections}
    assert "Historical daily statistics" in titles
    assert "Key levels and Fibonacci" in titles
    assert "Daily bias research status" in titles
    assert all(
        contains_only_payload_numbers(section.text, (evidence, *context))
        for section in explanation.sections
    )


def test_mismatched_context_uses_safe_fallback(synthetic_market):
    settings, _, _, _ = synthetic_market
    evidence = _evidence_payload(synthetic_market)
    statistics = build_daily_statistics(
        "BTC/USDT", evidence.as_of, settings=settings
    )
    statistics.symbol = "ETH/USDT"

    explanation = explain_evidence(evidence, statistics=statistics)

    assert explanation.used_fallback is True
    assert len(explanation.sections) == 1

    statistics.symbol = evidence.symbol
    statistics.dataset_version = "different-dataset-version"
    explanation = explain_evidence(evidence, statistics=statistics)

    assert explanation.used_fallback is True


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
    client = make_authenticated_client(synthetic_market[0])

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
    assert "Historical daily statistics" in {
        section["title"] for section in result["sections"]
    }


def test_explainer_endpoint_can_skip_daily_context(synthetic_market):
    payload = _evidence_payload(synthetic_market)
    client = make_authenticated_client(synthetic_market[0])

    response = client.get(
        "/explain",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "t": payload.as_of.isoformat(),
            "include_context": "false",
        },
    )

    assert response.status_code == 200
    result = response.json()
    titles = {section["title"] for section in result["sections"]}
    assert result["used_fallback"] is False
    assert "Historical daily statistics" not in titles
