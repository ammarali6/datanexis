import time
from datetime import datetime

import ccxt
import pandas as pd

from app.core.config import get_settings
from app.core.logging import get_logger
from app.schemas.ohlcv import OHLCV_COLUMNS, enforce_schema, timeframe_to_timedelta


PAGE_LIMIT = 1000
MAX_RETRIES = 3
BASE_BACKOFF_SECONDS = 1

logger = get_logger(__name__)


def _to_epoch_milliseconds(value: datetime | int | float | str) -> int:
    if isinstance(value, (int, float)):
        return int(value)

    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        timestamp = timestamp.tz_localize("UTC")
    else:
        timestamp = timestamp.tz_convert("UTC")
    return int(timestamp.timestamp() * 1000)


def _is_exchange_unavailable(error: Exception) -> bool:
    return isinstance(error, (ccxt.NetworkError, ccxt.PermissionDenied))


def _fetch_from_exchange(
    exchange_id: str,
    symbol: str,
    timeframe: str,
    since_ms: int,
    until_ms: int | None,
) -> list[list[float]]:
    exchange_class = getattr(ccxt, exchange_id, None)
    if exchange_class is None:
        raise ValueError(f"Unknown CCXT exchange: {exchange_id}")

    exchange = exchange_class({"enableRateLimit": True})
    timeframe_ms = int(timeframe_to_timedelta(timeframe).total_seconds() * 1000)
    next_since = since_ms
    candles: list[list[float]] = []

    while True:
        for attempt in range(MAX_RETRIES + 1):
            try:
                page = exchange.fetch_ohlcv(
                    symbol,
                    timeframe,
                    since=next_since,
                    limit=PAGE_LIMIT,
                )
                break
            except Exception as error:
                if attempt == MAX_RETRIES:
                    logger.error(
                        "Exchange %s failed after %s retries: %s",
                        exchange_id,
                        MAX_RETRIES,
                        error,
                    )
                    raise
                delay = BASE_BACKOFF_SECONDS * (2**attempt)
                logger.warning(
                    "Exchange %s request failed (%s); retrying in %s seconds",
                    exchange_id,
                    error,
                    delay,
                )
                time.sleep(delay)

        if not page:
            logger.info("Exchange %s returned no more candles", exchange_id)
            break

        page = sorted(page, key=lambda candle: candle[0])
        candles.extend(
            candle
            for candle in page
            if candle[0] >= since_ms
            and (until_ms is None or candle[0] <= until_ms)
        )
        last_timestamp = int(page[-1][0])
        logger.info(
            "Fetched %s candles from %s for %s %s",
            len(page),
            exchange_id,
            symbol,
            timeframe,
        )

        if until_ms is not None and last_timestamp >= until_ms:
            break
        if len(page) < PAGE_LIMIT:
            break

        following_since = last_timestamp + timeframe_ms
        if following_since <= next_since:
            logger.warning(
                "Stopping %s pagination because timestamps did not advance",
                exchange_id,
            )
            break
        next_since = following_since

    return candles


def drop_unfinished_candle(
    df: pd.DataFrame,
    timeframe: str,
    now: datetime | pd.Timestamp | None = None,
) -> pd.DataFrame:
    result = enforce_schema(df)
    current_time = pd.Timestamp.now(tz="UTC") if now is None else pd.Timestamp(now)
    if current_time.tzinfo is None:
        current_time = current_time.tz_localize("UTC")
    else:
        current_time = current_time.tz_convert("UTC")

    close_times = result["timestamp"] + timeframe_to_timedelta(timeframe)
    return result.loc[close_times <= current_time].reset_index(drop=True)


def fetch_ohlcv(
    symbol: str,
    timeframe: str,
    since: datetime | int | float | str,
    until: datetime | int | float | str | None = None,
    exchange_id: str | None = None,
) -> pd.DataFrame:
    settings = get_settings()
    primary_exchange = exchange_id or settings.exchange
    exchange_ids = (
        [primary_exchange]
        if exchange_id is not None
        else list(dict.fromkeys([primary_exchange, *settings.exchange_fallbacks]))
    )
    since_ms = _to_epoch_milliseconds(since)
    until_ms = None if until is None else _to_epoch_milliseconds(until)

    for index, current_exchange in enumerate(exchange_ids):
        try:
            candles = _fetch_from_exchange(
                current_exchange,
                symbol,
                timeframe,
                since_ms,
                until_ms,
            )
            records = [
                {
                    "timestamp": candle[0],
                    "open": candle[1],
                    "high": candle[2],
                    "low": candle[3],
                    "close": candle[4],
                    "volume": candle[5],
                    "symbol": symbol,
                    "timeframe": timeframe,
                    "source": current_exchange,
                }
                for candle in candles
            ]
            result = enforce_schema(pd.DataFrame(records, columns=OHLCV_COLUMNS))
            return drop_unfinished_candle(result, timeframe)
        except Exception as error:
            if not _is_exchange_unavailable(error):
                raise

            if index + 1 < len(exchange_ids):
                logger.warning(
                    "Exchange %s is blocked or unavailable; trying fallback %s: %s",
                    current_exchange,
                    exchange_ids[index + 1],
                    error,
                )
                continue

            logger.error(
                "Exchange %s and all configured fallbacks are unavailable: %s",
                current_exchange,
                error,
            )
            raise

    raise RuntimeError("No exchange was available to fetch OHLCV data")
