# DATANEXIS v0.50 audit

**Audit scope:** source, docs, local file metadata, tests by inspection, and
available compute. The initial Step 0 audit was read only. After the owner
approved implementation, the Phase 1 statistics, Phase 2 key-level APIs, the
Phase 3 daily-bias baseline/Bias Check APIs, the Phase 4 Fractal Finder
baseline, the Phase 5 deterministic Explainer context, and Phase 6 per-user
indicator-set persistence were added; the Phase 7 specification and Phase 8
development-release package are prepared. One approved
daily-bias classifier experiment completed on Colab CPU; it failed the
predeclared retention rule, so no model artifact was kept. No expanded dataset
was downloaded and the locked holdout was not accessed. The guarded
final-evaluation file remains excluded from all test runs. The new TradingView
chart tab was reviewed in source; interactive browser inspection was
unavailable because the browser access host was unavailable.

## Feature audit

| Feature / sub-part | Status | Evidence | Remaining work |
| --- | --- | --- | --- |
| F1a — Datanexis historical chart, live display, and timeframes | PARTIAL | `frontend/src/chart/KlineChartCanvas.tsx`, `frontend/src/chart/binanceLive.ts`, `backend/app/api/routes.py` (`GET /candles`), `config/settings.yaml` | UI supports 5m/15m/1h/4h/1d and separates forming live bars, but local 5m candles are absent and 15m derived features are absent. Verify the missing-data states in the UI. |
| F1a — drawing tools, editing, undo/redo, and per-user saving | PARTIAL | `frontend/src/drawings/types.ts`, `frontend/src/drawings/history.ts`, `frontend/src/features/drawings/DrawingPanel.tsx`, `backend/app/api/routes.py` (`/account/data/drawings`) | Trend, ray, horizontal/vertical, channel, Fibonacci, rectangle, text, and measure are present; Long/Short position drawings are missing. Existing drawings are editable, undoable, redoable, and saved per user/symbol/timeframe. |
| F1a — selectable backend indicators and theme presets | PARTIAL | `frontend/src/features/indicators/IndicatorsDialog.tsx`, `frontend/src/themes/registry.ts`, `docs/frontend/BACKEND_REQUESTS.md` BR-1–BR-4 | Four canvas themes and four candle presets exist. Configurable server registry, parameterized series, and indicator explanations remain proposed APIs. Generic per-user `indicator_sets` storage is implemented, but registry validation and frontend integration remain. |
| F1b — free TradingView Advanced Chart option | DONE | `frontend/src/chart/TradingViewAdvancedChart.tsx`, `frontend/src/chart/tradingview.ts`, `frontend/src/widgets/price-chart.tsx`, commit `30625fa`, tag `v0.10` | Source maps both symbols, all five intervals and light/dark theme, leaves the side toolbar visible, keeps attribution, displays the requested label and has a script error/timeout fallback. Browser rendering and offline behavior were not visually verified. |
| F2 — Fractal Finder with top matches and outcomes | PARTIAL | `backend/app/api/routes.py` (`GET /fractals`), `backend/app/services/fractals.py`, `backend/app/services/history.py` (`load_analysis_features`), `backend/tests/test_fractals.py`, protocol 0.9 | The backend now returns z-normalized non-overlapping 48-bar matches, 24-bar ATR-scaled paths, up/down q25/median/q75 groups and an explicit historical-only label. The loader caps at validation and does not open later partitions. DTW sensitivity comparison, learned-path comparison/model, and Antigravity chart rendering remain. |
| F3 — daily bias at the day open | PARTIAL | `backend/app/services/bias.py` (`build_daily_bias_rows`, `build_daily_bias`), `backend/app/api/routes.py` (`GET /bias/daily`), `backend/tests/test_bias.py`, ignored run metrics `ml/results/daily_bias_20261207T192232Z-fe234890.json` | Causal day-open features and train-fitted base-rate/previous-day persistence baselines with Wilson/bootstrap intervals are implemented. One calibrated logistic-regression experiment used the first half of validation for calibration and the later half for evaluation, but failed the paired Brier retention rule against both baselines for both symbols. No model artifact was retained or integrated, so the API continues to serve its baseline output. |
| F4 — user-defined Bias Check and invalidation | PARTIAL | `backend/app/services/bias.py` (`build_bias_check`, `_resolve_path`), `backend/app/api/routes.py` (`GET /bias/check`), `backend/tests/test_bias.py` | User-entered 1h ideas get ATR targets/invalidation, resolution time, excursions, ambiguous/gap/unresolved states and a same-session historical comparison. Persistence is deferred to Phase 6; validation and UI integration remain. |
| F5 — historical time, distance, session and volatility statistics | PARTIAL | `backend/app/services/statistics.py`, `backend/app/api/routes.py` (`GET /statistics/daily`), `backend/tests/test_statistics.py`, and the updated `docs/frontend/API_CONTRACT.md` provide closed-1h day/session/time/target summaries, prior-only volatility filters, Wilson intervals and N<30 handling. | Antigravity still needs to render the API; verify the agreed definitions against the owner's product review before release. |
| F6 — daily P1/P2 pivot zones | PARTIAL | `backend/app/services/key_levels.py`, `backend/app/api/routes.py` (`GET /levels/key`), `backend/tests/test_key_levels.py` | Confirmed daily P1/P2 and pivot-candle zones now have causal backend payloads. Antigravity display and browser validation remain. |
| F7 — 4h/1d volume profile and reaction score | PARTIAL | `backend/app/services/volume_profile.py`, `backend/app/schemas/levels.py`, `backend/tests/test_key_levels.py` | Deterministic POC/VAH/VAL, configurable bins/value area, local volume nodes, source coverage and conservation are implemented. A trained reaction score remains a separately gated job; Antigravity display remains. |
| F8 — Fibonacci evidence levels with checkboxes and labels | PARTIAL | `backend/app/services/key_levels.py`, `backend/app/api/routes.py` (`GET /levels/key`), `backend/tests/test_key_levels.py` | Evidence-based 0.5/0.618/0.75 retracements and optional ratios include confirmed source ranges. Frontend visibility checkboxes/display remain. |
| F9 - trained explainer with validated fallback | PARTIAL | `backend/app/services/narration/explainer.py`, `backend/tests/test_explainer.py`, `GET /explain`, `docs/explainer_glossary.yaml`, and `docs/frontend/API_CONTRACT.md` | Deterministic templates cover evidence plus validated daily statistics, key levels/Fibonacci, and daily-bias baseline status for 1h requests. Numeric allow-list checks span every included source payload; malformed, mismatched symbol/as-of, or mismatched dataset-version context falls back safely, and advice wording is rejected. No trained/fine-tuned language model or integrated trained probability exists. Eight focused explainer tests pass. |
| F10 — accounts, saved data, Model Lab, replay, layout, evidence and disclaimer | PARTIAL | `backend/app/schemas/auth.py`, `backend/app/services/authentication.py`, `backend/app/api/routes.py` account routes, `backend/tests/test_auth_api.py`, `frontend/src/App.tsx`, `frontend/src/features/account/AccountPanel.tsx`, `frontend/src/features/model-lab/ModelLabPanel.tsx`, `frontend/src/components/DisclaimerFooter.tsx` | Login/admin creation, generic owner-scoped JSON categories, export, and account deletion exist. `indicator_sets` is accepted, exported, and uses the existing 256 KiB payload limit; focused API tests cover cross-user isolation and payload rejection. Typed registry validation and UI integration remain. Notes, reading history, and watchlist persistence are not fully wired through the UI. |
| F11 - release versioning and GitHub release workflow | PARTIAL | `.github/workflows/ci.yml`, `VERSION`, `CHANGELOG.md`, `docs/V050_RELEASE_CHECKLIST.md`, Git tag `v0.10`, branch `release/v0.50` | Development version `0.50.0-dev`, changelog and a blocker-aware release checklist are prepared. CI and the documented local pytest command explicitly exclude the locked final-evaluation file. The real v0.50 tag, pull request and GitHub Release remain withheld because required validation, frontend integration and owner review are incomplete. |
| F12 — expanded history and symbols | PARTIAL | `config/settings.yaml`, local `data/raw`, `data/cleaned`, `data/derived`, `ml/results` | Local data version is `2026-11-28`; raw/cleaned/derived total about 118.3 MiB. Cleaned data has BTCUSDT and ETHUSDT, 15m/1h/4h/1d from 2021-01 through 2026-11. Derived features exist for 1h/4h/1d, not 15m. No 5m partition or added symbols exist. Ask before any download. |

