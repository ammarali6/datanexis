import pandas as pd
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
import app.services.key_levels as key_level_service
import app.services.volume_profile as profile_service


def _hourly_frame(days=14):
    timestamps = pd.date_range(
        "2024-01-01T00:00:00Z",
        periods=days * 24,
        freq="h",
    )
    index = pd.RangeIndex(len(timestamps)).to_numpy(dtype="float64")
    angle = index * (2 * 3.141592653589793 / 12)
    open_price = 100 + 0.1 * np.sin(angle)
    close = 100 + 0.1 * np.sin(angle + 0.2)
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": open_price,
            "high": 110 + 5 * np.sin(angle),
            "low": 90 + 5 * np.sin(angle + 1.1),
            "close": close,
            "volume": 100.0,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "source": "synthetic",
        }
    )


def _four_hour_frame(days=60, *, flat=False):
    timestamps = pd.date_range(
        "2024-01-01T00:00:00Z",
        periods=days * 6,
        freq="4h",
    )
    index = pd.RangeIndex(len(timestamps)).to_numpy(dtype="float64")
    if flat:
        open_price = close = high = low = [100.0] * len(timestamps)
    else:
        open_price = 100 + (index % 17) * 0.2
        close = open_price + ((index % 3) - 1) * 0.15
        high = open_price + 0.5 + (index % 5) * 0.2
        low = open_price - 0.4 - (index % 7) * 0.1
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": 10.0 + (index % 19),
            "symbol": "BTC/USDT",
            "timeframe": "4h",
            "source": "synthetic",
        }
    )


def _daily_frame_from_four_hour(frame):
    data = frame.copy()
    data["day"] = pd.to_datetime(data["timestamp"], utc=True).dt.floor("D")
    records = []
    for day, group in data.groupby("day", sort=True):
        records.append(
            {
                "timestamp": day,
                "open": float(group.iloc[0]["open"]),
                "high": float(group["high"].max()),
                "low": float(group["low"].min()),
                "close": float(group.iloc[-1]["close"]),
                "volume": float(group["volume"].sum()),
                "symbol": "BTC/USDT",
                "timeframe": "1d",
                "source": "synthetic",
            }
        )
    return pd.DataFrame(records)


def _install_history(monkeypatch, frame, module, duration):
    def fake_loader(symbol, timeframe, as_of, settings):
        requested = pd.Timestamp(as_of)
        requested = (
            requested.tz_localize("UTC")
            if requested.tzinfo is None
            else requested.tz_convert("UTC")
        )
        close_time = pd.to_datetime(frame["timestamp"], utc=True) + duration
        closed = frame.loc[close_time.le(requested)].copy().reset_index(drop=True)
        effective = pd.Timestamp(closed.iloc[-1]["timestamp"]) + duration
        return closed, effective, requested

    monkeypatch.setattr(module, "load_analysis_candles", fake_loader)
    monkeypatch.setattr(module, "dataset_version", lambda settings: "synthetic-levels")


def test_key_levels_include_confirmed_daily_pivots_references_and_fibonacci(monkeypatch):
    settings = get_settings()
    frame = _hourly_frame()
    cutoff = pd.Timestamp("2024-01-10T12:00:00Z")
    _install_history(monkeypatch, frame, key_level_service, pd.Timedelta(hours=1))

    payload = key_level_service.build_key_levels(
        "BTC/USDT",
        cutoff,
        include_optional_fibonacci=True,
        settings=settings,
    )

    assert payload.utc_day.isoformat() == "2024-01-10"
    assert payload.daily_pivot_status == "complete"
    assert [point.label for point in payload.daily_pivots] == ["P1", "P2"]
    assert payload.daily_pivots[0].pivot_type != payload.daily_pivots[1].pivot_type
    assert all(point.confirmed_at <= payload.as_of for point in payload.daily_pivots)
    assert all(
        point.zone_lower <= point.price <= point.zone_upper
        for point in payload.daily_pivots
    )
    assert any(level.level_id == "previous_week_high" for level in payload.reference_levels)
    assert payload.fibonacci.status == "available"
    assert payload.fibonacci.includes_optional_levels
    assert payload.fibonacci.first_anchor.confirmed_at <= payload.as_of
    assert payload.fibonacci.second_anchor.confirmed_at <= payload.as_of
    assert [level.ratio for level in payload.fibonacci.levels] == [
        0.236,
        0.382,
        0.5,
        0.618,
        0.75,
        0.786,
    ]
    assert all(
        min(payload.fibonacci.first_anchor.price, payload.fibonacci.second_anchor.price)
        <= level.price
        <= max(payload.fibonacci.first_anchor.price, payload.fibonacci.second_anchor.price)
        for level in payload.fibonacci.levels
    )


def test_fibonacci_and_key_levels_respect_as_of_truncation(monkeypatch):
    settings = get_settings()
    full_frame = _hourly_frame(days=18)
    cutoff = pd.Timestamp("2024-01-10T12:00:00Z")
    _install_history(monkeypatch, full_frame, key_level_service, pd.Timedelta(hours=1))
    full_payload = key_level_service.build_key_levels(
        "BTC/USDT",
        cutoff,
        settings=settings,
    )

    truncated_frame = full_frame.loc[
        pd.to_datetime(full_frame["timestamp"], utc=True) + pd.Timedelta(hours=1)
        <= cutoff
    ].copy()
    _install_history(monkeypatch, truncated_frame, key_level_service, pd.Timedelta(hours=1))
    truncated_payload = key_level_service.build_key_levels(
        "BTC/USDT",
        cutoff,
        settings=settings,
    )

    assert full_payload.model_dump(mode="json") == truncated_payload.model_dump(mode="json")


