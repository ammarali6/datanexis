from types import SimpleNamespace

import pandas as pd
import pytest

from app.schemas.ohlcv import OHLCV_COLUMNS, enforce_schema
from app.services.ingestion import fetcher, storage


def _raw_frame(timestamps: list[int]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": [100] * len(timestamps),
            "high": [105] * len(timestamps),
            "low": [95] * len(timestamps),
            "close": [102] * len(timestamps),
            "volume": [10] * len(timestamps),
            "symbol": ["BTC/USDT"] * len(timestamps),
            "timeframe": ["1h"] * len(timestamps),
            "source": ["test"] * len(timestamps),
        }
    )


def test_enforce_schema_converts_types_and_orders_columns() -> None:
    frame = enforce_schema(_raw_frame([1_735_689_600_000]))

    assert frame.columns.tolist() == OHLCV_COLUMNS
    assert isinstance(frame["timestamp"].dtype, pd.DatetimeTZDtype)
    assert str(frame["timestamp"].dt.tz) == "UTC"
    assert frame[["open", "high", "low", "close", "volume"]].dtypes.eq(
        "float64"
    ).all()
    assert all(
        isinstance(frame[column].dtype, pd.StringDtype)
        for column in ("symbol", "timeframe", "source")
    )


def test_fetch_ohlcv_paginates_mocked_pages(monkeypatch) -> None:
    first_timestamp = 1_609_459_200_000
    page_one = [
        [first_timestamp, 100, 105, 95, 102, 10],
        [first_timestamp + 3_600_000, 102, 106, 98, 104, 11],
    ]
    page_two = [[first_timestamp + 7_200_000, 104, 108, 101, 107, 12]]

    class MockExchange:
        def __init__(self) -> None:
            self.pages = [page_one, page_two]
            self.since_values: list[int] = []

        def fetch_ohlcv(self, symbol, timeframe, since, limit):
            self.since_values.append(since)
            return self.pages.pop(0)

    mock_exchange = MockExchange()
    monkeypatch.setattr(fetcher, "PAGE_LIMIT", 2)
    monkeypatch.setattr(
        fetcher,
        "get_settings",
        lambda: SimpleNamespace(exchange="mock", exchange_fallbacks=[]),
    )
    monkeypatch.setattr(
        fetcher.ccxt,
        "mock",
        lambda options: mock_exchange,
        raising=False,
    )

    result = fetcher.fetch_ohlcv("BTC/USDT", "1h", first_timestamp)

    assert len(result) == 3
    assert mock_exchange.since_values == [
        first_timestamp,
        first_timestamp + 2 * 3_600_000,
    ]
    assert result["source"].tolist() == ["mock", "mock", "mock"]


def test_explicit_exchange_id_does_not_use_fallbacks(monkeypatch) -> None:
    fallback_called = False

    class UnavailableExchange:
        def fetch_ohlcv(self, symbol, timeframe, since, limit):
            raise fetcher.ccxt.NetworkError("exchange unavailable")

    def fallback_factory(options):
        nonlocal fallback_called
        fallback_called = True
        return UnavailableExchange()

    monkeypatch.setattr(fetcher, "MAX_RETRIES", 0)
    monkeypatch.setattr(
        fetcher,
        "get_settings",
        lambda: SimpleNamespace(
            exchange="configured",
            exchange_fallbacks=["fallback"],
        ),
    )
    monkeypatch.setattr(
        fetcher.ccxt,
        "primary",
        lambda options: UnavailableExchange(),
        raising=False,
    )
    monkeypatch.setattr(
        fetcher.ccxt,
        "fallback",
        fallback_factory,
        raising=False,
    )

    with pytest.raises(fetcher.ccxt.NetworkError):
        fetcher.fetch_ohlcv(
            "BTC/USDT",
            "1h",
            1_609_459_200_000,
            exchange_id="primary",
        )

    assert not fallback_called


def test_drop_unfinished_candle_removes_open_candle() -> None:
    frame = _raw_frame(
        [
            int(pd.Timestamp("2025-01-01T09:00:00Z").timestamp() * 1000),
            int(pd.Timestamp("2025-01-01T10:00:00Z").timestamp() * 1000),
        ]
    )

    result = fetcher.drop_unfinished_candle(
        frame,
        "1h",
        now=pd.Timestamp("2025-01-01T10:30:00Z"),
    )

    assert result["timestamp"].tolist() == [pd.Timestamp("2025-01-01T09:00:00Z")]


def test_save_and_load_raw_round_trip_and_deduplicate(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(
        storage,
        "get_settings",
        lambda: SimpleNamespace(paths=SimpleNamespace(raw=tmp_path)),
    )
    timestamps = [
        int(pd.Timestamp("2025-01-01T00:00:00Z").timestamp() * 1000),
        int(pd.Timestamp("2025-01-01T01:00:00Z").timestamp() * 1000),
    ]
    frame = enforce_schema(_raw_frame(timestamps))

    storage.save_raw(frame)
    overlapping = frame.iloc[[0]].copy()
    overlapping.loc[:, "close"] = 999
    storage.save_raw(overlapping)
    loaded = storage.load_raw("BTC/USDT", "1h")

    pd.testing.assert_frame_equal(loaded, frame)
    assert loaded["timestamp"].is_unique
