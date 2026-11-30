import argparse
import sys
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_PATH = PROJECT_ROOT / "backend"
sys.path.insert(0, str(PROJECT_ROOT))
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import get_settings
from app.core.logging import get_logger
from ml.training import train_validation_suite


logger = get_logger(__name__)


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(
        description=(
            "Train only on the train split and report validation results. "
            "The locked test split is not loaded by this script."
        )
    )
    parser.add_argument(
        "--symbols",
        nargs="+",
        choices=settings.symbols,
        default=settings.symbols,
        help="Symbols to process; defaults to every configured symbol.",
    )
    parser.add_argument(
        "--train",
        action="store_true",
        help="Explicitly start model training; omitted by default.",
    )
    parser.add_argument(
        "--with-gru",
        action="store_true",
        help="Also train the GRU; requires a verified CUDA-enabled lab GPU.",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Replace existing local model and validation-result files.",
    )
    args = parser.parse_args()

    if args.with_gru and not args.train:
        parser.error("--with-gru requires --train.")
    if not args.train:
        parser.print_help()
        print("\nTraining was not started. Pass --train to begin.")
        return

    for symbol in args.symbols:
        results = train_validation_suite(
            symbol,
            settings=settings,
            include_gru=args.with_gru,
            overwrite=args.overwrite,
        )
        logger.info(
            "Completed train/validation comparison for %s: %s train rows, "
            "%s validation rows",
            symbol,
            results["train_rows"],
            results["validation_rows"],
        )
        logger.info(
            "Validation score file: ml/results/validation_scores_%s.json",
            symbol.replace("/", ""),
        )


if __name__ == "__main__":
    main()
