# Datanexis

An AI-assisted technical analysis dashboard for BTC/USDT and ETH/USDT, where Python calculates every number and text only explains validated results.

## Backend setup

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

## Run the application

Start the API from the project root in **Terminal 1**:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload
```

The API is available at `http://127.0.0.1:8000`; its interactive API reference is at `http://127.0.0.1:8000/docs`. Check `http://127.0.0.1:8000/health` for the health response.

Install and start the React dashboard from the `frontend` folder in **Terminal 2**:

```powershell
Set-Location frontend
npm ci
npm run dev
```

`npm ci` is needed for the initial install and after changing the lockfile. The dashboard is at `http://127.0.0.1:5173` and proxies API requests to the local backend. Use Node.js 22.12 or later. Do not expose the development API to an untrusted network.

Model/data endpoints require the ignored local datasets and model artifacts described above. Copy only approved data and artifacts into their configured paths; do not commit them, account databases, `.env`, or secrets. Live Binance candles are optional, public display-only chart updates; they never change evidence calculations.

Run frontend verification from `frontend`:

```powershell
npm run typecheck
npm run build
```

Run backend tests from the project root:

```powershell
.\.venv\Scripts\python.exe -m pytest -q --ignore=backend/tests/test_final_evaluation.py
```

For developer extension guidance, see [docs/EXTENDING.md](docs/EXTENDING.md). For common setup and runtime errors, see [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Model API

- `GET /model/predict?symbol=BTC%2FUSDT&timeframe=1h&family=gru_ensemble` returns the probability for a higher close after the configured four-candle horizon, the local model version, a calibration note and feature-driver evidence. Supported families are `logistic_regression`, `lightgbm` and `gru_ensemble`. An optional UTC `t` parameter requests an as-of prediction; only closed candles are used.
- `GET /model/validation?symbol=BTC%2FUSDT` exports validation-only metrics and bootstrap intervals for the Model Lab.
- `GET /explain?symbol=BTC%2FUSDT&timeframe=1h` returns deterministic, glossary-backed explanations from validated evidence. The explainer rejects unsupported numbers and advice wording, falling back to a safe message if validation fails.

Model/data version mismatches and missing artifacts fail explicitly. Probabilities are uncalibrated research outputs, explanations describe model behavior rather than causality, and the endpoints are not trading advice.

**Status:** P-A through P-E are complete. P-F has a build-verified React dashboard and Model Lab, with the remaining UI limitations tracked in [docs/PLAN_60.md](docs/PLAN_60.md). P-G setup, extension, troubleshooting and CI documentation is in place.
