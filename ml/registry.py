import hashlib
import json
import pickle
from dataclasses import asdict, dataclass
from pathlib import Path
from threading import RLock
from typing import Any, Literal, Protocol

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.core.config import Settings
from ml.features import ML_FEATURE_COLUMNS
from ml.gru import build_gru_model, require_cuda, train_gru
from ml.sequences import (
    SEQUENCE_FEATURE_COLUMNS,
    build_latest_sequence,
)
from ml.training import LIGHTGBM_PARAMETERS, require_lab_host


PROJECT_ROOT = Path(__file__).resolve().parents[1]
RESULTS_DIRECTORY = PROJECT_ROOT / "ml" / "results"
MODEL_FAMILIES = ("logistic_regression", "lightgbm", "gru_ensemble")
VALIDATION_MODEL_NAMES = {
    "logistic_regression": "logistic_regression",
    "lightgbm": "lightgbm",
    "gru_ensemble": "gru",
}


class ModelArtifactError(RuntimeError):
    pass


class ModelDependencyError(RuntimeError):
    pass


@dataclass(frozen=True)
class ModelMetadata:
    symbol: str
    family: str
    version: str
    dataset_version: str
    timeframe: str
    label_horizon_candles: int
    feature_columns: tuple[str, ...]
    validation_metrics: dict[str, Any]
    calibration_note: str


@dataclass(frozen=True)
class FeatureDriver:
    feature: str
    impact: float
    scale: str


@dataclass(frozen=True)
class TabularFitData:
    features: pd.DataFrame
    labels: np.ndarray
    settings: Settings


@dataclass(frozen=True)
class GRUFitData:
    all_features: pd.DataFrame
    train_rows: pd.DataFrame
    validation_rows: pd.DataFrame
    settings: Settings


FitData = TabularFitData | GRUFitData


class RegisteredModel(Protocol):
    metadata: ModelMetadata

    def fit(self, data: FitData) -> None: ...

    def predict_proba(self, features: pd.DataFrame | np.ndarray) -> np.ndarray: ...

    def explain(self, features: pd.DataFrame | np.ndarray) -> list[FeatureDriver]: ...

    def save(self, path: Path) -> None: ...


def _read_dataset_version(settings: Settings) -> str:
    manifest_path = settings.paths.cleaned / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Dataset manifest not found: {manifest_path}")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise ModelArtifactError(
            f"Dataset manifest is invalid JSON: {manifest_path}"
        ) from error
    if not isinstance(manifest, dict):
        raise ModelArtifactError(
            f"Dataset manifest must contain a JSON object: {manifest_path}"
        )
    version = manifest.get("dataset_version")
    if not isinstance(version, str) or not version:
        raise ModelArtifactError(
            f"Dataset manifest has no dataset_version: {manifest_path}"
        )
    return version


def _artifact_digest(paths: list[Path], version_material: str) -> str:
    digest = hashlib.sha256(version_material.encode("utf-8"))
    for path in paths:
        with path.open("rb") as artifact:
            while chunk := artifact.read(1024 * 1024):
                digest.update(chunk)
    return digest.hexdigest()[:16]


def _positive_probability(estimator: Any, features: pd.DataFrame) -> np.ndarray:
    values = np.asarray(estimator.predict_proba(features), dtype="float64")
    raw_classes = getattr(estimator, "classes_", None)
    if raw_classes is None:
        raise ModelArtifactError("Model does not expose its fitted classes.")
    classes = np.asarray(raw_classes)
    positive = np.flatnonzero(classes == 1)
    if values.ndim != 2 or values.shape[0] != len(features) or len(positive) != 1:
        raise ModelArtifactError("Model returned an invalid probability matrix.")
    probabilities = values[:, int(positive[0])]
    if not np.isfinite(probabilities).all() or (
        (probabilities < 0) | (probabilities > 1)
    ).any():
        raise ModelArtifactError("Model returned probabilities outside [0, 1].")
    return probabilities


