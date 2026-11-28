from datetime import timedelta
from typing import Any

import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta


ZONE_CATEGORIES = ("support", "resistance", "contested")
ZONE_FIELDS = (
    "lower",
    "upper",
    "touch_count",
    "first_pivot_time",
    "last_touch_time",
)


def capped_zone_distances(
    df: pd.DataFrame,
    settings: Settings | None = None,
    atr_column: str | None = None,
    cap: float | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    atr_column = atr_column or f"atr_{settings.indicator_periods.atr}"
    cap = settings.zone_distance_cap_atr if cap is None else cap
    close = pd.to_numeric(df["close"], errors="coerce")
    atr = pd.to_numeric(df[atr_column], errors="coerce")

    support_exists = df["nearest_support_upper"].notna()
    support_distance = (close - df["nearest_support_upper"]) / atr
    support_distance = support_distance.clip(lower=0, upper=cap)
    support_distance = support_distance.where(support_exists, cap)

    resistance_exists = df["nearest_resistance_lower"].notna()
    resistance_distance = (df["nearest_resistance_lower"] - close) / atr
    resistance_distance = resistance_distance.clip(lower=0, upper=cap)
    resistance_distance = resistance_distance.where(resistance_exists, cap)

    return pd.DataFrame(
        {
            "nearest_support_distance_atr": support_distance,
            "nearest_resistance_distance_atr": resistance_distance,
        },
        index=df.index,
    )


def add_support_resistance_zones(
    df: pd.DataFrame,
    pivots: pd.DataFrame,
    candle_duration: timedelta,
    atr_column: str,
    cluster_atr_multiplier: float,
    boundary_atr_multiplier: float,
    minimum_touches: int,
    expiry_candles: int,
    distance_cap_atr: float | None = None,
) -> pd.DataFrame:
    result = df.copy()
    timestamps = result["timestamp"].reset_index(drop=True)
    confirmed_by_time: dict[pd.Timestamp, list[dict[str, Any]]] = {}
    for pivot in pivots.to_dict(orient="records"):
        confirmed_by_time.setdefault(pivot["confirmed_time"], []).append(pivot)

    zones: list[dict[str, Any]] = []
    output: dict[str, list[Any]] = {
        f"nearest_{category}_{field}": [None] * len(result)
        for category in ZONE_CATEGORIES
        for field in ZONE_FIELDS
    }
    counts = {
        f"{category}_zone_count": [0] * len(result)
        for category in ZONE_CATEGORIES
    }

    for index, row in enumerate(result.itertuples(index=False)):
        atr = float(getattr(row, atr_column))
        close_time = row.timestamp + candle_duration
        for pivot in confirmed_by_time.get(close_time, []):
            price = float(pivot["price"])
            tolerance = cluster_atr_multiplier * atr
            matching_zones = [
                zone
                for zone in zones
                if any(
                    abs(price - existing_price) <= tolerance
                    for existing_price in zone["prices"]
                )
            ]

            if matching_zones:
                zone = matching_zones[0]
                for other_zone in matching_zones[1:]:
                    zone["prices"].extend(other_zone["prices"])
                    zone["pivot_times"].extend(other_zone["pivot_times"])
                    zone["touch_count"] += other_zone["touch_count"]
                    zones.remove(other_zone)
                zone["prices"].append(price)
                zone["pivot_times"].append(pivot["pivot_time"])
                zone["touch_count"] += 1
                zone["padding_atr"] = atr
            else:
                zone = {
                    "prices": [price],
                    "pivot_times": [pivot["pivot_time"]],
                    "touch_count": 1,
                    "padding_atr": atr,
                    "last_touch_index": index,
                    "last_touch_time": row.timestamp,
                }
                zones.append(zone)

            zone["last_touch_index"] = index
            zone["last_touch_time"] = row.timestamp

        for zone in zones:
            padding = boundary_atr_multiplier * zone["padding_atr"]
            zone["lower"] = min(zone["prices"]) - padding
            zone["upper"] = max(zone["prices"]) + padding
            zone["first_pivot_time"] = min(zone["pivot_times"])

            candle_touches_zone = row.high >= zone["lower"] and row.low <= zone["upper"]
            if candle_touches_zone:
                zone["last_touch_index"] = index
                zone["last_touch_time"] = row.timestamp

        zones = [
            zone
            for zone in zones
            if index - zone["last_touch_index"] < expiry_candles
        ]
        visible_zones = [
            zone for zone in zones if zone["touch_count"] >= minimum_touches
        ]

        by_category: dict[str, list[dict[str, Any]]] = {
            category: [] for category in ZONE_CATEGORIES
        }
        for zone in visible_zones:
            if zone["upper"] < row.close:
                by_category["support"].append(zone)
            elif zone["lower"] > row.close:
                by_category["resistance"].append(zone)
            else:
                by_category["contested"].append(zone)

        selections = {
            "support": min(
                by_category["support"],
                key=lambda zone: row.close - zone["upper"],
                default=None,
            ),
            "resistance": min(
                by_category["resistance"],
                key=lambda zone: zone["lower"] - row.close,
                default=None,
            ),
            "contested": min(
                by_category["contested"],
                key=lambda zone: abs((zone["upper"] + zone["lower"]) / 2 - row.close),
                default=None,
            ),
        }
        for category, selection in selections.items():
            counts[f"{category}_zone_count"][index] = len(by_category[category])
            if selection is not None:
                for field in ZONE_FIELDS:
                    output[f"nearest_{category}_{field}"][index] = selection[field]

    for column, values in output.items():
        if column.endswith("_time"):
            result[column] = values
        elif column.endswith("_touch_count"):
            result[column] = pd.Series(values, index=result.index, dtype="Int64")
        else:
            result[column] = pd.Series(values, index=result.index, dtype="float64")
    for column, values in counts.items():
        result[column] = values
    distances = capped_zone_distances(
        result,
        atr_column=atr_column,
        cap=distance_cap_atr,
    )
    for column in distances:
        result[column] = distances[column]
    return result


def zones_at(
    symbol: str,
    timeframe: str,
    t: Any,
    settings: Settings | None = None,
) -> list[dict[str, Any]]:
    """Return persisted zone snapshots whose candles closed by UTC time t."""
    settings = settings or get_settings()
    as_of = pd.Timestamp(t)
    if as_of.tzinfo is None:
        as_of = as_of.tz_localize("UTC")
    else:
        as_of = as_of.tz_convert("UTC")
    latest_closed_open = as_of - pd.Timedelta(timeframe_to_timedelta(timeframe))

    partition = (
        settings.paths.derived / symbol.replace("/", "") / timeframe
    )
    if not partition.is_dir():
        return []

    columns = ["timestamp"]
    for category in ZONE_CATEGORIES:
        columns.extend(
            [
                f"nearest_{category}_lower",
                f"nearest_{category}_upper",
                f"nearest_{category}_touch_count",
                f"nearest_{category}_last_touch_time",
            ]
        )

    monthly_files = sorted(partition.glob("*.parquet"), reverse=True)
    for path in monthly_files:
        if path.stem > latest_closed_open.strftime("%Y-%m"):
            continue
        frame = pd.read_parquet(path, columns=columns)
        frame = frame.loc[frame["timestamp"] <= latest_closed_open]
        if frame.empty:
            continue
        row = frame.loc[frame["timestamp"].idxmax()]
        zones: list[dict[str, Any]] = []
        for category in ZONE_CATEGORIES:
            lower = row[f"nearest_{category}_lower"]
            upper = row[f"nearest_{category}_upper"]
            touch_count = row[f"nearest_{category}_touch_count"]
            last_touch_time = row[f"nearest_{category}_last_touch_time"]
            if any(pd.isna(value) for value in (lower, upper, touch_count)):
                continue
            zones.append(
                {
                    "lower": float(lower),
                    "upper": float(upper),
                    "touch_count": int(touch_count),
                    "last_touch_time": last_touch_time,
                    "type": category,
                }
            )
        return zones

    return []
