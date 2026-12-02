# Datanexis

An AI-assisted technical analysis dashboard for BTC/USDT and ETH/USDT, where Python calculates every number and text only explains validated results.

## Setup

Create a virtual environment:

```powershell
python -m venv .venv
```

Activate it:

```powershell
.\.venv\Scripts\Activate.ps1
```

Install dependencies:

```powershell
pip install -r backend/requirements.txt
```

To load the GRU ensemble, install a PyTorch build compatible with the machine as described in `ml/requirements-training.txt`. Model artifacts are read from `paths.models` in `config/settings.yaml` (default: `ml/results/models`). Validation reports are read from `ml/results/validation_scores_<SYMBOL>.json`. Neither artifacts nor reports are committed.

Training and tuning remain restricted to the lab PC. API development, tests and inference can run on a laptop; model inference uses the CPU. For a real-artifact smoke test, copy the trained model artifacts, validation reports, dataset manifest and required cleaned market data from the lab PC into the corresponding local project paths. No retraining or final-test run is needed for this check.

For local accounts, copy `.env.example` to `.env`, set a private random `DATANEXIS_ADMIN_BOOTSTRAP_TOKEN`, then apply the account database migration:

```powershell
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
```

The local account API uses Argon2id password hashes and hashed, rotating bearer-token sessions. Account creation is admin-only after the one-time bootstrap. See [docs/ACCOUNTS.md](docs/ACCOUNTS.md) for setup, API usage, export and backup.

Start the API from the project root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload
```

## Model API

- `GET /model/predict?symbol=BTC%2FUSDT&timeframe=1h&family=gru_ensemble` returns the probability for a higher close after the configured four-candle horizon, the local model version, a calibration note and feature-driver evidence. Supported families are `logistic_regression`, `lightgbm` and `gru_ensemble`. An optional UTC `t` parameter requests an as-of prediction; only closed candles are used.
- `GET /model/validation?symbol=BTC%2FUSDT` exports validation-only metrics and bootstrap intervals for the Model Lab.
- `GET /explain?symbol=BTC%2FUSDT&timeframe=1h` returns deterministic, glossary-backed explanations from validated evidence. The explainer rejects unsupported numbers and advice wording, falling back to a safe message if validation fails.

Model/data version mismatches and missing artifacts fail explicitly. Probabilities are uncalibrated research outputs, explanations describe model behavior rather than causality, and the endpoints are not trading advice.

**Status:** Phases P-A through P-E are complete. P-F frontend delivery and P-G final documentation/quality work remain.
