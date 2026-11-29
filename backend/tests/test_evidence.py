import pandas as pd

from app.schemas.evidence import EvidencePayload
from app.services.evidence_service import build_evidence


def test_evidence_payload_uses_only_closed_candles(synthetic_market):
    settings, timestamps, _, _ = synthetic_market
    target_open = timestamps[54]
    requested_time = target_open + pd.Timedelta(hours=1)

    payload = build_evidence(
        "BTC/USDT",
        "1h",
        requested_time,
        settings,
    )

    validated = EvidencePayload.model_validate(payload.model_dump())
    assert validated.latest_candle.timestamp == target_open.to_pydatetime()
    assert validated.as_of == requested_time.to_pydatetime()
    assert validated.dataset_version == "synthetic"
    assert all(
        timestamp <= validated.as_of
        for timestamp in validated.analogs.nearest_analog_timestamps
    )


def test_evidence_replay_excludes_candles_not_closed_by_requested_time(
    synthetic_market,
):
    settings, timestamps, _, _ = synthetic_market
    requested_time = timestamps[40] + pd.Timedelta(minutes=30)

    payload = build_evidence(
        "BTC/USDT",
        "1h",
        requested_time,
        settings,
    )

    expected_open = timestamps[39]
    assert payload.latest_candle.timestamp == expected_open.to_pydatetime()
    assert payload.as_of <= requested_time.to_pydatetime()
    assert all(
        timestamp <= payload.as_of
        for timestamp in payload.analogs.nearest_analog_timestamps
    )
