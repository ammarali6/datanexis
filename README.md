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

Training and tuning remain restricted to the approved Colab workflow in `AGENTS.md`; do not train on this project laptop. API development, tests and inference can run locally. Model inference uses the CPU. For a real-artifact smoke test, copy approved artifacts, validation reports, dataset manifest and cleaned market data into the corresponding local paths. Never copy the locked final test or commit private artifacts.

Public accounts use Supabase Auth. Set `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY` in the ignored `frontend/.env.local`, and set
`SUPABASE_URL` in `backend/.env` (copy the root `.env.example` first). Apply the RLS schema and complete
the email/signing-key setup in [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).
Run `npm run check:env` from `frontend` to validate configuration without
printing values. The retired FastAPI/SQLite account routes are not active; do
not run their legacy account migration. See [docs/ACCOUNTS.md](docs/ACCOUNTS.md)
for the current identity and saved-data boundary.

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
