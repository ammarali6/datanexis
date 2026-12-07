import re
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from app.schemas.bias import DailyBiasPayload
from app.schemas.evidence import EvidencePayload
from app.schemas.explainer import EvidenceExplanationPayload, ExplanationSection
from app.schemas.levels import KeyLevelsPayload
from app.schemas.statistics import DailyStatisticsPayload


PROJECT_ROOT = Path(__file__).resolve().parents[4]
GLOSSARY_PATH = PROJECT_ROOT / "docs" / "explainer_glossary.yaml"
NUMBER_PATTERN = re.compile(
    r"(?<![A-Za-z0-9_.])[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?%?"
)
FORBIDDEN_ADVICE_PATTERN = re.compile(
    r"\b(?:buy|sell|hold|trade|trading|entry|exit|invest|investment|"
    r"position|long|short|take profit|stop loss|guaranteed profit)\b",
    flags=re.IGNORECASE,
)


@lru_cache(maxsize=1)
def load_glossary() -> dict[str, str]:
    with GLOSSARY_PATH.open(encoding="utf-8") as glossary_file:
        contents = yaml.safe_load(glossary_file)
    if not isinstance(contents, dict) or not all(
        isinstance(term, str) and isinstance(description, str)
        for term, description in contents.items()
    ):
        raise ValueError(f"Explainer glossary has an invalid structure: {GLOSSARY_PATH}")
    return contents


def _numeric_values(value: Any) -> set[Decimal]:
    if isinstance(value, bool) or value is None:
        return set()
    if isinstance(value, (int, float, Decimal)):
        try:
            number = Decimal(str(value))
            return {number} if number.is_finite() else set()
        except InvalidOperation:
            return set()
    if hasattr(value, "model_dump"):
        return _numeric_values(value.model_dump(mode="python"))
    if isinstance(value, dict):
        return set().union(*(_numeric_values(item) for item in value.values()))
    if isinstance(value, (list, tuple, set)):
        return set().union(*(_numeric_values(item) for item in value))
    return set()


def _rounded_payload_values(values: set[Decimal]) -> set[Decimal]:
    rounded: set[Decimal] = set()
    for value in values:
        if value == 0:
            rounded.add(Decimal(0))
            continue
        exponent = value.adjusted() - 5
        rounded.add(value.quantize(Decimal(1).scaleb(exponent)))
    return rounded


def contains_only_payload_numbers(text: str, payload: Any) -> bool:
    allowed_numbers = _numeric_values(payload)
    allowed_numbers.update(_rounded_payload_values(allowed_numbers))
    for match in NUMBER_PATTERN.finditer(text):
        token = match.group().rstrip("%")
        try:
            number = Decimal(token)
        except InvalidOperation:
            return False
        if number not in allowed_numbers:
            return False
    return True


def _format_number(value: float | int | None) -> str | None:
    return None if value is None else format(value, ".6g")