def _validate_tabular_features(
    features: pd.DataFrame,
    expected_columns: tuple[str, ...],
) -> pd.DataFrame:
    if features.empty:
        raise ValueError("Prediction features cannot be empty.")
    missing = [column for column in expected_columns if column not in features]
    if missing:
        raise ValueError(f"Prediction is missing model feature(s): {missing}")
    values = features.loc[:, list(expected_columns)].apply(
        pd.to_numeric,
        errors="coerce",
    )
    if not np.isfinite(values.to_numpy(dtype="float64")).all():
        raise ValueError("Prediction features must contain only finite numbers.")
    return values.astype("float64")


class TabularModelAdapter:
    def __init__(
        self,
        family: Literal["logistic_regression", "lightgbm"],
        metadata: ModelMetadata,
        estimator: Any | None = None,
    ) -> None:
        self.family = family
        self.metadata = metadata
        self.estimator = estimator

    def fit(self, data: FitData) -> None:
        if not isinstance(data, TabularFitData):
            raise TypeError("Tabular model fitting requires TabularFitData.")
        require_lab_host()
        features = _validate_tabular_features(
            data.features,
            self.metadata.feature_columns,
        )
        labels = np.asarray(data.labels, dtype="int64")
        if len(labels) != len(features) or np.unique(labels).size != 2:
            raise ValueError("Training features and binary labels must align.")
        if self.family == "logistic_regression":
            self.estimator = make_pipeline(
                StandardScaler(),
                LogisticRegression(
                    max_iter=1000,
                    random_state=data.settings.random_seed,
                ),
            )
        else:
            try:
                import lightgbm
            except ImportError as error:
                raise RuntimeError(
                    "LightGBM is required to fit the LightGBM model."
                ) from error
            self.estimator = lightgbm.LGBMClassifier(
                **{
                    **LIGHTGBM_PARAMETERS,
                    "random_state": data.settings.random_seed,
                }
            )
        self.estimator.fit(features, labels)

    def predict_proba(self, features: pd.DataFrame | np.ndarray) -> np.ndarray:
        if self.estimator is None:
            raise ModelArtifactError("Model has not been fitted or loaded.")
        if not isinstance(features, pd.DataFrame):
            raise TypeError("Tabular models require a pandas DataFrame.")
        values = _validate_tabular_features(
            features,
            self.metadata.feature_columns,
        )
        return _positive_probability(self.estimator, values)

    def explain(self, features: pd.DataFrame | np.ndarray) -> list[FeatureDriver]:
        if self.estimator is None:
            raise ModelArtifactError("Model has not been fitted or loaded.")
        if not isinstance(features, pd.DataFrame):
            raise TypeError("Tabular explanations require a pandas DataFrame.")
        values = _validate_tabular_features(
            features,
            self.metadata.feature_columns,
        )
        if self.family == "lightgbm":
            booster = getattr(self.estimator, "booster_", None)
            if booster is None:
                raise ModelArtifactError("LightGBM booster is unavailable.")
            contributions = np.asarray(
                booster.predict(values, pred_contrib=True),
                dtype="float64",
            )
            if contributions.shape != (len(values), len(self.metadata.feature_columns) + 1):
                raise ModelArtifactError(
                    "LightGBM returned an invalid TreeSHAP contribution matrix."
                )
            scores = contributions[0, :-1]
            scale = "tree_shap_raw_margin"
        else:
            named_steps = getattr(self.estimator, "named_steps", {})
            scaler = named_steps.get("standardscaler")
            classifier = named_steps.get("logisticregression")
            if scaler is None or classifier is None:
                raise ModelArtifactError(
                    "Logistic-regression explanation components are unavailable."
                )
            positive = np.flatnonzero(np.asarray(classifier.classes_) == 1)
            if len(positive) != 1:
                raise ModelArtifactError("Logistic model has no positive class.")
            coefficients = np.asarray(classifier.coef_)
            if coefficients.shape[0] == 1:
                coefficient = coefficients[0]
                if int(positive[0]) != len(classifier.classes_) - 1:
                    coefficient = -coefficient
            else:
                coefficient = coefficients[int(positive[0])]
            scores = scaler.transform(values)[0] * coefficient
            scale = "logit_contribution"
        if not np.isfinite(scores).all():
            raise ModelArtifactError("Model explanation returned non-finite impacts.")
        return [
            FeatureDriver(
                feature=feature,
                impact=float(score),
                scale=scale,
            )
            for feature, score in sorted(
                zip(self.metadata.feature_columns, scores),
                key=lambda pair: abs(float(pair[1])),
                reverse=True,
            )[:10]
        ]

    def save(self, path: Path) -> None:
        if self.estimator is None:
            raise ModelArtifactError("Cannot save an unfitted model.")
        if path.exists():
            raise FileExistsError(f"Refusing to overwrite model artifact: {path}")
        path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "artifact_format_version": 1,
                "metadata": asdict(self.metadata),
                "estimator": self.estimator,
            },
            path,
        )