## Training and local data inventory

- Training and data-preparation code exists in `ml/dataset.py`, `ml/features.py`,
  `ml/training.py`, `ml/training_data.py`, `ml/splits.py`, `ml/sequences.py`,
  `ml/gru.py`, `ml/registry.py`, and `ml/final_evaluation.py`.
- Local ignored artifacts include BTCUSDT and ETHUSDT logistic-regression and
  LightGBM models, five GRU seed checkpoints per symbol, validation score JSONs,
  analog scaler JSONs, and the daily-bias Colab run metrics JSON. Only the analog
  scaler JSONs are Git-tracked; model weights and validation reports are ignored
  local files. The daily-bias run retained no model artifact.
- Local data inventory: raw 24.59 MiB, cleaned 24.68 MiB, derived 69.01 MiB.
  `data/cleaned/manifest.json` reports dataset version `2026-11-28`. The cleaned
  monthly partition names show coverage through 2026-11. 5m is configured but
  unavailable locally; derived 15m data is unavailable.
- `docs/PLAN_60.md` records that a one-time final holdout evaluation was already
  completed historically. Its report is described as lab-PC-only and is absent
  from this local `ml/results` inventory. Treat that one-time test as spent:
  v0.50 planning and validation must not re-read or re-run the locked split.

## Compute and test coverage