def _template_sections(payload: EvidencePayload) -> list[ExplanationSection]:
    sections: list[ExplanationSection] = []
    close = _format_number(payload.latest_candle.close)
    sections.append(
        ExplanationSection(
            title="Latest candle",
            text=f"The latest closed candle has a close value of {close}.",
        )
    )

    indicators = payload.indicators
    indicator_values = [
        ("Faster moving average", indicators.ema_20),
        ("Slower moving average", indicators.ema_50),
        ("RSI", indicators.rsi_14),
        ("ATR", indicators.atr_14),
    ]
    available_indicators = [
        f"{label}: {_format_number(value)}"
        for label, value in indicator_values
        if value is not None
    ]
    if available_indicators:
        sections.append(
            ExplanationSection(
                title="Indicators",
                text="Available readings — " + "; ".join(available_indicators) + ".",
            )
        )

    structure = payload.structure
    structure_parts = [f"trend state is {structure.trend_state}"]
    if structure.last_high_structure:
        structure_parts.append(f"latest high structure is {structure.last_high_structure}")
    if structure.last_low_structure:
        structure_parts.append(f"latest low structure is {structure.last_low_structure}")
    if structure.bullish_bos:
        structure_parts.append("a bullish break of structure is marked")
    elif structure.bearish_bos:
        structure_parts.append("a bearish break of structure is marked")
    sections.append(
        ExplanationSection(
            title="Market structure",
            text="The evidence reports that " + "; ".join(structure_parts) + ".",
        )
    )

    level_values = [
        ("Previous-week high", payload.levels.previous_week_high),
        ("Previous-week low", payload.levels.previous_week_low),
        ("Previous-week close", payload.levels.previous_week_close),
    ]
    available_levels = [
        f"{label}: {_format_number(value)}"
        for label, value in level_values
        if value is not None
    ]
    if available_levels:
        sections.append(
            ExplanationSection(
                title="Previous-week levels",
                text="Available reference levels — " + "; ".join(available_levels) + ".",
            )
        )

    available_gaps = []
    for direction in ("bullish", "bearish"):
        gap = payload.imbalance.get(direction)
        if gap is not None and gap.status is not None:
            lower = _format_number(gap.lower)
            upper = _format_number(gap.upper)
            if lower is not None and upper is not None:
                available_gaps.append(
                    f"{direction.title()} gap is {gap.status}, from {lower} to {upper}"
                )
    if available_gaps:
        sections.append(
            ExplanationSection(
                title="Fair value gaps",
                text="; ".join(available_gaps) + ".",
            )
        )

    if payload.zones:
        zone_types = sorted({zone.type for zone in payload.zones})
        sections.append(
            ExplanationSection(
                title="Zones",
                text="The current evidence includes these zone types: "
                + ", ".join(zone_types)
                + ".",
            )
        )
    else:
        sections.append(
            ExplanationSection(
                title="Zones",
                text="No support or resistance zones are listed in the current evidence.",
            )
        )

    analogs = payload.analogs
    if analogs.status == "ok" and analogs.up_share is not None:
        analog_text = (
            f"The historical analogue up-outcome share is "
            f"{_format_number(analogs.up_share)}"
        )
        if analogs.ci_low is not None and analogs.ci_high is not None:
            analog_text += (
                f", with an interval from {_format_number(analogs.ci_low)} "
                f"to {_format_number(analogs.ci_high)}"
            )
        analog_text += f", based on {analogs.n} analogues."
    elif analogs.status == "not_available":
        analog_text = "Historical analogues are not available for this selection."
    else:
        analog_text = (
            "There is not enough historical analogue evidence for a summary."
        )
    sections.append(
        ExplanationSection(title="Historical analogues", text=analog_text)
    )

    quality_notes = []
    if payload.data_quality.is_warmup:
        quality_notes.append("the selected row is within the indicator warm-up period")
    if payload.data_quality.gap_in_lookback:
        quality_notes.append("a data gap exists inside the configured lookback")
    quality_text = (
        "Data-quality checks report " + " and ".join(quality_notes) + "."
        if quality_notes
        else "No warm-up or lookback-gap warning is reported."
    )
    sections.append(
        ExplanationSection(title="Data quality", text=quality_text)
    )
    sections.append(
        ExplanationSection(
            title="Model outputs",
            text=(
                "Model probabilities, when shown separately, are uncalibrated "
                "research estimates and are not certainty or advice."
            ),
        )
    )
    return sections


def _rate_summary(label: str, rate: Any) -> str:
    if rate.status != "ok" or rate.rate is None:
        return f"{label}: insufficient evidence (n={rate.n})."
    summary = f"{label}: rate {_format_number(rate.rate)} (n={rate.n})"
    if rate.ci_low is not None and rate.ci_high is not None:
        summary += (
            f", Wilson interval {_format_number(rate.ci_low)} to "
            f"{_format_number(rate.ci_high)}"
        )
    return summary + "."


def _statistics_section(payload: DailyStatisticsPayload) -> ExplanationSection:
    details = [
        f"Selected sample count: {payload.sample_count}.",
        _rate_summary("Bullish daily closes", payload.bullish_close),
        _rate_summary("Bearish or flat daily closes", payload.bearish_or_flat_close),
    ]
    distance = payload.open_range_distance
    if distance.status == "ok":
        details.append(
            "Median distance from the open to the daily high/low, in ATR units: "
            f"high {_format_number(distance.high_atr_median)}, "
            f"low {_format_number(distance.low_atr_median)} (n={distance.n})."
        )
    else:
        details.append(
            f"Open-to-range distance summary: insufficient evidence (n={distance.n})."
        )
    details.append(
        "The payload flags multiple comparisons among the weekday, month, hour, "
        "session, and volatility slices."
    )
    return ExplanationSection(
        title="Historical daily statistics",
        text=" ".join(details),
    )


