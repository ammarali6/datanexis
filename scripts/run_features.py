import argparse
import sys
from pathlib import Path


BACKEND_PATH = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import get_settings
from app.core.logging import get_logger
from app.services.features.pipeline import build_features


logger = get_logger(__name__)


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Build configured feature datasets.")
    parser.add_argument(
        "--timeframes",
        nargs="+",
        choices=settings.timeframes,
        default=settings.timeframes,
        help="Timeframes to process; defaults to every configured timeframe.",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Replace existing derived feature partitions.",
    )
    args = parser.parse_args()

    for symbol in settings.symbols:
        for timeframe in args.timeframes:
            try:
                features = build_features(
                    symbol,
                    timeframe,
                    settings,
                    overwrite=args.overwrite,
                )
                logger.info(
                    "%s %s complete: %s rows x %s columns",
                    symbol,
                    timeframe,
                    len(features),
                    len(features.columns),
                )
            except Exception:
                logger.exception("Feature build failed for %s %s", symbol, timeframe)
                raise


if __name__ == "__main__":
    main()
