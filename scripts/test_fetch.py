import argparse
import sys
from pathlib import Path

import pandas as pd


BACKEND_PATH = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import get_settings
from app.services.ingestion.fetcher import fetch_ohlcv
from app.services.ingestion.storage import load_raw, save_raw


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Fetch and store recent OHLCV data.")
    parser.add_argument("--symbol", required=True, choices=settings.symbols)
    parser.add_argument("--timeframe", required=True, choices=settings.timeframes)
    args = parser.parse_args()

    start = pd.Timestamp.now(tz="UTC") - pd.Timedelta(days=7)
    fetched = fetch_ohlcv(args.symbol, args.timeframe, since=start)
    save_raw(fetched)
    loaded = load_raw(args.symbol, args.timeframe, start=start)
    if loaded.empty:
        raise RuntimeError("The fetch completed without returning any closed candles.")

    print(f"Rows: {len(loaded)}")
    print(f"First timestamp: {loaded['timestamp'].iloc[0].isoformat()}")
    print(f"Last timestamp: {loaded['timestamp'].iloc[-1].isoformat()}")


if __name__ == "__main__":
    main()
