from types import SimpleNamespace

import pandas as pd
import pytest

from app.services.features.pipeline import _zone_expiry_candles
from app.services.ingestion import update


def _frame(timestamps: list[str], source: str = "binance") -> pd.DataFrame:
    count = len(timestamps)
    return pd.DataFrame(
        {
            "timestamp": pd.to_datetime(timestamps, utc=True),
            "open": [100.0] * count,
            "high": [110.0] * count,
            "low": [90.0] * count,
            "close": [105.0] * count,
            "volume": [10.0] * count,
            "symbol": ["BTC/USDT"] * count,
            "timeframe": ["5m"] * count,
            "source": [source] * count,
        }
    )


def _settings() -> SimpleNamespace:
    return SimpleNamespace(
        symbols=["BTC/USDT"],
        timeframes=["5m"],
        timeframe_start_dates={"5m": "2023-01-01"},
        backfill_start="2021-01-01",
        exchange="binance",
        primary_timeframe="1h",
    )


def test_data_update_resumes_from_configured_start_and_filters_forming_candles(
    monkeypatch,
    tmp_path,
) -> None:
    now = pd.Timestamp("2023-01-01T00:11:00Z")
    fetched = _frame(
        [
            "2023-01-01T00:00:00Z",
            "2023-01-01T00:05:00Z",
            "2023-01-01T00:10:00Z",
        ]
    )
    saved: dict[str, pd.DataFrame] = {}
    feature_save: dict[str, object] = {}
    quality_calls: list[dict] = []
    fetch_arguments: dict[str, object] = {}
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text('{"dataset_version":"2026-12-01"}', encoding="utf-8")

    monkeypatch.setattr(update, "load_raw", lambda *_: _frame([]))
    monkeypatch.setattr(update, "_dataset_source", lambda _: None)

    def fake_fetch(symbol, timeframe, since, until, exchange_id):
        fetch_arguments.update(
            symbol=symbol,
            timeframe=timeframe,
            since=since,
            until=until,
            exchange_id=exchange_id,
        )
        return fetched

    monkeypatch.setattr(update, "fetch_ohlcv", fake_fetch)
    monkeypatch.setattr(
        update,
        "clean",
        lambda frame, timeframe: (frame.copy(), {"invalid": 0}),
    )
    monkeypatch.setattr(update, "compute_features", lambda frame, *_: frame.copy())
    monkeypatch.setattr(update, "save_cleaned", lambda frame: saved.update(cleaned=frame))
    monkeypatch.setattr(
        update,
        "save_derived",
        lambda frame, settings, overwrite: feature_save.update(
            frame=frame, settings=settings, overwrite=overwrite
        ),
    )
    monkeypatch.setattr(update, "save_raw", lambda frame: saved.update(raw=frame))
    monkeypatch.setattr(
        update,
        "write_quality_outputs",
        lambda rows_removed, settings: (
            quality_calls.append(rows_removed),
            manifest_path,
        ),
    )

    summary = update.update_market_data(
        "BTC/USDT",
        "5m",
        now=now,
        settings=_settings(),
    )

    assert fetch_arguments["since"] == pd.Timestamp("2023-01-01T00:00:00Z")
    assert fetch_arguments["exchange_id"] == "binance"
    assert summary.rows_fetched == 2
    assert summary.rows_cleaned == 2
    assert summary.dataset_version == "2026-12-01"
    assert saved["raw"]["timestamp"].tolist() == [
        pd.Timestamp("2023-01-01T00:00:00Z"),
        pd.Timestamp("2023-01-01T00:05:00Z"),
    ]
    assert feature_save["overwrite"] is True
    assert quality_calls == [{("BTC/USDT", "5m"): {"invalid": 0}}]


def test_data_update_resumes_after_last_raw_candle_without_rewriting_it(
    monkeypatch,
    tmp_path,
) -> None:
    previous = _frame(["2023-01-01T00:00:00Z"])
    fetched = _frame(
        [
            "2023-01-01T00:00:00Z",
            "2023-01-01T00:05:00Z",
        ]
    )
    saved_cleaned: list[pd.DataFrame] = []
    saved_raw: list[pd.DataFrame] = []
    starts: list[pd.Timestamp] = []
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text('{"dataset_version":"2026-12-01"}', encoding="utf-8")

    monkeypatch.setattr(update, "load_raw", lambda *_: previous)
    monkeypatch.setattr(update, "_dataset_source", lambda _: "binance")

    def fake_fetch(symbol, timeframe, since, until, exchange_id):
        starts.append(since)
        return fetched

    monkeypatch.setattr(update, "fetch_ohlcv", fake_fetch)
    monkeypatch.setattr(
        update,
        "clean",
        lambda frame, timeframe: (frame.copy(), {"invalid": 0}),
    )
    monkeypatch.setattr(update, "compute_features", lambda frame, *_: frame.copy())
    monkeypatch.setattr(update, "save_cleaned", lambda frame: saved_cleaned.append(frame))
    monkeypatch.setattr(update, "save_derived", lambda *_args, **_kwargs: None)
    monkeypatch.setattr(update, "save_raw", lambda frame: saved_raw.append(frame))
    monkeypatch.setattr(
        update,
        "write_quality_outputs",
        lambda *_: (tmp_path / "report.md", manifest_path),
    )

    summary = update.update_market_data(
        "BTC/USDT",
        "5m",
        now=pd.Timestamp("2023-01-01T00:11:00Z"),
        settings=_settings(),
    )

    assert starts == [pd.Timestamp("2023-01-01T00:05:00Z")]
    assert summary.rows_fetched == 1
    assert saved_cleaned[0]["timestamp"].tolist() == [
        pd.Timestamp("2023-01-01T00:00:00Z"),
        pd.Timestamp("2023-01-01T00:05:00Z"),
    ]
    assert saved_raw[0]["timestamp"].tolist() == [
        pd.Timestamp("2023-01-01T00:05:00Z")
    ]


