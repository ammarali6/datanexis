import json
import tempfile
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta
from ml.features import ML_FEATURE_COLUMNS, build_ml_features
from ml.gru import require_cuda
from ml.sequences import (
    SEQUENCE_FEATURE_COLUMNS,
    build_sequence_batch,
)
from ml.splits import final_test_split
from ml.training import (
    _dataset_version,
    _git_commit,
    bootstrap_metric_intervals,
    base_rate_probabilities,
    binary_metrics,
    persistence_probabilities,
    require_lab_host,
)
from ml.training_data import (
    _inclusive_date_end,
    build_train_validation_datasets,
    load_training_features,
)


PROJECT_ROOT = Path(__file__).resolve().parents[1]
RESULTS_DIRECTORY = PROJECT_ROOT / "ml" / "results"
FINAL_TEST_STARTED_PATH = RESULTS_DIRECTORY / "final_test_started.json"
FINAL_TEST_RESULTS_PATH = RESULTS_DIRECTORY / "final_test_scores.json"


def _test_months(settings: Settings) -> list[str]:
    start = pd.Period(settings.test_start, freq="M")
    end = pd.Period(settings.test_end, freq="M")
    return [str(month) for month in pd.period_range(start, end, freq="M")]


def _check_artifacts(
    symbols: list[str],
    settings: Settings,
    dataset_version: str,
    torch: Any,
) -> dict[str, dict[str, Any]]:
    artifacts: dict[str, dict[str, Any]] = {}
    model_directory = RESULTS_DIRECTORY / "models"
    expected_seeds = range(settings.random_seed, settings.random_seed + 5)
    for symbol in symbols:
        slug = symbol.replace("/", "")
        validation_path = RESULTS_DIRECTORY / f"validation_scores_{slug}.json"
        required_paths = [
            model_directory / f"{slug}_logistic_regression.joblib",
            model_directory / f"{slug}_lightgbm.joblib",
            *(
                model_directory / f"{slug}_gru_seed_{seed}.pt"
                for seed in expected_seeds
            ),
        ]
        missing = [path for path in [validation_path, *required_paths] if not path.is_file()]
        if missing:
            raise FileNotFoundError(
                "Final evaluation is missing trained model/report file(s): "
                + ", ".join(str(path) for path in missing)
            )
        validation = json.loads(validation_path.read_text(encoding="utf-8"))
        if validation.get("final_test_split_used") is not False:
            raise ValueError(
                f"Validation metadata for {symbol} does not confirm the test "
                "split was unused."
            )
        if validation.get("dataset_version") != dataset_version:
            raise ValueError(
                f"Dataset version mismatch for {symbol}: training used "
                f"{validation.get('dataset_version')!r}, current manifest is "
                f"{dataset_version!r}."
            )
        artifacts[symbol] = {
            "validation": validation,
            "logistic": joblib.load(required_paths[0]),
            "lightgbm": joblib.load(required_paths[1]),
            "gru_checkpoints": {},
        }
        for seed in expected_seeds:
            path = model_directory / f"{slug}_gru_seed_{seed}.pt"
            checkpoint = torch.load(path, map_location="cpu", weights_only=True)
            parameters = checkpoint.get("parameters")
            state_dict = checkpoint.get("state_dict")
            if not isinstance(parameters, dict) or not isinstance(state_dict, dict):
                raise ValueError(f"Invalid GRU checkpoint structure: {path}")
            if (
                parameters.get("seed") != seed
                or parameters.get("sequence_feature_columns")
                != list(SEQUENCE_FEATURE_COLUMNS)
            ):
                raise ValueError(f"GRU checkpoint metadata mismatch: {path}")
            means = np.asarray(parameters.get("scaler_mean"), dtype="float64")
            scales = np.asarray(parameters.get("scaler_scale"), dtype="float64")
            if means.shape != (len(SEQUENCE_FEATURE_COLUMNS),) or scales.shape != means.shape:
                raise ValueError(f"Invalid GRU scaler metadata in {path}.")
            model = _make_gru(torch, parameters)
            model.load_state_dict(state_dict)
            artifacts[symbol]["gru_checkpoints"][seed] = checkpoint
    return artifacts


def _test_feature_paths(symbol: str, settings: Settings) -> list[Path]:
    partition = (
        settings.paths.derived
        / symbol.replace("/", "")
        / settings.primary_timeframe
    )
    paths = [partition / f"{month}.parquet" for month in _test_months(settings)]
    missing = [path for path in paths if not path.is_file()]
    if missing:
        raise FileNotFoundError(
            "Final test feature partition(s) are missing: "
            + ", ".join(str(path) for path in missing)
        )
    return paths