def test_previous_month_levels_report_source_range_and_completeness(monkeypatch):
    settings = get_settings()
    frame = _hourly_frame(days=45)
    cutoff = pd.Timestamp("2024-02-10T12:00:00Z")
    _install_history(monkeypatch, frame, key_level_service, pd.Timedelta(hours=1))

    payload = key_level_service.build_key_levels(
        "BTC/USDT",
        cutoff,
        settings=settings,
    )

    monthly_high = next(
        level
        for level in payload.reference_levels
        if level.level_id == "previous_month_high"
    )
    assert monthly_high.source_complete
    assert monthly_high.source_range_start.isoformat() == "2024-01-01T00:00:00+00:00"
    assert monthly_high.source_range_end.isoformat() == "2024-02-01T00:00:00+00:00"


def test_volume_profile_conserves_volume_and_builds_value_area(monkeypatch):
    settings = get_settings()
    frame = _four_hour_frame()
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=4)
    _install_history(monkeypatch, frame, profile_service, pd.Timedelta(hours=4))

    payload = profile_service.build_volume_profile(
        "BTC/USDT",
        "4h",
        as_of,
        lookback_days=30,
        bin_count=48,
        settings=settings,
    )

    assert payload.source_candle_count == 180
    assert payload.expected_candle_count == 180
    assert payload.missing_candle_count == 0
    assert payload.source_complete
    assert abs(payload.volume_conservation_error) < 1e-8
    assert sum(item.allocated_volume for item in payload.bins) == pytest.approx(
        payload.source_volume
    )
    assert payload.val.price <= payload.poc.price <= payload.vah.price
    area_volume = sum(
        item.allocated_volume
        for item in payload.bins
        if item.price_low >= payload.val.price and item.price_high <= payload.vah.price
    )
    assert area_volume >= payload.source_volume * payload.value_area_fraction
    assert payload.poc.label == "POC"
    assert payload.vah.label == "VAH"
    assert payload.val.label == "VAL"
    assert profile_service.profile_reference_prices(frame.tail(180)) == pytest.approx(
        {"POC": payload.poc.price, "VAH": payload.vah.price, "VAL": payload.val.price}
    )
    assert len(payload.high_volume_nodes) <= 3
    assert len(payload.low_volume_nodes) <= 3


def test_volume_profile_handles_zero_range_bars(monkeypatch):
    settings = get_settings()
    frame = _four_hour_frame(days=7, flat=True)
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=4)
    _install_history(monkeypatch, frame, profile_service, pd.Timedelta(hours=4))

    payload = profile_service.build_volume_profile(
        "BTC/USDT",
        "4h",
        as_of,
        lookback_days=7,
        bin_count=12,
        settings=settings,
    )

    assert payload.source_candle_count == 42
    assert abs(payload.volume_conservation_error) < 1e-8
    assert payload.price_low < 100 < payload.price_high


def test_volume_profile_reports_missing_source_candles(monkeypatch):
    settings = get_settings()
    frame = _four_hour_frame(days=8).drop(index=6).reset_index(drop=True)
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=4)
    _install_history(monkeypatch, frame, profile_service, pd.Timedelta(hours=4))

    payload = profile_service.build_volume_profile(
        "BTC/USDT",
        "4h",
        as_of,
        lookback_days=7,
        bin_count=12,
        settings=settings,
    )

    assert payload.source_candle_count == 41
    assert payload.expected_candle_count == 42
    assert payload.missing_candle_count == 1
    assert not payload.source_complete


def test_daily_volume_profile_uses_daily_candles(monkeypatch):
    settings = get_settings()
    frame = _daily_frame_from_four_hour(_four_hour_frame(days=40))
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(days=1)
    _install_history(monkeypatch, frame, profile_service, pd.Timedelta(days=1))

    payload = profile_service.build_volume_profile(
        "BTC/USDT",
        "1d",
        as_of,
        lookback_days=30,
        bin_count=24,
        settings=settings,
    )

    assert payload.timeframe == "1d"
    assert payload.source_candle_count == 30
    assert payload.expected_candle_count == 30
    assert payload.source_complete
    assert abs(payload.volume_conservation_error) < 1e-8


def test_volume_profile_rejects_unsupported_timeframe(monkeypatch):
    settings = get_settings()
    frame = _four_hour_frame(days=7)
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=4)
    _install_history(monkeypatch, frame, profile_service, pd.Timedelta(hours=4))

    with pytest.raises(ValueError, match="only 4h and 1d"):
        profile_service.build_volume_profile(
            "BTC/USDT",
            "1h",
            as_of,
            lookback_days=7,
            settings=settings,
        )


def test_key_level_routes_serialize_typed_payloads(monkeypatch):
    settings = get_settings()
    hourly = _hourly_frame()
    four_hour = _four_hour_frame()
    cutoff = pd.Timestamp("2024-01-10T12:00:00Z")
    _install_history(monkeypatch, hourly, key_level_service, pd.Timedelta(hours=1))
    _install_history(monkeypatch, four_hour, profile_service, pd.Timedelta(hours=4))
    client = TestClient(create_app(settings))

    key_response = client.get(
        "/levels/key",
        params={"symbol": "BTC/USDT", "t": cutoff.isoformat()},
    )
    profile_response = client.get(
        "/levels/profile",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "4h",
            "t": (pd.Timestamp(four_hour.iloc[-1]["timestamp"]) + pd.Timedelta(hours=4)).isoformat(),
            "lookback_days": 7,
            "bin_count": 12,
        },
    )

    assert key_response.status_code == 200
    assert key_response.json()["fibonacci"]["status"] == "available"
    assert profile_response.status_code == 200
    assert profile_response.json()["timeframe"] == "4h"