class GRUEnsembleAdapter:
    def __init__(
        self,
        metadata: ModelMetadata,
        settings: Settings,
        checkpoints: dict[int, dict[str, Any]] | None = None,
    ) -> None:
        self.metadata = metadata
        self.settings = settings
        self.checkpoints = checkpoints or {}
        self._torch_models: dict[int, Any] = {}
        self._model_lock = RLock()

    def fit(self, data: FitData) -> None:
        if not isinstance(data, GRUFitData):
            raise TypeError("GRU fitting requires GRUFitData.")
        require_lab_host()
        require_cuda()
        checkpoints: dict[int, dict[str, Any]] = {}
        for seed in range(data.settings.random_seed, data.settings.random_seed + 5):
            _, model, parameters = train_gru(
                data.all_features,
                data.train_rows,
                data.validation_rows,
                data.settings,
                seed=seed,
            )
            checkpoints[seed] = {
                "parameters": parameters,
                "state_dict": {
                    name: value.detach().cpu()
                    for name, value in model.state_dict().items()
                },
            }
        self.checkpoints = checkpoints
        self.settings = data.settings
        with self._model_lock:
            self._torch_models.clear()

    def predict_proba(self, features: pd.DataFrame | np.ndarray) -> np.ndarray:
        if not self.checkpoints:
            raise ModelArtifactError("GRU checkpoints have not been loaded.")
        values = np.asarray(features, dtype="float64")
        expected_shape = (48, len(self.metadata.feature_columns))
        if (
            values.ndim != 3
            or values.shape[0] == 0
            or values.shape[1:] != expected_shape
        ):
            raise ValueError(
                "GRU inputs must have shape "
                f"(samples, {expected_shape[0]}, {expected_shape[1]})."
            )
        if not np.isfinite(values).all():
            raise ValueError("GRU input sequences must contain finite values.")
        torch = _import_torch()
        seed_probabilities: list[np.ndarray] = []
        device = torch.device("cpu")
        models = self._get_torch_models(torch)
        for seed, checkpoint in sorted(self.checkpoints.items()):
            parameters = checkpoint["parameters"]
            means = np.asarray(parameters["scaler_mean"], dtype="float64")
            scales = np.asarray(parameters["scaler_scale"], dtype="float64")
            if means.shape != (len(self.metadata.feature_columns),) or scales.shape != means.shape:
                raise ModelArtifactError("GRU scaler metadata has an invalid shape.")
            scales = np.where(scales == 0, 1.0, scales)
            scaled = (values - means) / scales
            model = models[seed]
            with torch.no_grad():
                probabilities = torch.sigmoid(
                    model(torch.tensor(scaled, dtype=torch.float32, device=device))
                )
            seed_probabilities.append(probabilities.cpu().numpy())
        result = np.mean(seed_probabilities, axis=0)
        if not np.isfinite(result).all() or ((result < 0) | (result > 1)).any():
            raise ModelArtifactError("GRU ensemble returned invalid probabilities.")
        return result

    def explain(self, features: pd.DataFrame | np.ndarray) -> list[FeatureDriver]:
        values = np.asarray(features, dtype="float64")
        if values.shape != (1, 48, len(self.metadata.feature_columns)):
            raise ValueError("GRU explanations require one 48-candle sequence.")
        permutations: list[np.ndarray] = []
        feature_ranges: list[tuple[int, int]] = []
        for feature_index in range(len(self.metadata.feature_columns)):
            start = len(permutations)
            for repeat in range(10):
                permuted = values.copy()
                generator = np.random.default_rng(
                    self.settings.random_seed + repeat * 101 + feature_index
                )
                permuted[0, :, feature_index] = generator.permutation(
                    permuted[0, :, feature_index]
                )
                permutations.append(permuted)
            feature_ranges.append((start, len(permutations)))
        all_predictions = self.predict_proba(
            np.concatenate([values, *permutations], axis=0)
        )
        baseline = float(all_predictions[0])
        impacts = [
            FeatureDriver(
                feature=feature,
                impact=float(
                    np.mean(
                        baseline - all_predictions[start + 1 : end + 1]
                    )
                ),
                scale="probability_change_after_within_window_permutation",
            )
            for feature, (start, end) in zip(
                self.metadata.feature_columns,
                feature_ranges,
            )
        ]
        return sorted(impacts, key=lambda item: abs(item.impact), reverse=True)[:10]

    def _get_torch_models(self, torch: Any) -> dict[int, Any]:
        with self._model_lock:
            if not self._torch_models:
                models: dict[int, Any] = {}
                for seed, checkpoint in self.checkpoints.items():
                    model = build_gru_model(
                        torch,
                        checkpoint["parameters"],
                    ).to(torch.device("cpu"))
                    model.load_state_dict(checkpoint["state_dict"])
                    model.eval()
                    models[seed] = model
                self._torch_models = models
        return self._torch_models

    def save(self, path: Path) -> None:
        if not self.checkpoints:
            raise ModelArtifactError("Cannot save an empty GRU ensemble.")
        if path.exists():
            raise FileExistsError(f"Refusing to overwrite model artifact: {path}")
        torch = _import_torch()
        path.parent.mkdir(parents=True, exist_ok=True)
        checkpoints = {
            seed: {
                "parameters": {
                    **checkpoint["parameters"],
                    "torch_version": str(
                        checkpoint["parameters"].get("torch_version", "")
                    ),
                },
                "state_dict": checkpoint["state_dict"],
            }
            for seed, checkpoint in self.checkpoints.items()
        }
        torch.save(
            {
                "artifact_format_version": 1,
                "metadata": asdict(self.metadata),
                "checkpoints": checkpoints,
            },
            path,
        )