def build_final_test_candidates(
    features: pd.DataFrame,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    if features.empty:
        raise ValueError("No feature rows are available for final evaluation.")
    if set(features["timeframe"].astype(str)) != {settings.primary_timeframe}:
        raise ValueError(
            f"Final evaluation requires only {settings.primary_timeframe} data."
        )

    data = (
        features.sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    test_start = pd.Timestamp(settings.test_start, tz="UTC")
    test_end = _inclusive_date_end(settings.test_end)
    if timestamps.gt(test_end).any():
        raise ValueError(
            "Final evaluation input contains rows after the locked test end."
        )

    ml_features = build_ml_features(data, settings)
    numeric_features = ml_features.loc[:, list(ML_FEATURE_COLUMNS)].apply(
        pd.to_numeric,
        errors="coerce",
    )
    complete_features = numeric_features.notna().all(axis=1) & pd.Series(
        np.isfinite(numeric_features.to_numpy(dtype="float64")).all(axis=1),
        index=numeric_features.index,
    )
    duration = pd.Timedelta(timeframe_to_timedelta(settings.primary_timeframe))
    horizon = settings.label_horizon_candles
    gap_before = timestamps.diff().ne(duration)
    if not gap_before.empty:
        gap_before.iloc[0] = False
    closes = pd.to_numeric(data["close"], errors="coerce").to_numpy()
    eligible = (
        timestamps.ge(test_start)
        & timestamps.le(test_end)
        & ~data["is_warmup"].fillna(True).astype(bool)
        & ~data["gap_in_lookback"].fillna(True).astype(bool)
        & complete_features
    )

    rows: list[int] = []
    labels: list[int] = []
    for row_index, timestamp in enumerate(timestamps):
        if not eligible.iloc[row_index]:
            continue
        future_index = row_index + horizon
        if (
            future_index >= len(data)
            or timestamps.iloc[future_index] > test_end
            or gap_before.iloc[row_index + 1 : future_index + 1].any()
        ):
            continue
        rows.append(row_index)
        labels.append(int(closes[future_index] > closes[row_index]))

    metadata_columns = [
        column
        for column in ("timestamp", "symbol", "timeframe", "source")
        if column in data.columns
    ]
    candidates = data.iloc[rows][metadata_columns].reset_index(drop=True)
    candidates = pd.concat(
        [
            candidates,
            ml_features.iloc[rows].reset_index(drop=True),
        ],
        axis=1,
    )
    candidates["y"] = labels
    return candidates


def _read_test_features(
    symbol: str,
    paths: list[Path],
    settings: Settings,
) -> pd.DataFrame:
    frames = [pd.read_parquet(path) for path in paths]
    data = (
        pd.concat(frames, ignore_index=True)
        .sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    test_start = pd.Timestamp(settings.test_start, tz="UTC")
    test_end = _inclusive_date_end(settings.test_end)
    if timestamps.lt(test_start).any() or timestamps.gt(test_end).any():
        raise ValueError(
            f"{symbol} test partitions must contain rows only from "
            f"{settings.test_start} through {settings.test_end} UTC."
        )
    if set(data["symbol"].astype(str)) != {symbol}:
        raise ValueError(f"{symbol} test partitions contain an unexpected symbol.")
    return data


def _make_gru(torch: Any, parameters: dict[str, Any]) -> Any:
    hidden_size = int(parameters["hidden_size"])
    layers = int(parameters["layers"])
    dropout = float(parameters["dropout"])

    class GRUClassifier(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.recurrent = torch.nn.GRU(
                input_size=len(SEQUENCE_FEATURE_COLUMNS),
                hidden_size=hidden_size,
                num_layers=layers,
                batch_first=True,
                dropout=dropout if layers > 1 else 0.0,
            )
            self.dropout = torch.nn.Dropout(dropout)
            self.output = torch.nn.Linear(hidden_size, 1)

        def forward(self, values: Any) -> Any:
            output, _ = self.recurrent(values)
            return self.output(self.dropout(output[:, -1, :])).squeeze(-1)

    return GRUClassifier()


def _gru_ensemble_probabilities(
    torch: Any,
    sequence_values: np.ndarray,
    artifacts: dict[str, Any],
) -> np.ndarray:
    device = torch.device("cuda")
    seed_probabilities: list[np.ndarray] = []
    for checkpoint in artifacts["gru_checkpoints"].values():
        parameters = checkpoint["parameters"]
        means = np.asarray(parameters["scaler_mean"], dtype="float64")
        scales = np.asarray(parameters["scaler_scale"], dtype="float64")
        if means.shape != (len(SEQUENCE_FEATURE_COLUMNS),) or scales.shape != means.shape:
            raise ValueError("Invalid GRU scaler metadata in a loaded checkpoint.")
        scales = np.where(scales == 0, 1.0, scales)
        scaled = (sequence_values - means) / scales
        inputs = torch.tensor(scaled, dtype=torch.float32, device=device)
        model = _make_gru(torch, parameters).to(device)
        model.load_state_dict(checkpoint["state_dict"])
        model.eval()
        with torch.no_grad():
            seed_probabilities.append(
                torch.sigmoid(model(inputs)).detach().cpu().numpy()
            )
    return np.mean(seed_probabilities, axis=0)


def _score_models(
    symbol: str,
    test_rows: pd.DataFrame,
    all_features: pd.DataFrame,
    train: pd.DataFrame,
    artifacts: dict[str, Any],
    settings: Settings,
    torch: Any,
) -> dict[str, Any]:
    sequence_batch = build_sequence_batch(
        all_features,
        test_rows,
        window_size=48,
        settings=settings,
    )
    timestamps = pd.to_datetime(sequence_batch.timestamps, utc=True)
    indexed_rows = test_rows.assign(
        _timestamp=pd.to_datetime(test_rows["timestamp"], utc=True)
    ).set_index("_timestamp")
    common_rows = indexed_rows.loc[timestamps]
    labels = sequence_batch.labels
    if not np.array_equal(
        common_rows["y"].to_numpy(dtype="int64"),
        labels,
    ):
        raise ValueError(f"Sequence and tabular labels differ for {symbol}.")

    train_features = train.loc[:, list(ML_FEATURE_COLUMNS)].astype("float64")
    test_features = common_rows.loc[:, list(ML_FEATURE_COLUMNS)].astype("float64")
    predictions: dict[str, np.ndarray] = {
        "base_rate": base_rate_probabilities(
            train["y"].to_numpy(dtype="int64"),
            len(common_rows),
        ),
        "persistence": persistence_probabilities(
            train_features,
            train["y"].to_numpy(dtype="int64"),
            test_features,
        ),
        "logistic_regression": artifacts["logistic"].predict_proba(
            test_features
        )[:, 1],
        "lightgbm": artifacts["lightgbm"].predict_proba(test_features)[:, 1],
        "gru_ensemble": _gru_ensemble_probabilities(
            torch,
            sequence_batch.values,
            artifacts,
        ),
    }
    scores = {
        name: {
            "metrics": binary_metrics(labels, probabilities),
            "bootstrap_95_percent_intervals": bootstrap_metric_intervals(
                labels,
                probabilities,
                seed=settings.random_seed,
            ),
        }
        for name, probabilities in predictions.items()
    }
    return {
        "test_rows": len(labels),
        "test_start": timestamps.min().isoformat(),
        "test_end": timestamps.max().isoformat(),
        "validation_report": f"validation_scores_{symbol.replace('/', '')}.json",
        "scores": scores,
    }


def _write_results_once(metadata: dict[str, Any]) -> None:
    RESULTS_DIRECTORY.mkdir(parents=True, exist_ok=True)
    if FINAL_TEST_RESULTS_PATH.exists():
        raise FileExistsError(
            f"Final test report already exists: {FINAL_TEST_RESULTS_PATH}"
        )
    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=RESULTS_DIRECTORY,
            prefix="final-test-",
            suffix=".tmp",
            delete=False,
        ) as output_file:
            temporary_path = Path(output_file.name)
            json.dump(metadata, output_file, indent=2, allow_nan=False)
            output_file.write("\n")
        temporary_path.rename(FINAL_TEST_RESULTS_PATH)
    except Exception:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)
        raise


def preflight_final_test(
    symbols: list[str] | None = None,
    settings: Settings | None = None,
) -> dict[str, Any]:
    require_lab_host()
    settings = settings or get_settings()
    symbols = list(settings.symbols if symbols is None else symbols)
    if not symbols or any(symbol not in settings.symbols for symbol in symbols):
        raise ValueError("Final evaluation requires configured symbols.")
    if FINAL_TEST_STARTED_PATH.exists() or FINAL_TEST_RESULTS_PATH.exists():
        raise FileExistsError(
            "The one-time final test has already started or completed. "
            "Refusing to evaluate it again."
        )

    torch = require_cuda()
    dataset_version = _dataset_version(settings)
    artifacts = _check_artifacts(symbols, settings, dataset_version, torch)
    partitions: dict[str, Any] = {}
    for symbol in symbols:
        pretest_features = load_training_features(symbol, settings)
        train, validation = build_train_validation_datasets(
            pretest_features,
            settings,
        )
        test_paths = _test_feature_paths(symbol, settings)
        partitions[symbol] = {
            "pretest_features": len(pretest_features),
            "train_rows": len(train),
            "validation_rows": len(validation),
            "test_month_files": [path.name for path in test_paths],
            "models_ready": [
                "logistic_regression",
                "lightgbm",
                "gru_ensemble",
            ],
            "validation_dataset_version": artifacts[symbol]["validation"][
                "dataset_version"
            ],
        }
    return {
        "ready": True,
        "test_data_values_read": False,
        "test_split_called": False,
        "dataset_version": dataset_version,
        "cuda_device": torch.cuda.get_device_name(0),
        "symbols": partitions,
    }


def evaluate_final_test(
    symbols: list[str] | None = None,
    settings: Settings | None = None,
) -> dict[str, Any]:
    require_lab_host()
    settings = settings or get_settings()
    symbols = list(settings.symbols if symbols is None else symbols)
    if not symbols or any(symbol not in settings.symbols for symbol in symbols):
        raise ValueError("Final evaluation requires configured symbols.")
    if FINAL_TEST_STARTED_PATH.exists() or FINAL_TEST_RESULTS_PATH.exists():
        raise FileExistsError(
            "The one-time final test has already started or completed. "
            "Refusing to evaluate it again."
        )

    torch = require_cuda()
    dataset_version = _dataset_version(settings)
    artifacts = _check_artifacts(symbols, settings, dataset_version, torch)
    pretest_features = {
        symbol: load_training_features(symbol, settings)
        for symbol in symbols
    }
    train_splits: dict[str, pd.DataFrame] = {}
    test_paths: dict[str, list[Path]] = {}
    for symbol in symbols:
        train_splits[symbol], _ = build_train_validation_datasets(
            pretest_features[symbol],
            settings,
        )
        test_paths[symbol] = _test_feature_paths(symbol, settings)

    RESULTS_DIRECTORY.mkdir(parents=True, exist_ok=True)
    marker = {
        "started_at_utc": pd.Timestamp.now(tz="UTC").isoformat(),
        "symbols": symbols,
        "dataset_version": dataset_version,
        "one_time_authorization": True,
    }
    try:
        with FINAL_TEST_STARTED_PATH.open("x", encoding="utf-8") as marker_file:
            json.dump(marker, marker_file, indent=2)
            marker_file.write("\n")
    except FileExistsError:
        raise FileExistsError(
            "The one-time final test has already started or completed. "
            "Refusing to evaluate it again."
        ) from None

    candidates: list[pd.DataFrame] = []
    all_features: dict[str, pd.DataFrame] = {}
    for symbol in symbols:
        final_features = _read_test_features(symbol, test_paths[symbol], settings)
        combined = (
            pd.concat(
                [pretest_features[symbol], final_features],
                ignore_index=True,
            )
            .sort_values("timestamp", kind="stable")
            .drop_duplicates("timestamp", keep="last")
            .reset_index(drop=True)
        )
        all_features[symbol] = combined
        candidates.append(build_final_test_candidates(combined, settings))

    test_rows = final_test_split(
        pd.concat(candidates, ignore_index=True),
        settings,
    )
    if test_rows.empty:
        raise ValueError("No eligible final-test rows remain after gap and horizon checks.")

    report = {
        "evaluation": "one-time final holdout evaluation",
        "symbol_timeframe": settings.primary_timeframe,
        "label_horizon_candles": settings.label_horizon_candles,
        "dataset_version": dataset_version,
        "evaluation_code_commit": _git_commit(),
        "test_start": settings.test_start,
        "test_end": settings.test_end,
        "final_test_split_used": True,
        "models_selected_using_validation_only": [
            "base_rate",
            "persistence",
            "logistic_regression",
            "lightgbm",
            "gru_ensemble",
        ],
        "results": {},
    }
    for symbol in symbols:
        symbol_rows = test_rows.loc[test_rows["symbol"].eq(symbol)].reset_index(drop=True)
        if symbol_rows.empty:
            raise ValueError(f"No final-test rows remain for {symbol}.")
        report["results"][symbol] = _score_models(
            symbol,
            symbol_rows,
            all_features[symbol],
            train_splits[symbol],
            artifacts[symbol],
            settings,
            torch,
        )
    _write_results_once(report)
    return report
