import pandas as pd
import pytest

from app.core.config import get_settings
from app.services.features.pipeline import save_derived


def test_derived_output_refuses_overwrite_unless_flag_is_set(tmp_path):
    settings = get_settings()
    test_settings = settings.model_copy(
        update={"paths": settings.paths.model_copy(update={"derived": tmp_path})}
    )
    timestamp = pd.Timestamp("2025-01-01", tz="UTC")
    original = pd.DataFrame(
        {
            "timestamp": [timestamp],
            "symbol": ["BTC/USDT"],
            "timeframe": ["1h"],
            "value": [1.0],
        }
    )
    replacement = original.assign(value=2.0)
    target = tmp_path / "BTCUSDT" / "1h" / "2025-01.parquet"

    save_derived(original, test_settings)
    saved_original = pd.read_parquet(target)

    with pytest.raises(FileExistsError, match="Refusing to overwrite"):
        save_derived(replacement, test_settings)
    pd.testing.assert_frame_equal(pd.read_parquet(target), saved_original)

    save_derived(replacement, test_settings, overwrite=True)
    assert pd.read_parquet(target)["value"].tolist() == [2.0]