- `nvidia-smi` is not installed or discoverable on this machine. Local PyTorch
  is `2.15.0+cpu`; `torch.cuda.is_available()` is false and device count is 0.
  The lab PC GPU remains unverified. On 2026-12-08, one CPU-only daily-bias
  training cell ran for 37 seconds on Colab. Its UI displayed 200 units before
  and 199.98 after at about 0.08 units/hour while connected; the two-decimal
  balance is rounded, not a precise charge log. The runtime was then deleted;
  Colab displays 199.98 units remaining, 0 active sessions, 0 units/hour and
  no connected runtime. No GPU/TPU was used.
- Backend tests cover API, ingestion/validation, features, pivots, zones,
  analogs, leakage, model API, explainer, training preparation, splits and auth.
  New bias/Colab tests cover label-day feature isolation, validation splits and
  baselines, export hashing/split guards, as-of truncation, outcome ties, gaps,
  and locked-date rejection. Frontend tests cover API clients/errors,
  registries, drawings, mock guards and TradingView symbol/timeframe mappings.
  The Phase 3/Colab-preparation broad run passed 115 backend tests
  with `backend/tests/test_final_evaluation.py` excluded. The guarded file was
  not run or inspected.
- The active branch is `release/v0.50`, created from `feature/frontend` at
  `30625fa` (`v0.10`). Existing uncommitted user files were preserved. The
  Phase 1 change scope is isolated from those user files.

## Current dashboard

Source review shows a React/Vite dashboard with the top symbol/timeframe and
live controls, the Datanexis/TradingView chart tabs, evidence widgets, Model Lab,
account panel, replay, theme/layout controls and disclaimer footer. The React
source was inspected, but no screenshot, narrow-viewport pass, or browser
interaction check could be completed because the browser access host reported
unavailable. Do not treat the older `docs/PLAN_60.md` browser-validation claims
as validation of the later TradingView tab.

## Audit process note

A broad source search used the word `final` across `backend/tests`; it may have
returned source lines from `test_final_evaluation.py`. No test was executed, no
test data was opened, and no evaluation result from that file was used in this
audit. That file is excluded from further inspection.