def test_data_update_refuses_mixed_exchange_sources(monkeypatch) -> None:
    previous = _frame(["2023-01-01T00:00:00Z"], source="bybit")
    monkeypatch.setattr(update, "load_raw", lambda *_: previous)
    monkeypatch.setattr(update, "_dataset_source", lambda _: "binance")

    with pytest.raises(ValueError, match="expected binance"):
        update.update_market_data(
            "BTC/USDT",
            "5m",
            now=pd.Timestamp("2023-01-01T00:10:00Z"),
            settings=_settings(),
        )


def test_failed_feature_rebuild_retries_from_the_same_raw_checkpoint(
    monkeypatch,
    tmp_path,
) -> None:
    now = pd.Timestamp("2023-01-01T00:10:00Z")
    fetched = _frame(["2023-01-01T00:00:00Z"])
    starts: list[pd.Timestamp] = []
    cleaned_writes: list[pd.DataFrame] = []
    raw_writes: list[pd.DataFrame] = []
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text('{"dataset_version":"2026-12-01"}', encoding="utf-8")
    derived_attempts = 0

    monkeypatch.setattr(update, "load_raw", lambda *_: _frame([]))
    monkeypatch.setattr(update, "_dataset_source", lambda _: None)

    def fake_fetch(symbol, timeframe, since, until, exchange_id):
        starts.append(since)
        return fetched

    def fake_save_derived(frame, settings, overwrite):
        nonlocal derived_attempts
        derived_attempts += 1
        if derived_attempts == 1:
            raise RuntimeError("simulated derived partition failure")

    monkeypatch.setattr(update, "fetch_ohlcv", fake_fetch)
    monkeypatch.setattr(
        update,
        "clean",
        lambda frame, timeframe: (frame.copy(), {"invalid": 0}),
    )
    monkeypatch.setattr(update, "compute_features", lambda frame, *_: frame.copy())
    monkeypatch.setattr(update, "save_cleaned", lambda frame: cleaned_writes.append(frame))
    monkeypatch.setattr(update, "save_derived", fake_save_derived)
    monkeypatch.setattr(update, "save_raw", lambda frame: raw_writes.append(frame))
    monkeypatch.setattr(
        update,
        "write_quality_outputs",
        lambda *_: (tmp_path / "report.md", manifest_path),
    )

    with pytest.raises(RuntimeError, match="simulated derived partition failure"):
        update.update_market_data("BTC/USDT", "5m", now=now, settings=_settings())

    summary = update.update_market_data(
        "BTC/USDT",
        "5m",
        now=now,
        settings=_settings(),
    )

    assert starts == [
        pd.Timestamp("2023-01-01T00:00:00Z"),
        pd.Timestamp("2023-01-01T00:00:00Z"),
    ]
    assert len(raw_writes) == 1
    assert len(cleaned_writes) == 2
    assert summary.rows_fetched == 1


def test_data_update_rebuilds_when_raw_partitions_exist_without_features(
    monkeypatch,
    tmp_path,
) -> None:
    settings = _settings()
    settings.paths = SimpleNamespace(
        raw=tmp_path / "raw",
        cleaned=tmp_path / "cleaned",
        derived=tmp_path / "derived",
    )
    raw_partition = settings.paths.raw / "BTCUSDT" / "5m"
    raw_partition.mkdir(parents=True)
    (raw_partition / "2023-01.parquet").touch()
    previous = _frame(["2023-01-01T00:00:00Z"])
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text('{"dataset_version":"2026-12-01"}', encoding="utf-8")
    saved_features: list[pd.DataFrame] = []

    monkeypatch.setattr(update, "load_raw", lambda *_: previous)
    monkeypatch.setattr(update, "_dataset_source", lambda _: "binance")
    monkeypatch.setattr(
        update,
        "fetch_ohlcv",
        lambda *_args, **_kwargs: previous.iloc[0:0],
    )
    monkeypatch.setattr(
        update,
        "clean",
        lambda frame, timeframe: (frame.copy(), {"invalid": 0}),
    )
    monkeypatch.setattr(update, "compute_features", lambda frame, *_: frame.copy())
    monkeypatch.setattr(update, "save_cleaned", lambda *_: None)
    monkeypatch.setattr(
        update,
        "save_derived",
        lambda frame, *_args, **_kwargs: saved_features.append(frame),
    )
    monkeypatch.setattr(update, "save_raw", lambda *_: None)
    monkeypatch.setattr(
        update,
        "write_quality_outputs",
        lambda *_: (tmp_path / "report.md", manifest_path),
    )

    summary = update.update_market_data(
        "BTC/USDT",
        "5m",
        now=pd.Timestamp("2023-01-01T00:04:00Z"),
        settings=settings,
    )

    assert summary.rows_fetched == 0
    assert summary.rebuilt is True
    assert summary.rows_with_features == 1
    assert len(saved_features) == 1


def test_zone_expiry_keeps_the_same_duration_on_five_minute_data() -> None:
    settings = SimpleNamespace(
        primary_timeframe="1h",
        zone_expiry_candles=1000,
    )

    assert _zone_expiry_candles("1h", settings) == 1000
    assert _zone_expiry_candles("5m", settings) == 12000
