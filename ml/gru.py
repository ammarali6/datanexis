from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from app.core.config import Settings
from ml.sequences import (
    SEQUENCE_FEATURE_COLUMNS,
    build_sequence_batch,
    scale_sequence_batches,
)


def build_gru_model(torch: Any, parameters: dict[str, Any]) -> Any:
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


def require_cuda() -> Any:
    try:
        import torch
    except ImportError as error:
        raise RuntimeError(
            "PyTorch is not installed. Verify lab GPU/driver/CUDA compatibility "
            "before installing a matching PyTorch build."
        ) from error
    if not torch.cuda.is_available():
        raise RuntimeError(
            "A CUDA-enabled GPU is required for GRU training; no CPU fallback is used."
        )
    return torch


def train_gru(
    all_features: pd.DataFrame,
    train_rows: pd.DataFrame,
    validation_rows: pd.DataFrame,
    settings: Settings,
    window_size: int = 48,
    hidden_size: int = 32,
    layers: int = 1,
    dropout: float = 0.1,
    learning_rate: float = 1e-3,
    batch_size: int = 128,
    max_epochs: int = 50,
    patience: int = 5,
    seed: int | None = None,
) -> tuple[np.ndarray, Any, dict[str, Any]]:
    torch = require_cuda()
    if layers not in (1, 2):
        raise ValueError("GRU layer count must be one or two.")
    if max_epochs <= 0 or patience <= 0 or batch_size <= 0:
        raise ValueError("GRU epochs, patience, and batch size must be positive.")

    train_batch = build_sequence_batch(
        all_features,
        train_rows,
        window_size=window_size,
        settings=settings,
    )
    validation_batch = build_sequence_batch(
        all_features,
        validation_rows,
        window_size=window_size,
        settings=settings,
    )
    scaler, train_batch, validation_batch = scale_sequence_batches(
        train_batch,
        validation_batch,
    )
    train_labels = train_batch.labels
    if np.unique(train_labels).size != 2:
        raise ValueError("GRU training sequences must contain both label classes.")

    training_seed = settings.random_seed if seed is None else seed
    torch.manual_seed(training_seed)
    torch.cuda.manual_seed_all(training_seed)
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False
    device = torch.device("cuda")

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

        def forward(self, values):
            output, _ = self.recurrent(values)
            return self.output(self.dropout(output[:, -1, :])).squeeze(-1)

    model = GRUClassifier().to(device)
    positive_count = int(train_labels.sum())
    negative_count = len(train_labels) - positive_count
    positive_share = positive_count / len(train_labels)
    positive_weight = None
    if positive_share > 0.55 or positive_share < 0.45:
        positive_weight = negative_count / positive_count
    positive_weight_tensor = (
        None
        if positive_weight is None
        else torch.tensor([positive_weight], dtype=torch.float32, device=device)
    )
    training_loss = torch.nn.BCEWithLogitsLoss(pos_weight=positive_weight_tensor)
    optimizer = torch.optim.Adam(model.parameters(), lr=learning_rate)

    train_tensor = torch.tensor(train_batch.values, dtype=torch.float32)
    label_tensor = torch.tensor(train_labels, dtype=torch.float32)
    generator = torch.Generator().manual_seed(training_seed)
    loader = torch.utils.data.DataLoader(
        torch.utils.data.TensorDataset(train_tensor, label_tensor),
        batch_size=batch_size,
        shuffle=True,
        generator=generator,
    )
    validation_tensor = torch.tensor(
        validation_batch.values,
        dtype=torch.float32,
        device=device,
    )
    validation_labels = torch.tensor(
        validation_batch.labels,
        dtype=torch.float32,
        device=device,
    )

    best_loss = float("inf")
    best_state: dict[str, Any] | None = None
    best_epoch = 0
    epochs_without_improvement = 0
    for epoch in range(1, max_epochs + 1):
        model.train()
        for batch_values, batch_labels in loader:
            batch_values = batch_values.to(device)
            batch_labels = batch_labels.to(device)
            optimizer.zero_grad(set_to_none=True)
            logits = model(batch_values)
            loss = training_loss(logits, batch_labels)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            optimizer.step()

        model.eval()
        with torch.no_grad():
            validation_logits = model(validation_tensor)
            validation_loss = float(
                torch.nn.functional.binary_cross_entropy_with_logits(
                    validation_logits,
                    validation_labels,
                ).item()
            )
        if validation_loss < best_loss:
            best_loss = validation_loss
            best_epoch = epoch
            best_state = {
                name: value.detach().cpu().clone()
                for name, value in model.state_dict().items()
            }
            epochs_without_improvement = 0
        else:
            epochs_without_improvement += 1
            if epochs_without_improvement >= patience:
                break

    if best_state is None:
        raise RuntimeError("GRU training completed without a finite validation result.")
    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        probabilities = torch.sigmoid(model(validation_tensor)).cpu().numpy()

    device_properties = torch.cuda.get_device_properties(0)
    parameters = {
        "window_size": window_size,
        "seed": training_seed,
        "hidden_size": hidden_size,
        "layers": layers,
        "dropout": dropout,
        "learning_rate": learning_rate,
        "batch_size": batch_size,
        "max_epochs": max_epochs,
        "patience": patience,
        "gradient_clip_norm": 1.0,
        "positive_class_weight": positive_weight,
        "best_epoch": best_epoch,
        "best_validation_log_loss": best_loss,
        "sequence_feature_columns": list(SEQUENCE_FEATURE_COLUMNS),
        "scaler_mean": scaler.mean_.tolist(),
        "scaler_scale": scaler.scale_.tolist(),
        "device": "cuda",
        "gpu_name": device_properties.name,
        "gpu_memory_bytes": int(device_properties.total_memory),
        "torch_version": torch.__version__,
    }
    return probabilities, model, parameters


def save_gru_artifact(
    model: Any,
    parameters: dict[str, Any],
    path: Path,
) -> None:
    torch = require_cuda()
    path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "state_dict": {
                name: value.detach().cpu()
                for name, value in model.state_dict().items()
            },
            "parameters": parameters,
        },
        path,
    )
