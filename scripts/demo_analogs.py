import sys
from pathlib import Path

import pandas as pd


PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT / "backend"))

from app.core.config import get_settings
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.analogs.retrieval import find_analogs
from app.services.analogs.uncertainty import summarize
from app.services.analogs.vectors import load_feature_data
from app.services.features.zones import zones_at


def main() -> None:
    settings = get_settings()
    symbol = settings.symbols[0]
    timeframe = settings.primary_timeframe
    features = load_feature_data(symbol, timeframe, settings)
    duration = pd.Timedelta(timeframe_to_timedelta(timeframe))
    timestamps = pd.to_datetime(features["timestamp"], utc=True)
    now = pd.Timestamp.now(tz="UTC")
    closed = timestamps + duration <= now
    if not closed.any():
        raise RuntimeError(f"No closed {timeframe} feature candles are available.")

    latest = features.loc[closed].iloc[-1]
    query_time = pd.Timestamp(latest["timestamp"])
    zones = zones_at(
        symbol,
        timeframe,
        query_time + duration,
        settings,
    )
    analogs = find_analogs(symbol, timeframe, query_time, settings=settings)
    summary = summarize(analogs, settings)

    print(f"Latest closed candle: {query_time.isoformat()}")
    print("Zones (lower, upper, touches, type):")
    for zone in zones:
        print(
            f"{zone['lower']}, {zone['upper']}, "
            f"{zone['touch_count']}, {zone['type']}"
        )
    print(
        f"Analog summary: n={summary['n']}, "
        f"up_share={summary['up_share']}, "
        f"confidence_interval={summary['confidence_interval']}"
    )
    print("Five nearest analog dates:")
    for timestamp in analogs["timestamp"].head(5):
        print(pd.Timestamp(timestamp).isoformat())


if __name__ == "__main__":
    main()
