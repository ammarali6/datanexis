import argparse
import sys
from pathlib import Path

import pandas as pd


BACKEND_PATH = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import get_settings
from app.core.logging import get_logger
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.ingestion.fetcher import fetch_ohlcv
from app.services.ingestion.storage import load_raw, save_raw


logger = get_logger(__name__)


def _existing_sources() -> set[str]:
    settings = get_settings()
    sources: set[str] = set()
    for symbol in settings.symbols:
        for timeframe in settings.timeframes:
            partition = settings.paths.raw / symbol.replace("/", "") / timeframe
            for path in partition.glob("*.parquet"):
                source_column = pd.read_parquet(path, columns=["source"])["source"]
                sources.update(source_column.dropna().astype(str).unique())
    return sources


def _format_date_range(data: pd.DataFrame) -> str:
    if data.empty:
        return "no new rows"
    return (
        f"{data['timestamp'].min().isoformat()} to "
        f"{data['timestamp'].max().isoformat()}"
    )


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Backfill configured OHLCV data.")
    parser.add_argument(
        "--symbols",
        nargs="+",
        choices=settings.symbols,
        default=settings.symbols,
        help="Symbols to process; defaults to every configured symbol.",
    )
    parser.add_argument(
        "--timeframes",
        nargs="+",
        choices=settings.timeframes,
        default=settings.timeframes,
        help="Timeframes to process; defaults to every configured timeframe.",
    )
    args = parser.parse_args()

    configured_exchanges = list(
        dict.fromkeys([settings.exchange, *settings.exchange_fallbacks])
    )
    existing_sources = _existing_sources()
    if len(existing_sources) > 1:
        message = (
            "Existing raw data uses multiple exchanges (%s). Raw history is "
            "immutable, so the dataset cannot be made single-exchange safely."
        )
        logger.error(message, ", ".join(sorted(existing_sources)))
        raise RuntimeError(message % ", ".join(sorted(existing_sources)))

    selected_exchange = next(iter(existing_sources), None)
    if selected_exchange is not None:
        logger.info("Using existing dataset exchange: %s", selected_exchange)

    now = pd.Timestamp.now(tz="UTC")
    summaries: list[dict[str, str | int]] = []

    for symbol in args.symbols:
        for timeframe in args.timeframes:
            status = "ok"
            rows_fetched = 0
            date_range = "no new rows"
            exchange_used = selected_exchange or "unselected"
            try:
                previous = load_raw(symbol, timeframe)
                if not previous.empty:
                    prior_sources = set(previous["source"].dropna().astype(str))
                    if (
                        selected_exchange is not None
                        and prior_sources != {selected_exchange}
                    ):
                        raise ValueError(
                            f"Existing {symbol} {timeframe} raw data has sources "
                            f"{sorted(prior_sources)}, expected {selected_exchange}"
                        )
                    if selected_exchange is None and prior_sources:
                        selected_exchange = next(iter(prior_sources))
                        exchange_used = selected_exchange
                        logger.info(
                            "Selected existing exchange %s from %s %s",
                            selected_exchange,
                            symbol,
                            timeframe,
                        )
                    start = (
                        previous["timestamp"].max()
                        + timeframe_to_timedelta(timeframe)
                    )
                else:
                    start = pd.Timestamp(
                        settings.timeframe_start_dates.get(
                            timeframe,
                            settings.backfill_start,
                        ),
                        tz="UTC",
                    )

                if start >= now:
                    fetched = pd.DataFrame(columns=previous.columns)
                else:
                    if selected_exchange is not None:
                        fetched = fetch_ohlcv(
                            symbol,
                            timeframe,
                            since=start,
                            until=now,
                            exchange_id=selected_exchange,
                        )
                    else:
                        last_error: Exception | None = None
                        fetched = None
                        for exchange_id in configured_exchanges:
                            try:
                                fetched = fetch_ohlcv(
                                    symbol,
                                    timeframe,
                                    since=start,
                                    until=now,
                                    exchange_id=exchange_id,
                                )
                                selected_exchange = exchange_id
                                exchange_used = exchange_id
                                logger.info(
                                    "Selected exchange %s for the whole dataset",
                                    exchange_id,
                                )
                                break
                            except Exception as error:
                                last_error = error
                                logger.warning(
                                    "Exchange %s failed for %s %s: %s",
                                    exchange_id,
                                    symbol,
                                    timeframe,
                                    error,
                                )
                        if fetched is None:
                            raise RuntimeError(
                                f"No configured exchange worked for {symbol} "
                                f"{timeframe}"
                            ) from last_error

                if not fetched.empty:
                    exchange_used = str(fetched["source"].iloc[0])
                    if set(fetched["source"].astype(str)) != {exchange_used}:
                        raise ValueError(
                            "Fetcher returned rows from more than one exchange"
                        )
                    if selected_exchange is None:
                        selected_exchange = exchange_used
                    if exchange_used != selected_exchange:
                        raise ValueError(
                            f"Fetched source {exchange_used} differs from pinned "
                            f"dataset source {selected_exchange}"
                        )
                    save_raw(fetched)
                    rows_fetched = len(fetched)
                    date_range = _format_date_range(fetched)

                logger.info(
                    "%s %s: fetched %s rows (%s) from %s",
                    symbol,
                    timeframe,
                    rows_fetched,
                    date_range,
                    exchange_used,
                )
            except Exception as error:
                status = "error"
                logger.exception("Backfill failed for %s %s", symbol, timeframe)
                date_range = str(error)

            summaries.append(
                {
                    "symbol": symbol,
                    "timeframe": timeframe,
                    "exchange": exchange_used,
                    "rows_fetched": rows_fetched,
                    "date_range": date_range,
                    "status": status,
                }
            )

    columns = ["symbol", "timeframe", "exchange", "rows_fetched", "date_range", "status"]
    summary = pd.DataFrame(summaries, columns=columns)
    print(summary.to_string(index=False))


if __name__ == "__main__":
    main()
