from typing import Any

import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings


def summarize(
    analogs: pd.DataFrame,
    settings: Settings | None = None,
) -> dict[str, Any]:
    settings = settings or get_settings()
    sample_count = len(analogs)
    if sample_count == 0:
        up_share = None
        median_return = None
        confidence_interval = None
    else:
        up_count = int(analogs["is_up"].astype(bool).sum())
        up_share = up_count / sample_count
        median_return = float(analogs["forward_return"].median())

        z = settings.wilson_z
        z_squared = z**2
        denominator = 1 + z_squared / sample_count
        center = (up_share + z_squared / (2 * sample_count)) / denominator
        margin = (
            z
            * np.sqrt(
                up_share * (1 - up_share) / sample_count
                + z_squared / (4 * sample_count**2)
            )
            / denominator
        )
        confidence_interval = (
            max(0.0, float(center - margin)),
            min(1.0, float(center + margin)),
        )

    if sample_count < settings.analog_min_samples:
        return {
            "status": "insufficient_evidence",
            "n": sample_count,
            "up_share": None,
            "confidence_interval": None,
            "median_forward_return": median_return,
        }

    return {
        "status": "ok",
        "n": sample_count,
        "up_share": up_share,
        "confidence_interval": confidence_interval,
        "median_forward_return": median_return,
    }
