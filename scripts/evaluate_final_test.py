import argparse
import json
import sys
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_PATH = PROJECT_ROOT / "backend"
sys.path.insert(0, str(PROJECT_ROOT))
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import get_settings
from app.core.logging import get_logger
from ml.final_evaluation import evaluate_final_test, preflight_final_test


logger = get_logger(__name__)


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(
        description=(
            "Run the one-time final holdout evaluation. This does not train or "
            "tune models and refuses to run a second time."
        )
    )
    parser.add_argument(
        "--symbols",
        nargs="+",
        choices=settings.symbols,
        default=settings.symbols,
        help="Symbols to evaluate; defaults to all configured symbols.",
    )
    parser.add_argument(
        "--preflight",
        action="store_true",
        help=(
            "Check models, pre-test data and test partition files without "
            "reading test data or running the final evaluation."
        ),
    )
    args = parser.parse_args()
    if args.preflight:
        print(json.dumps(preflight_final_test(args.symbols, settings), indent=2))
        return
    result = evaluate_final_test(args.symbols, settings)
    for symbol, symbol_result in result["results"].items():
        logger.info(
            "Final evaluation completed for %s: %s test rows. "
            "Report: ml/results/final_test_scores.json",
            symbol,
            symbol_result["test_rows"],
        )


if __name__ == "__main__":
    main()