def _levels_section(payload: KeyLevelsPayload) -> ExplanationSection:
    details: list[str] = []
    for pivot in payload.daily_pivots:
        details.append(
            f"Daily pivot {pivot.label} is a {pivot.pivot_type} at "
            f"{_format_number(pivot.price)}."
        )
    for level in payload.reference_levels:
        details.append(
            f"{level.label} is {_format_number(level.price)}."
        )
    fibonacci = payload.fibonacci
    if fibonacci.status == "available":
        details.append(
            f"Fibonacci range direction is {fibonacci.direction}."
        )
        details.extend(
            f"{level.label} (ratio {_format_number(level.ratio)}) is "
            f"{_format_number(level.price)}."
            for level in fibonacci.levels
        )
    else:
        details.append("Fibonacci levels are unavailable for this selection.")
    if not payload.daily_pivots and not payload.reference_levels:
        details.append(
            f"No daily pivots are listed (status: {payload.daily_pivot_status})."
        )
    return ExplanationSection(
        title="Key levels and Fibonacci",
        text=" ".join(details),
    )


def _bias_section(payload: DailyBiasPayload) -> ExplanationSection:
    details = [
        f"Daily-bias model status: {payload.model_status}.",
        "No trained daily-bias probability is supplied; the following values "
        "describe validation baselines only.",
    ]
    if not payload.baselines:
        details.append("No validation baseline results are available.")
    for baseline in payload.baselines:
        label = baseline.name.replace("_", " ")
        if baseline.training_bullish_rate is not None:
            details.append(
                f"{label} training bullish rate: "
                f"{_format_number(baseline.training_bullish_rate)}."
            )
        details.append(
            _rate_summary(
                f"{label} validation accuracy",
                baseline.validation_accuracy,
            )
        )
        interval = baseline.validation_accuracy_bootstrap_95
        if interval.low is not None and interval.high is not None:
            details.append(
                f"{label} bootstrap interval: {_format_number(interval.low)} to "
                f"{_format_number(interval.high)}."
            )
    return ExplanationSection(
        title="Daily bias research status",
        text=" ".join(details),
    )


def _fallback_explanation() -> EvidenceExplanationPayload:
    return EvidenceExplanationPayload(
        schema_version="1.0",
        symbol=None,
        timeframe=None,
        as_of=None,
        sections=_fallback_sections(),
        glossary=load_glossary(),
        used_fallback=True,
    )


def _fallback_sections() -> list[ExplanationSection]:
    return [
        ExplanationSection(
            title="Explanation unavailable",
            text=(
                "Some required evidence fields are missing or could not be "
                "validated. Review the original evidence values instead."
            ),
        )
    ]


def explain_evidence(
    evidence: EvidencePayload | dict[str, Any],
    *,
    statistics: DailyStatisticsPayload | dict[str, Any] | None = None,
    levels: KeyLevelsPayload | dict[str, Any] | None = None,
    bias: DailyBiasPayload | dict[str, Any] | None = None,
) -> EvidenceExplanationPayload:
    try:
        payload = EvidencePayload.model_validate(evidence)
        statistics_payload = (
            None
            if statistics is None
            else DailyStatisticsPayload.model_validate(statistics)
        )
        levels_payload = (
            None if levels is None else KeyLevelsPayload.model_validate(levels)
        )
        bias_payload = None if bias is None else DailyBiasPayload.model_validate(bias)
    except (TypeError, ValueError):
        return _fallback_explanation()

    context_payloads = [
        item
        for item in (statistics_payload, levels_payload, bias_payload)
        if item is not None
    ]
    if any(
        item.symbol != payload.symbol
        or item.as_of != payload.as_of
        or item.dataset_version != payload.dataset_version
        for item in context_payloads
    ):
        return _fallback_explanation()

    sections = _template_sections(payload)
    if statistics_payload is not None:
        sections.append(_statistics_section(statistics_payload))
    if levels_payload is not None:
        sections.append(_levels_section(levels_payload))
    if bias_payload is not None:
        sections.append(_bias_section(bias_payload))
    is_safe = all(
        contains_only_payload_numbers(section.text, (payload, *context_payloads))
        and not FORBIDDEN_ADVICE_PATTERN.search(section.text)
        for section in sections
    )
    return EvidenceExplanationPayload(
        schema_version="1.0",
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        as_of=payload.as_of,
        sections=sections if is_safe else _fallback_sections(),
        glossary=load_glossary(),
        used_fallback=not is_safe,
        disclaimer=payload.disclaimer,
    )
