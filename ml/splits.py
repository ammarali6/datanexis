import pandas as pd

from app.core.config import Settings, get_settings
from app.core.logging import get_logger


logger = get_logger(__name__)


def _purge_end(data: pd.DataFrame, horizon: int) -> pd.DataFrame:
    if len(data) <= horizon:
        return data.iloc[0:0]
    return data.iloc[:-horizon]


def _utc_dates(data: pd.DataFrame) -> pd.Series:
    return pd.to_datetime(data["timestamp"], utc=True).dt.normalize()


def get_split(
    df: pd.DataFrame,
    name: str,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    if name == "test":
        return final_test_split(df, settings)
    if name not in ("train", "validation"):
        raise ValueError(f"Unknown split name: {name}")

    data = df.sort_values("timestamp")
    dates = _utc_dates(data)
    train_end = pd.Timestamp(settings.train_end, tz="UTC")
    validation_end = pd.Timestamp(settings.val_end, tz="UTC")
    backfill_start = pd.Timestamp(settings.backfill_start, tz="UTC")

    if name == "train":
        selected = data.loc[
            dates.ge(backfill_start) & dates.le(train_end)
        ]
    else:
        selected = data.loc[
            dates.gt(train_end) & dates.le(validation_end)
        ]
    return _purge_end(selected, settings.label_horizon_candles)


def final_test_split(
    df: pd.DataFrame,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    logger.warning(
        "Accessing the locked final test split; use only for final evaluation."
    )
    data = df.sort_values("timestamp")
    dates = _utc_dates(data)
    test_start = pd.Timestamp(settings.test_start, tz="UTC")
    test_end = pd.Timestamp(settings.test_end, tz="UTC")
    return data.loc[dates.ge(test_start) & dates.le(test_end)]
