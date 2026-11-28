import pandas as pd


def add_previous_week_levels(
    df: pd.DataFrame,
    atr_column: str,
) -> pd.DataFrame:
    result = df.copy()
    timestamps = pd.to_datetime(result["timestamp"], utc=True)
    week_starts = timestamps.dt.normalize() - pd.to_timedelta(
        timestamps.dt.day_of_week,
        unit="D",
    )
    weekly_frame = pd.DataFrame(
        {
            "_week_start": week_starts,
            "high": result["high"].to_numpy(),
            "low": result["low"].to_numpy(),
            "close": result["close"].to_numpy(),
            "_order": range(len(result)),
        },
        index=result.index,
    )
    weekly = weekly_frame.groupby("_week_start", sort=True).agg(
        previous_week_high=("high", "max"),
        previous_week_low=("low", "min"),
        previous_week_close=("close", lambda values: values.iloc[-1]),
    )
    previous_week = weekly.shift(1)
    for column in (
        "previous_week_high",
        "previous_week_low",
        "previous_week_close",
    ):
        result[column] = week_starts.map(previous_week[column])
        result[f"close_to_{column}_atr"] = (
            result["close"] - result[column]
        ) / result[atr_column]

    return result