def _import_torch() -> Any:
    try:
        import torch
    except ImportError as error:
        raise RuntimeError(
            "PyTorch is required to load or predict with the GRU ensemble."
        ) from error
    return torch


class ModelRegistry:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._models: dict[tuple[str, str], RegisteredModel] = {}
        self._model_signatures: dict[
            tuple[str, str], tuple[tuple[int, int] | None, ...]
        ] = {}

    def validation_report(self, symbol: str) -> dict[str, Any]:
        report = self._validated_report(symbol)
        return {
            "schema_version": "1",
            "symbol": symbol,
            "timeframe": report["timeframe"],
            "label_horizon_candles": report["label_horizon_candles"],
            "dataset_version": report["dataset_version"],
            "train_rows": report["train_rows"],
            "validation_rows": report["validation_rows"],
            "train_start": report["train_start"],
            "train_end": report["train_end"],
            "validation_start": report["validation_start"],
            "validation_end": report["validation_end"],
            "models": report["validation_scores"],
        }

    def load(self, symbol: str, family: str) -> RegisteredModel:
        if symbol not in self.settings.symbols:
            raise ValueError(f"Unknown symbol: {symbol}")
        if family not in MODEL_FAMILIES:
            raise ValueError(f"Unsupported model family: {family}")
        key = (symbol, family)
        report = self._validated_report(symbol)
        paths = self._model_paths(symbol, family)
        report_path = RESULTS_DIRECTORY / (
            f"validation_scores_{symbol.replace('/', '')}.json"
        )
        signature = self._artifact_signature([*paths, report_path])
        if (
            key in self._models
            and self._model_signatures.get(key) == signature
        ):
            return self._models[key]
        validation_name = VALIDATION_MODEL_NAMES[family]
        validation_scores = report["validation_scores"]
        if not isinstance(validation_scores, dict):
            raise ModelArtifactError(
                f"Validation scores are invalid for {symbol}."
            )
        if validation_name not in validation_scores:
            raise ModelArtifactError(
                f"Validation metadata for {family} is missing for {symbol}."
            )
        if not isinstance(validation_scores[validation_name], dict):
            raise ModelArtifactError(
                f"Validation metadata for {family} is invalid for {symbol}."
            )
        if family == "gru_ensemble":
            model = self._load_gru(symbol, report, validation_scores[validation_name])
        else:
            model = self._load_tabular(
                symbol,
                family,
                report,
                validation_scores[validation_name],
            )
        self._models[key] = model
        self._model_signatures[key] = signature
        return model

    def _validated_report(self, symbol: str) -> dict[str, Any]:
        if symbol not in self.settings.symbols:
            raise ValueError(f"Unknown symbol: {symbol}")
        current_version = _read_dataset_version(self.settings)
        report_path = RESULTS_DIRECTORY / f"validation_scores_{symbol.replace('/', '')}.json"
        if not report_path.is_file():
            raise FileNotFoundError(
                f"Validation report not found for {symbol}: {report_path}"
            )
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as error:
            raise ModelArtifactError(
                f"Validation report is invalid JSON: {report_path}"
            ) from error
        if not isinstance(report, dict):
            raise ModelArtifactError(
                f"Validation report must contain a JSON object: {report_path}"
            )
        if report.get("symbol") != symbol:
            raise ModelArtifactError(
                f"Validation report symbol mismatch: {report_path}"
            )
        if report.get("timeframe") != self.settings.primary_timeframe:
            raise ModelArtifactError(
                f"Validation timeframe mismatch for {symbol}."
            )
        if report.get("label_horizon_candles") != self.settings.label_horizon_candles:
            raise ModelArtifactError(
                f"Validation label horizon mismatch for {symbol}."
            )
        if report.get("final_test_split_used") is not False:
            raise ModelArtifactError(
                f"Validation report for {symbol} does not confirm test-set isolation."
            )
        if not isinstance(report.get("validation_scores"), dict):
            raise ModelArtifactError(
                f"Validation scores are missing or invalid for {symbol}."
            )
        if not isinstance(report.get("parameters"), dict):
            raise ModelArtifactError(
                f"Validation parameters are missing or invalid for {symbol}."
            )
        required_report_fields = (
            "train_rows",
            "validation_rows",
            "train_start",
            "train_end",
            "validation_start",
            "validation_end",
        )
        missing_fields = [
            field for field in required_report_fields if field not in report
        ]
        if missing_fields:
            raise ModelArtifactError(
                f"Validation report for {symbol} is missing fields: "
                f"{missing_fields}"
            )
        if report.get("dataset_version") != current_version:
            raise ModelArtifactError(
                f"Dataset version mismatch for {symbol}: trained with "
                f"{report.get('dataset_version')!r}, current version is "
                f"{current_version!r}."
            )
        return report

    def _model_paths(self, symbol: str, family: str) -> list[Path]:
        slug = symbol.replace("/", "")
        if family != "gru_ensemble":
            return [
                self.settings.paths.models / f"{slug}_{family}.joblib"
            ]
        package = self.settings.paths.models / f"{slug}_gru_ensemble.pt"
        if package.is_file():
            return [package]
        return [
            self.settings.paths.models / f"{slug}_gru_seed_{seed}.pt"
            for seed in range(
                self.settings.random_seed,
                self.settings.random_seed + 5,
            )
        ]

    @staticmethod
    def _artifact_signature(
        paths: list[Path],
    ) -> tuple[tuple[int, int] | None, ...]:
        signatures: list[tuple[int, int] | None] = []
        for path in paths:
            try:
                stat = path.stat()
            except FileNotFoundError:
                signatures.append(None)
            else:
                signatures.append((stat.st_size, stat.st_mtime_ns))
        return tuple(signatures)

    def _metadata(
        self,
        symbol: str,
        family: str,
        report: dict[str, Any],
        validation: dict[str, Any],
        artifact_paths: list[Path],
    ) -> ModelMetadata:
        model_name = VALIDATION_MODEL_NAMES[family]
        if model_name == "gru":
            metrics = validation.get("metrics", {})
            seed_metrics = validation.get("seed_metrics_mean_std", {})
            if not isinstance(metrics, dict) or not isinstance(seed_metrics, dict):
                raise ModelArtifactError(
                    f"Validation metrics are invalid for {symbol} {family}."
                )
            ece_summary = seed_metrics.get("expected_calibration_error", {})
            if not isinstance(ece_summary, dict):
                ece_summary = {}
            ece = ece_summary.get("mean", metrics.get("expected_calibration_error"))
        else:
            metrics = validation.get("metrics", {})
            if not isinstance(metrics, dict):
                raise ModelArtifactError(
                    f"Validation metrics are invalid for {symbol} {family}."
                )
            ece = metrics.get("expected_calibration_error")
        if isinstance(ece, (int, float)) and np.isfinite(ece):
            calibration_note = (
                "Raw model probability; no calibration transform is applied. "
                f"Validation expected calibration error: {ece:.3f}."
            )
        else:
            calibration_note = (
                "Raw model probability; no calibration transform is applied. "
                "A validation calibration metric is unavailable."
            )
        feature_columns = (
            SEQUENCE_FEATURE_COLUMNS if family == "gru_ensemble" else ML_FEATURE_COLUMNS
        )
        version_material = "|".join(
            (
                symbol,
                family,
                report["dataset_version"],
                str(report.get("code_commit", "")),
                str(report.get("settings_sha256", "")),
                json.dumps(report.get("parameters", {}).get(model_name, {}), sort_keys=True),
            )
        )
        version = f"{family}-{_artifact_digest(artifact_paths, version_material)}"
        return ModelMetadata(
            symbol=symbol,
            family=family,
            version=version,
            dataset_version=report["dataset_version"],
            timeframe=report["timeframe"],
            label_horizon_candles=report["label_horizon_candles"],
            feature_columns=tuple(feature_columns),
            validation_metrics=metrics,
            calibration_note=calibration_note,
        )

    def _load_tabular(
        self,
        symbol: str,
        family: Literal["logistic_regression", "lightgbm"],
        report: dict[str, Any],
        validation: dict[str, Any],
    ) -> TabularModelAdapter:
        path = self._model_paths(symbol, family)[0]
        if not path.is_file():
            raise FileNotFoundError(f"Model artifact not found: {path}")
        try:
            payload = joblib.load(path)
        except ImportError as error:
            raise ModelDependencyError(
                f"Required model-serving dependency is unavailable for {path}."
            ) from error
        except (OSError, EOFError, ValueError, pickle.UnpicklingError) as error:
            raise ModelArtifactError(f"Unable to load model artifact: {path}") from error
        metadata = self._metadata(symbol, family, report, validation, [path])
        if isinstance(payload, dict) and payload.get("artifact_format_version") == 1:
            saved_metadata = payload.get("metadata", {})
            if not isinstance(saved_metadata, dict):
                raise ModelArtifactError(
                    f"Saved artifact metadata is invalid: {path}"
                )
            for key in (
                "symbol",
                "family",
                "dataset_version",
                "timeframe",
                "label_horizon_candles",
                "feature_columns",
            ):
                expected = getattr(metadata, key)
                actual = saved_metadata.get(key)
                if key == "feature_columns" and actual is not None:
                    actual = tuple(actual)
                if actual != expected:
                    raise ModelArtifactError(
                        f"Saved artifact metadata mismatch for {key}: {path}"
                    )
            estimator = payload.get("estimator")
        else:
            estimator = payload
        if estimator is None:
            raise ModelArtifactError(f"Model estimator is missing: {path}")
        feature_count = getattr(estimator, "n_features_in_", None)
        if feature_count is not None and feature_count != len(metadata.feature_columns):
            raise ModelArtifactError(
                f"Model feature count mismatch for {symbol} {family}: "
                f"expected {len(metadata.feature_columns)}, got {feature_count}."
            )
        feature_names = getattr(estimator, "feature_names_in_", None)
        if feature_names is None:
            feature_names = getattr(estimator, "feature_name_", None)
        if feature_names is not None and tuple(map(str, feature_names)) != metadata.feature_columns:
            raise ModelArtifactError(
                f"Model feature order mismatch for {symbol} {family}."
            )
        if not callable(getattr(estimator, "predict_proba", None)):
            raise ModelArtifactError(
                f"Model artifact does not provide predict_proba: {path}"
            )
        return TabularModelAdapter(family, metadata, estimator)

    def _load_gru(
        self,
        symbol: str,
        report: dict[str, Any],
        validation: dict[str, Any],
    ) -> GRUEnsembleAdapter:
        slug = symbol.replace("/", "")
        seeds = range(self.settings.random_seed, self.settings.random_seed + 5)
        package_path = self.settings.paths.models / f"{slug}_gru_ensemble.pt"
        if package_path.is_file():
            torch = _import_torch()
            with torch.serialization.safe_globals([torch.torch_version.TorchVersion]):
                package = torch.load(
                    package_path,
                    map_location="cpu",
                    weights_only=True,
                )
            if not isinstance(package, dict):
                raise ModelArtifactError(f"Invalid GRU artifact structure: {package_path}")
            if package.get("artifact_format_version") != 1:
                raise ModelArtifactError(f"Unsupported GRU artifact: {package_path}")
            checkpoints = package.get("checkpoints")
            paths = [package_path]
        else:
            paths = self._model_paths(symbol, "gru_ensemble")
            missing = [path for path in paths if not path.is_file()]
            if missing:
                raise FileNotFoundError(
                    "GRU ensemble is missing checkpoint(s): "
                    + ", ".join(str(path) for path in missing)
                )
            torch = _import_torch()
            checkpoints = {}
            for seed, path in zip(seeds, paths):
                with torch.serialization.safe_globals(
                    [torch.torch_version.TorchVersion]
                ):
                    checkpoint = torch.load(
                        path,
                        map_location="cpu",
                        weights_only=True,
                    )
                checkpoints[seed] = checkpoint
        if not isinstance(checkpoints, dict) or set(map(int, checkpoints)) != set(seeds):
            raise ModelArtifactError("GRU artifact does not contain the expected seeds.")
        metadata = self._metadata(symbol, "gru_ensemble", report, validation, paths)
        if package_path.is_file():
            saved_metadata = package.get("metadata", {})
            for key in ("symbol", "family", "dataset_version", "feature_columns"):
                expected = getattr(metadata, key)
                actual = saved_metadata.get(key)
                if key == "feature_columns" and actual is not None:
                    actual = tuple(actual)
                if actual != expected:
                    raise ModelArtifactError(
                        f"Saved GRU metadata mismatch for {key}: {package_path}"
                    )
        normalized: dict[int, dict[str, Any]] = {}
        for seed, checkpoint in checkpoints.items():
            normalized_seed = int(seed)
            if not isinstance(checkpoint, dict):
                raise ModelArtifactError("Invalid GRU checkpoint structure.")
            parameters = checkpoint.get("parameters")
            state_dict = checkpoint.get("state_dict")
            if not isinstance(parameters, dict) or not isinstance(state_dict, dict):
                raise ModelArtifactError("Invalid GRU checkpoint structure.")
            if (
                parameters.get("seed") != normalized_seed
                or parameters.get("sequence_feature_columns")
                != list(metadata.feature_columns)
            ):
                raise ModelArtifactError("GRU checkpoint metadata mismatch.")
            means = np.asarray(parameters.get("scaler_mean"), dtype="float64")
            scales = np.asarray(parameters.get("scaler_scale"), dtype="float64")
            if means.shape != (len(metadata.feature_columns),) or scales.shape != means.shape:
                raise ModelArtifactError("Invalid GRU scaler metadata.")
            build_gru_model(torch, parameters).load_state_dict(state_dict)
            normalized[normalized_seed] = checkpoint
        return GRUEnsembleAdapter(metadata, self.settings, normalized)
