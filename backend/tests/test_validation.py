import json
from types import SimpleNamespace

import pandas as pd

from app.services.validation import report as report_module
from app.services.validation.checks import (
    check_duplicate_timestamps,
    check_missing_candles,
    check_negative_volume,
    check_non_monotonic_timestamps,
    check_non_positive_prices,
    check_null_values,
    check_ohlc_consistency,
    run_all_checks,
)
from app.services.validation.cleaner import clean, load_cleaned, save_cleaned
from app.services.validation.report import write_quality_outputs


def _frame(timestamps: list[str]) -> pd.DataFrame:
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
            "timeframe": ["1h"] * count,
            "source": ["test"] * count,
        }
    )


def _problematic_frame() -> pd.DataFrame:
    frame = _frame(
        [
            "2025-01-01T00:00:00Z",
            "2025-01-01T00:00:00Z",
            "2025-01-01T01:00:00Z",
            "2025-01-01T02:00:00Z",
            "2025-01-01T03:00:00Z",
            "2025-01-01T04:00:00Z",
            "2025-01-01T05:00:00Z",
            "2025-01-01T07:00:00Z",
        ]
    )
    frame.loc[1, "close"] = 106
    frame.loc[3, "high"] = 99
    frame.loc[4, ["open", "low"]] = 0
    frame.loc[5, "volume"] = -1
    frame.loc[6, "source"] = None
    return frame


def test_checks_catch_each_data_quality_problem() -> None:
    frame = _problematic_frame()

    assert check_duplicate_timestamps(frame)["count"] == 2
    assert check_missing_candles(frame, "1h")["count"] == 1
    assert check_missing_candles(frame, "1h")["samples"][0]["missing_candles"] == 1
    assert check_ohlc_consistency(frame)["count"] == 1
    assert check_non_positive_prices(frame)["count"] == 1
    assert check_negative_volume(frame)["count"] == 1
    assert check_null_values(frame)["count"] == 1

    unsorted = _frame(["2025-01-01T01:00:00Z", "2025-01-01T00:00:00Z"])
    assert check_non_monotonic_timestamps(unsorted)["count"] == 1


def test_five_minute_gaps_are_flagged_without_filling() -> None:
    frame = _frame(
        [
            "2025-01-01T00:00:00Z",
            "2025-01-01T00:10:00Z",
        ]
    )
    frame["timeframe"] = "5m"

    result = check_missing_candles(frame, "5m")

    assert result["count"] == 1
    assert result["samples"][0]["missing_candles"] == 1


def test_clean_removes_invalid_rows_and_flags_gaps_without_filling() -> None:
    cleaned, removed = clean(_problematic_frame(), "1h")

    assert removed == {
        "duplicate_timestamps": 1,
        "null_values": 1,
        "ohlc_inconsistency": 1,
        "non_positive_prices": 1,
        "negative_volume": 1,
        "gaps_flagged": 1,
    }
    assert len(cleaned) == 3
    assert cleaned["timestamp"].tolist() == [
        pd.Timestamp("2025-01-01T00:00:00Z"),
        pd.Timestamp("2025-01-01T01:00:00Z"),
        pd.Timestamp("2025-01-01T07:00:00Z"),
    ]
    assert cleaned.loc[0, "close"] == 105
    assert not cleaned["timestamp"].duplicated().any()


def test_clean_data_passes_all_checks() -> None:
    cleaned, _ = clean(
        _frame(
            [
                "2025-01-01T00:00:00Z",
                "2025-01-01T01:00:00Z",
                "2025-01-01T02:00:00Z",
            ]
        ),
        "1h",
    )

    assert all(result["passed"] for result in run_all_checks(cleaned, "1h"))


def test_cleaned_data_partition_round_trip_and_range(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.validation.cleaner.get_settings",
        lambda: SimpleNamespace(paths=SimpleNamespace(cleaned=tmp_path)),
    )
    frame = _frame(
        [
            "2025-01-31T23:00:00Z",
            "2025-02-01T00:00:00Z",
        ]
    )

    save_cleaned(frame)
    loaded = load_cleaned(
        "BTC/USDT",
        "1h",
        start="2025-02-01T00:00:00Z",
        end="2025-02-01T00:00:00Z",
    )

    assert len(loaded) == 1
    assert loaded["timestamp"].iloc[0] == pd.Timestamp("2025-02-01T00:00:00Z")


def test_quality_report_and_manifest_include_gap_and_file_hash(
    tmp_path, monkeypatch
) -> None:
    frame = _frame(
        [
            "2025-01-01T00:00:00Z",
            "2025-01-01T01:00:00Z",
            "2025-01-01T03:00:00Z",
        ]
    )
    cleaned_root = tmp_path / "data" / "cleaned"
    parquet_path = cleaned_root / "BTCUSDT" / "1h" / "2025-01.parquet"
    parquet_path.parent.mkdir(parents=True)
    frame.to_parquet(parquet_path, index=False)
    settings = SimpleNamespace(
        symbols=["BTC/USDT"],
        timeframes=["1h"],
        project_root=tmp_path,
        paths=SimpleNamespace(cleaned=cleaned_root),
    )
    monkeypatch.setattr("app.services.validation.report.load_raw", lambda *_: frame)
    monkeypatch.setattr(
        "app.services.validation.report.load_cleaned", lambda *_: frame
    )
    atomic_writes = []
    original_atomic_write = report_module._write_text_atomically

    def record_atomic_write(path, content):
        atomic_writes.append(path)
        original_atomic_write(path, content)

    monkeypatch.setattr(
        report_module,
        "_write_text_atomically",
        record_atomic_write,
    )

    report_path, manifest_path = write_quality_outputs({}, settings)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    report_text = report_path.read_text(encoding="utf-8")

    assert "Expected rows" in report_text
    assert "| 4 | 1 | 1 |" in report_text
    assert manifest["source_exchange"] == "test"
    assert manifest["files"][0]["row_count"] == 3
    assert len(manifest["files"][0]["sha256"]) == 64
    assert manifest_path in atomic_writes
