import sys
from pathlib import Path


BACKEND_PATH = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import get_settings
from app.core.logging import get_logger
from app.services.ingestion.storage import load_raw
from app.services.validation.cleaner import clean, save_cleaned
from app.services.validation.report import write_quality_outputs


logger = get_logger(__name__)


def main() -> None:
    settings = get_settings()
    rows_removed: dict[tuple[str, str], dict[str, int]] = {}

    for symbol in settings.symbols:
        for timeframe in settings.timeframes:
            raw = load_raw(symbol, timeframe)
            cleaned, removed = clean(raw, timeframe)
            save_cleaned(cleaned)
            rows_removed[(symbol, timeframe)] = removed
            logger.info(
                "%s %s: %s raw rows, %s cleaned rows, removed %s",
                symbol,
                timeframe,
                len(raw),
                len(cleaned),
                removed,
            )

    report_path, manifest_path = write_quality_outputs(rows_removed, settings)
    logger.info("Wrote quality report: %s", report_path)
    logger.info("Wrote dataset manifest: %s", manifest_path)


if __name__ == "__main__":
    main()
