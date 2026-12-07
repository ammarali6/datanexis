# DATANEXIS v0.50 audit

**Audit scope:** source, docs, local file metadata, tests by inspection, and
available compute. The initial Step 0 audit was read only. After the owner
approved Step 2, the Phase 1 daily statistics backend and API contract were
added; 91 backend tests passed with the guarded final-evaluation file excluded.
No model was trained and no dataset was downloaded. The new TradingView chart
tab was reviewed in source; interactive browser inspection was unavailable
because the browser access host was unavailable.

## Feature audit

| Feature / sub-part | Status | Evidence | Remaining work |
| --- | --- | --- | --- |
| F1a — Datanexis historical chart, live display, and timeframes | PARTIAL | `frontend/src/chart/KlineChartCanvas.tsx`, `frontend/src/chart/binanceLive.ts`, `backend/app/api/routes.py` (`GET /candles`), `config/settings.yaml` | UI supports 5m/15m/1h/4h/1d and separates forming live bars, but local 5m candles are absent and 15m derived features are absent. Verify the missing-data states in the UI. |
| F1a — drawing tools, editing, undo/redo, and per-user saving | PARTIAL | `frontend/src/drawings/types.ts`, `frontend/src/drawings/history.ts`, `frontend/src/features/drawings/DrawingPanel.tsx`, `backend/app/api/routes.py` (`/account/data/drawings`) | Trend, ray, horizontal/vertical, channel, Fibonacci, rectangle, text, and measure are present; Long/Short position drawings are missing. Existing drawings are editable, undoable, redoable, and saved per user/symbol/timeframe. |
| F1a — selectable backend indicators and theme presets | PARTIAL | `frontend/src/features/indicators/IndicatorsDialog.tsx`, `frontend/src/themes/registry.ts`, `docs/frontend/BACKEND_REQUESTS.md` BR-1–BR-4 | Four canvas themes and four candle presets exist. Configurable server registry, parameterized series, indicator explanations, and persistent indicator sets are still proposals, not implemented APIs. |
| F1b — free TradingView Advanced Chart option | DONE | `frontend/src/chart/TradingViewAdvancedChart.tsx`, `frontend/src/chart/tradingview.ts`, `frontend/src/widgets/price-chart.tsx`, commit `30625fa`, tag `v0.10` | Source maps both symbols, all five intervals and light/dark theme, leaves the side toolbar visible, keeps attribution, displays the requested label and has a script error/timeout fallback. Browser rendering and offline behavior were not visually verified. |
| F2 — Fractal Finder with top matches and outcomes | PARTIAL | `backend/app/api/routes.py` (`GET /analogs`), `backend/app/services/analogs/`, `ml/results/analog_scaler_capped.json`, `backend/tests/test_analogs.py` | A scaled k-nearest-neighbour historical analog baseline returns matches and forward returns with a Wilson interval. There is no learned similarity/path comparator, bullish/bearish path grouping, or median/percentile path projection on the chart. |
| F3 — daily bias at the day open | PARTIAL | `backend/app/api/routes.py` (`GET /model/predict`, `/model/validation`), `ml/registry.py`, `ml/results/validation_scores_*.json` | A 1h, four-candle direction model exists. It is not a daily-open feature set/target and does not produce the requested daily calibrated bias with daily sample count. |
| F4 — user-defined Bias Check and invalidation | MISSING | No matching API route or service found; account `notes` is generic JSON storage only. | Define idea time/level, target, invalidation, resolution horizon, adverse excursion and conditional historical comparison; implement and test the service/API. |
| F5 — historical time, distance, session and volatility statistics | PARTIAL | `backend/app/services/statistics.py`, `backend/app/api/routes.py` (`GET /statistics/daily`), `backend/tests/test_statistics.py`, and the updated `docs/frontend/API_CONTRACT.md` provide closed-1h day/session/time/target summaries, prior-only volatility filters, Wilson intervals and N<30 handling. | Antigravity still needs to render the API; verify the agreed definitions against the owner's product review before release. |
| F6 — daily P1/P2 pivot zones | PARTIAL | `backend/app/services/features/pivots.py`, `backend/app/services/features/structure.py`, `backend/tests/test_pivots_structure.py` | Confirmed generic five-bar pivots support structure; the approved default is P1 as the first confirmed pivot after UTC day open and P2 as the next confirmed pivot of the opposite type. Sequencing and P1/P2 zones are not implemented. |
| F7 — 4h/1d volume profile and reaction score | PARTIAL | `backend/app/services/features/levels.py`, evidence schema `backend/app/schemas/evidence.py` | Previous-week high/low/close and pivot zones exist. Deterministic POC/VAH/VAL/volume nodes, configurable ranges, level labels, a reaction definition and trained reaction score are absent. |
| F8 — Fibonacci evidence levels with checkboxes and labels | PARTIAL | Fibonacci user drawing in `frontend/src/drawings/types.ts`; no corresponding backend fields/API or level selection panel found | A user-authored Fibonacci retracement exists. Evidence-backed 0.5/0.618/0.75 (and optional) levels, visibility selection, and explicit range/source labels remain to be built. |
| F9 — trained explainer with validated fallback | PARTIAL | `backend/app/services/narration/explainer.py`, `backend/tests/test_explainer.py`, `/explain` | Deterministic glossary/templates, numeric validation, advice wording checks and a safe fallback exist. No trained/fine-tuned language model or evidence-based daily bias suggestion exists. |
| F10 — accounts, saved data, Model Lab, replay, layout, evidence and disclaimer | PARTIAL | `backend/app/schemas/auth.py`, `backend/app/api/routes.py` account routes, `frontend/src/App.tsx`, `frontend/src/features/account/AccountPanel.tsx`, `frontend/src/features/model-lab/ModelLabPanel.tsx`, `frontend/src/components/DisclaimerFooter.tsx` | Login/admin creation and owner-scoped generic JSON categories exist; drawings, layouts, preferences, replay, Model Lab, evidence panels and disclaimer exist. `indicator_sets` is not an accepted category; notes, reading history and watchlist persistence are not fully wired through the UI. |
| F11 — release versioning and GitHub release workflow | PARTIAL | `.github/workflows/ci.yml`, Git tag `v0.10`, branch `release/v0.50` based on `30625fa` | CI already runs backend pytest and frontend typecheck/build. `VERSION`, `CHANGELOG.md`, release checklist, v0.50 tag, GitHub Release and release PR are absent. |
| F12 — expanded history and symbols | PARTIAL | `config/settings.yaml`, local `data/raw`, `data/cleaned`, `data/derived`, `ml/results` | Local data version is `2026-11-28`; raw/cleaned/derived total about 118.3 MiB. Cleaned data has BTCUSDT and ETHUSDT, 15m/1h/4h/1d from 2021-01 through 2026-11. Derived features exist for 1h/4h/1d, not 15m. No 5m partition or added symbols exist. Ask before any download. |

## Training and local data inventory

- Training and data-preparation code exists in `ml/dataset.py`, `ml/features.py`,
  `ml/training.py`, `ml/training_data.py`, `ml/splits.py`, `ml/sequences.py`,
  `ml/gru.py`, `ml/registry.py`, and `ml/final_evaluation.py`.
- Local ignored artifacts include BTCUSDT and ETHUSDT logistic-regression and
  LightGBM models, five GRU seed checkpoints per symbol, validation score JSONs,
  and analog scaler JSONs. Only the analog scaler JSONs are Git-tracked; model
  weights and validation reports are ignored local files.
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
  The lab PC GPU and available Colab hardware were not verifiable here.
- Backend tests cover API, ingestion/validation, features, pivots, zones,
  analogs, leakage, model API, explainer, training preparation, splits and auth.
  Frontend tests cover API clients/errors, registries, drawings, mock guards and
  TradingView symbol/timeframe mappings. During Phase 1, 91 backend tests
  passed with `backend/tests/test_final_evaluation.py` excluded. The guarded
  file was not run or inspected.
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
