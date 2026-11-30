import hashlib
import json
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.ingestion.storage import load_raw
from app.services.validation.checks import run_all_checks
from app.services.validation.cleaner import clean, load_cleaned


def _expected_rows(data: pd.DataFrame, timeframe: str) -> int:
    if data.empty:
        return 0
    interval = pd.Timedelta(timeframe_to_timedelta(timeframe))
    span = data["timestamp"].max() - data["timestamp"].min()
    return int(span // interval) + 1


def _markdown_value(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", " ")


def _write_text_atomically(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w",
        encoding="utf-8",
        dir=path.parent,
        prefix=f".{path.name}.",
        suffix=".tmp",
        delete=False,
    ) as temporary_file:
        temporary_path = Path(temporary_file.name)
        temporary_file.write(content)
    try:
        temporary_path.replace(path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def _manifest(cleaned_root: Path) -> dict[str, Any]:
    sources: set[str] = set()
    files: list[dict[str, Any]] = []
    for path in sorted(cleaned_root.rglob("*.parquet")):
        frame = pd.read_parquet(path)
        sources.update(frame["source"].dropna().astype(str).unique())
        digest = hashlib.sha256()
        with path.open("rb") as parquet_file:
            for chunk in iter(lambda: parquet_file.read(1024 * 1024), b""):
                digest.update(chunk)
        files.append(
            {
                "path": path.relative_to(cleaned_root).as_posix(),
                "row_count": len(frame),
                "sha256": digest.hexdigest(),
            }
        )

    ordered_sources = sorted(sources)
    source_exchange: str | list[str] | None
    if len(ordered_sources) == 1:
        source_exchange = ordered_sources[0]
    elif ordered_sources:
        source_exchange = ordered_sources
    else:
        source_exchange = None

    return {
        "dataset_version": datetime.now(timezone.utc).date().isoformat(),
        "source_exchange": source_exchange,
        "files": files,
    }


def write_quality_outputs(
    rows_removed: dict[tuple[str, str], dict[str, int]],
    settings: Settings | None = None,
) -> tuple[Path, Path]:
    settings = settings or get_settings()
    report_rows: list[dict[str, Any]] = []
    for symbol in settings.symbols:
        for timeframe in settings.timeframes:
            raw = load_raw(symbol, timeframe)
            cleaned = load_cleaned(symbol, timeframe)
            checks = run_all_checks(raw, timeframe)
            gap_check = next(
                result for result in checks if result["name"] == "missing_candles"
            )
            timestamps = (
                raw["timestamp"].dropna().drop_duplicates().sort_values()
            )
            interval = pd.Timedelta(timeframe_to_timedelta(timeframe))
            missing_counts = (
                timestamps.diff().dropna().floordiv(interval).sub(1).clip(lower=0)
            )
            largest_gap = (
                int(missing_counts.max()) if not missing_counts.empty else 0
            )
            sources = sorted(set(raw["source"].dropna().astype(str)))
            removed = rows_removed.get((symbol, timeframe))
            if removed is None:
                _, removed = clean(raw, timeframe)

            if raw.empty:
                date_range = "No raw data"
            else:
                date_range = (
                    f"{raw['timestamp'].min().isoformat()} to "
                    f"{raw['timestamp'].max().isoformat()}"
                )

            report_rows.append(
                {
                    "symbol": symbol,
                    "timeframe": timeframe,
                    "date_range": date_range,
                    "raw_rows": len(raw),
                    "cleaned_rows": len(cleaned),
                    "expected_rows": _expected_rows(raw, timeframe),
                    "gap_count": gap_check["count"],
                    "largest_gap": largest_gap,
                    "rows_removed": removed,
                    "source_exchange": ", ".join(sources) if sources else "Unknown",
                }
            )

    report_path = settings.project_root / "docs" / "data_quality_report.md"
    lines = [
        "# Data Quality Report",
        "",
        f"Generated: {datetime.now(timezone.utc).isoformat()}",
        "",
        "| Symbol | Timeframe | Date range (UTC) | Raw rows | Clean rows | Expected rows | Gaps | Largest gap (candles) | Rows removed by reason | Exchange source |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ]
    for row in report_rows:
        removed_text = ", ".join(
            f"{reason}: {count}"
            for reason, count in sorted(row["rows_removed"].items())
            if count and reason != "gaps_flagged"
        ) or "None"
        lines.append(
            "| "
            + " | ".join(
                [
                    _markdown_value(row["symbol"]),
                    _markdown_value(row["timeframe"]),
                    _markdown_value(row["date_range"]),
                    str(row["raw_rows"]),
                    str(row["cleaned_rows"]),
                    str(row["expected_rows"]),
                    str(row["gap_count"]),
                    str(row["largest_gap"]),
                    _markdown_value(removed_text),
                    _markdown_value(row["source_exchange"]),
                ]
            )
            + " |"
        )
    _write_text_atomically(report_path, "\n".join(lines) + "\n")

    manifest_path = settings.paths.cleaned / "manifest.json"
    manifest_json = json.dumps(_manifest(settings.paths.cleaned), indent=2) + "\n"
    _write_text_atomically(manifest_path, manifest_json)
    return report_path, manifest_path
