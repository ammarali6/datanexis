import json

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
from app.services.statistics import build_daily_statistics


def _settings_and_rows(tmp_path, *, day_count=55, missing_day=None, version="stats-test"):
    settings = get_settings()
    paths = settings.paths.model_copy(
        update={
            "raw": tmp_path / "raw",
            "cleaned": tmp_path / "cleaned",
            "derived": tmp_path / "derived",
            "models": tmp_path / "models",
        }
    )
    settings = settings.model_copy(update={"paths": paths})

    rows = []
    first_day = pd.Timestamp("2024-01-01", tz="UTC")
    for day_number in range(day_count):
        day_start = first_day + pd.Timedelta(days=day_number)
        daily_open = 100.0 + day_number * 0.05
        for hour in range(24):
            if missing_day == day_number and hour == 10:
                continue
            timestamp = day_start + pd.Timedelta(hours=hour)
            open_price = daily_open + (hour % 4) * 0.01
            close_price = daily_open + (0.1 if day_number % 2 == 0 else -0.1)
            if hour == 23:
                close_price = daily_open + (
                    0.0 if day_number % 10 == 0 else (0.3 if day_number % 2 == 0 else -0.3)
                )
            high = max(open_price, close_price) + 0.05
            low = min(open_price, close_price) - 0.05
            if hour == (day_number + 3) % 24:
                high = daily_open + 2.0
            if hour == (day_number + 7) % 24:
                low = daily_open - 1.5
            rows.append(
                {
                    "timestamp": timestamp,
                    "open": open_price,
                    "high": max(high, open_price, close_price),
                    "low": min(low, open_price, close_price),
                    "close": close_price,
                    "volume": 10.0,
                    "symbol": "BTC/USDT",
                    "timeframe": "1h",
                    "source": "synthetic",
                }
            )

    frame = pd.DataFrame(rows)
    partition = settings.paths.cleaned / "BTCUSDT" / "1h"
    partition.mkdir(parents=True)
    frame["month"] = pd.to_datetime(frame["timestamp"], utc=True).dt.strftime("%Y-%m")
    for month, monthly in frame.groupby("month", sort=True):
        monthly.drop(columns="month").to_parquet(
            partition / f"{month}.parquet",
            index=False,
        )
    settings.paths.cleaned.joinpath("manifest.json").write_text(
        json.dumps({"dataset_version": version}),
        encoding="utf-8",
    )
    return settings, frame.drop(columns="month").reset_index(drop=True)


def test_daily_statistics_endpoint_reports_utc_buckets_and_wilson_intervals(tmp_path):
    settings, frame = _settings_and_rows(tmp_path)
    client = TestClient(create_app(settings))
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=1)

    response = client.get(
        "/statistics/daily",
        params={
            "symbol": "BTC/USDT",
            "t": as_of.isoformat(),
            "target_atr": 0.25,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["dataset_version"] == "stats-test"
    assert payload["sample_count"] == 41
    assert payload["status"] == "ok"
    assert payload["bullish_close"]["status"] == "ok"
    assert payload["bullish_close"]["ci_low"] < payload["bullish_close"]["rate"]
    assert payload["bullish_close"]["rate"] < payload["bullish_close"]["ci_high"]
    assert len(payload["weekday"]) == 7
    assert len(payload["month"]) == 12
    assert len(payload["time_of_high_utc"]) == 24
    assert sum(item["occurrence"]["events"] for item in payload["time_of_high_utc"]) == 41
    assert sum(item["daily_high"]["events"] for item in payload["sessions"]) == 41
    assert payload["target_time"]["upper"]["hit_rate"]["events"] == 41
    assert payload["target_time"]["lower"]["hit_rate"]["events"] == 41
    assert payload["multiple_comparison_warning"]


def test_small_sample_withholds_rate_and_interval(tmp_path):
    settings, frame = _settings_and_rows(tmp_path, day_count=20)
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=1)

    payload = build_daily_statistics(
        "BTC/USDT",
        as_of,
        target_atr=0.25,
        settings=settings,
    )

    assert payload.sample_count == 6
    assert payload.status == "insufficient_evidence"
    assert payload.bullish_close.n == 6
    assert payload.bullish_close.rate is None
    assert payload.bullish_close.ci_low is None
    assert payload.open_range_distance.high_atr_median is None


def test_incomplete_day_is_excluded_and_resets_atr_warmup(tmp_path):
    settings, frame = _settings_and_rows(tmp_path, missing_day=20)
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=1)

    payload = build_daily_statistics(
        "BTC/USDT",
        as_of,
        target_atr=0.25,
        settings=settings,
    )

    assert payload.excluded_incomplete_days == 1
    assert payload.sample_count < 41


def test_volatility_filter_and_invalid_bounds(tmp_path):
    settings, frame = _settings_and_rows(tmp_path)
    as_of = pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(hours=1)
    client = TestClient(create_app(settings))

    filtered = client.get(
        "/statistics/daily",
        params={
            "symbol": "BTC/USDT",
            "t": as_of.isoformat(),
            "min_volatility_pct": 3.0,
            "max_volatility_pct": 4.0,
        },
    )
    invalid = client.get(
        "/statistics/daily",
        params={
            "symbol": "BTC/USDT",
            "min_volatility_pct": 4.0,
            "max_volatility_pct": 3.0,
        },
    )

    assert filtered.status_code == 200
    assert filtered.json()["sample_count"] == 41
    assert filtered.json()["min_volatility_pct"] == 3.0
    assert invalid.status_code == 422


def test_as_of_truncation_is_unchanged_when_later_rows_exist(tmp_path):
    all_settings, _ = _settings_and_rows(tmp_path / "all", day_count=55)
    truncated_settings, _ = _settings_and_rows(
        tmp_path / "truncated",
        day_count=35,
    )
    cutoff = pd.Timestamp("2024-02-05", tz="UTC")

    all_payload = build_daily_statistics(
        "BTC/USDT",
        cutoff,
        target_atr=0.25,
        settings=all_settings,
    )
    truncated_payload = build_daily_statistics(
        "BTC/USDT",
        cutoff,
        target_atr=0.25,
        settings=truncated_settings,
    )

    assert all_payload.model_dump(mode="json") == truncated_payload.model_dump(mode="json")
    assert all_payload.data_end.isoformat() == "2024-02-04"


def test_statistics_never_open_month_partitions_after_validation_end(tmp_path):
    settings, _ = _settings_and_rows(tmp_path)
    later_partition = settings.paths.cleaned / "BTCUSDT" / "1h" / "2025-07.parquet"
    later_partition.write_bytes(b"locked test sentinel; must not be read")

    payload = build_daily_statistics(
        "BTC/USDT",
        pd.Timestamp("2026-01-01", tz="UTC"),
        target_atr=0.25,
        settings=settings,
    )

    assert payload.data_end.isoformat() == "2024-02-24"


def test_statistics_reject_future_as_of_and_unknown_symbol(tmp_path):
    settings, _ = _settings_and_rows(tmp_path)

    with pytest.raises(ValueError, match="future"):
        build_daily_statistics(
            "BTC/USDT",
            pd.Timestamp.now(tz="UTC") + pd.Timedelta(days=1),
            settings=settings,
        )
    with pytest.raises(ValueError, match="Unknown symbol"):
        build_daily_statistics("XRP/USDT", settings=settings)
