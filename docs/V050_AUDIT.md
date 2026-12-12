# DATANEXIS v0.50 audit

**Audit scope:** source, docs, local file metadata and tests by inspection.
The initial Step 0 audit was read only. After owner approval, Phases 1-6
added the statistics, key-level, bias/Bias Check, Fractal Finder baseline,
deterministic Explainer and per-user persistence slices. Phase 7 API/spec
work now includes implemented selectable indicator routes and frontend
clients/widgets; Phase 8 remains a development-only package.
Both approved Colab pilots (daily bias and Fractal Finder) failed their
retention rules and kept no model weights. No expanded data was downloaded,
and the final-evaluation test file remains excluded. A later desktop UI
snapshot unexpectedly included post-cutoff content; no figures were analyzed,
compared or used, so the holdout-isolation gate cannot be claimed. Frontend
typecheck, tests and build pass. Antigravity's
live-browser QA transcript reports chart pan, wheel zoom, price-axis scaling,
fit/reset, fullscreen/Escape and drawing-tool isolation passing at replay
cutoff 2025-06-30T07:00:00Z, with no console errors or unexpected 4xx/5xx
requests. After reconnect, Codex could not independently repeat those checks
because accessibility access failed; cross-origin toolbar inspection and the
broader browser/accessibility review remain unverified.

## Feature audit

| Feature / sub-part | Status | Evidence | Remaining work |
| --- | --- | --- | --- |
| F1a - Datanexis historical chart, live display, and timeframes | PARTIAL | `frontend/src/chart/KlineChartCanvas.tsx`, `frontend/src/chart/viewport.ts`, `frontend/src/widgets/price-chart.tsx`, `backend/app/api/routes.py` (`GET /symbols/availability`, `GET /candles`), `backend/tests/test_api.py` | KLineCharts has drag pan, cursor-anchored wheel zoom, price-axis scaling, recent/all/reset controls, and fullscreen. `/symbols/availability` reports installed timeframes and candle-close bounds only through the validation cutoff; its synthetic test uses a later-month sentinel. The UI currently still needs integration and display verification. Candle requests retain path-free 404 states for missing data. Antigravity's gesture report passed at a safe cutoff; independent current browser review remains blocked by the stale preview. |
| F1a — drawing tools, editing, undo/redo, and per-user saving | PARTIAL | `frontend/src/drawings/types.ts`, `frontend/src/drawings/history.ts`, `frontend/src/features/drawings/DrawingPanel.tsx`, `backend/app/api/routes.py` (`/account/data/drawings`) | Trend, ray, horizontal/vertical, channel, Fibonacci, rectangle, text, and measure are present. The owner approved geometry-only Long/Short annotations on 2026-12-08; Antigravity implementation and browser verification remain. Existing drawings are editable, undoable, redoable, and saved per user/symbol/timeframe. |
| F1a - selectable backend indicators and theme presets | PARTIAL | `backend/app/services/indicator_api.py`, `backend/app/api/routes.py` (`/indicators`, `/indicators/series`, `/explain/indicators`), `backend/tests/test_indicator_api.py`, `frontend/src/features/indicators/IndicatorsDialog.tsx`, `frontend/src/api/client.ts` | Six backend indicators, validated parameters, closed-candle series, explanations, and indicator-set account storage are implemented. The live frontend calls the registry/series/explanation routes and saves per-market sets. Focused API tests and frontend checks pass; independent browser review remains. Four canvas themes and four candle presets exist. |
| F1b - free TradingView Advanced Chart option | PARTIAL | `frontend/src/chart/TradingViewAdvancedChart.tsx`, `frontend/src/chart/tradingview.ts`, `frontend/src/widgets/price-chart.tsx`, `frontend/src/__tests__/tradingview.test.ts` | Symbol/timeframe/theme-only payload, visible side-toolbar configuration, exact boundary label, attribution, offline fallback/retry, and pending-script lifecycle have source and test coverage. Antigravity reported delayed-load Chromium checks passing; direct visual inspection of the cross-origin toolbar remains unavailable. |
| F2 - Fractal Finder with top matches and outcomes | PARTIAL | `backend/app/api/routes.py` (`GET /fractals`), `backend/app/services/fractals.py`, `frontend/src/widgets/fractals.tsx`, `frontend/src/api/client.ts`, `backend/tests/test_fractals.py` | The backend returns z-normalized non-overlapping 48-bar matches, 24-bar ATR-scaled paths, up/down quantile groups and historical-only labels. The bounded CNN/Euclidean/DTW comparison completed; CNN retention failed for both symbols, so no weights were kept. The deterministic baseline and frontend widget are present; browser review remains. |
| F3 - daily bias at the day open | PARTIAL | `backend/app/services/bias.py`, `backend/app/api/routes.py` (`GET /bias/daily`), `frontend/src/widgets/bias-research.tsx`, `backend/tests/test_bias.py` | Causal day-open features and train-fitted base-rate/persistence validation baselines are implemented. Live API reports `model_status=not_trained` and no probability; the Colab candidate failed retention for both symbols and the evaluation split is spent. The frontend surfaces the unavailable-model state; a valid model needs an untouched validation split. |
| F4 - user-defined Bias Check and invalidation | PARTIAL | `backend/app/services/bias.py`, `backend/app/api/routes.py` (`GET /bias/check`), `frontend/src/widgets/bias-research.tsx`, `backend/tests/test_bias.py` | User-entered 1h ideas get ATR targets/invalidation, resolution time, excursions, ambiguous/gap/unresolved states and a same-session comparison. Per-user history is specified through existing owner-scoped `notes` storage, without a backend migration; frontend save/list/delete and browser review remain. |
| F5 - historical time, distance, session and volatility statistics | PARTIAL | `backend/app/services/statistics.py`, `backend/app/api/routes.py` (`GET /statistics/daily`), `frontend/src/widgets/daily-statistics.tsx`, `backend/tests/test_statistics.py` | Closed-1h daily/session/time/target summaries, prior-only volatility filters, Wilson intervals and N<30 states are implemented, and the research widget consumes the API. Browser review remains. |
| F6 - daily P1/P2 pivot zones | PARTIAL | `backend/app/services/key_levels.py`, `backend/app/api/routes.py` (`GET /levels/key`), `frontend/src/widgets/key-levels.tsx`, `backend/tests/test_key_levels.py` | Confirmed daily P1/P2 and pivot-candle zones have causal backend payloads and are rendered by the key-level widget. Browser validation remains. |
| F7 - 4h/1d volume profile and reaction score | PARTIAL | `backend/app/services/volume_profile.py`, `backend/app/services/profile_reactions.py`, `backend/app/api/routes.py` (`GET /levels/profile/reactions`), `backend/tests/test_profile_reactions.py` | Deterministic POC/VAH/VAL and causal, two-day rolling reaction snapshots are implemented with a 0.5 ATR favorable threshold, 0.25 ATR close-through, unresolved/gap states, N and Wilson interval threshold. Protocol v1.2 freezes the rule. Antigravity display integration and browser review remain. |
| F8 - Fibonacci evidence levels with checkboxes and labels | PARTIAL | `backend/app/services/key_levels.py`, `backend/app/api/routes.py` (`GET /levels/key`), `frontend/src/widgets/key-levels.tsx`, `backend/tests/test_key_levels.py` | Evidence-based 0.5/0.618/0.75 retracements and optional ratios include confirmed source ranges; the widget has visibility checkboxes and labels. Browser validation remains. |
| F9 - validated explainer with fallback | DONE for the approved v0.50 scope | `backend/app/services/narration/explainer.py`, `backend/tests/test_explainer.py`, `GET /explain`, `docs/explainer_glossary.yaml`, and `docs/frontend/API_CONTRACT.md` | The owner accepted the deterministic template plus numeric validator as the v0.50 default; a trained narrator is optional and deferred. Templates cover evidence, validated statistics, levels/Fibonacci, and daily-bias status. Mismatched or incomplete context falls back safely, unsupported numbers are rejected, and advice wording is blocked. |
| F10 - accounts, saved data, Model Lab, replay, layout, evidence and disclaimer | PARTIAL | `backend/app/schemas/auth.py`, `backend/app/services/authentication.py`, `backend/app/api/routes.py`, `frontend/src/App.tsx`, `frontend/src/features/account/AccountPanel.tsx`, `frontend/src/features/model-lab/ModelLabPanel.tsx` | Login/admin creation, owner-scoped JSON categories, export, deletion, indicator-set save/load, Model Lab, replay, layouts and disclaimers exist. Notes, reading history and watchlist persistence remain incomplete; final browser/accessibility review remains. |
| F11 - release versioning and GitHub release workflow | PARTIAL | `.github/workflows/ci.yml`, `VERSION`, `CHANGELOG.md`, `docs/V050_RELEASE_CHECKLIST.md`, tag `v0.10`, branch `release/v0.50` | Development version `0.50.0-dev`, changelog and blocker-aware checklist are prepared. CI and local test instructions exclude the locked final-evaluation file. Keep the real v0.50 tag, pull request and GitHub Release withheld until validation and owner review gates pass. |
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
  The lab PC GPU remains unverified. On 2026-12-08, the CPU-only daily-bias
  training cell ran for 37 seconds; the bounded Fractal Finder CPU pilot ran
  for 122.665 seconds. Its runner estimated 0.0027 units for training.
  Colab displayed 199.97 at pilot preflight, 199.96 while active, and 199.95
  after deletion. These rounded balances are not an exact charge record.
  Colab now shows zero active sessions, approximately 0 units/hour and no
  connected runtime. Neither run used a GPU/TPU.
- Backend tests cover API, ingestion/validation, features, pivots, zones,
  analogs, leakage, model API, explainer, training preparation, splits and auth.
  New bias/Colab tests cover label-day feature isolation, validation splits and
  baselines, export hashing/split guards, as-of truncation, outcome ties, gaps,
  and locked-date rejection. Frontend tests cover API clients/errors,
  registries, drawings, mock guards and TradingView symbol/timeframe mappings.
  The Phase 3/Colab-preparation broad run passed 115 backend tests with
  `backend/tests/test_final_evaluation.py` excluded. The latest full local suite
  passed 155 tests with that file excluded. The guarded file was not run or
  inspected.
- The active branch is `release/v0.50`, created from `feature/frontend` at
  `30625fa` (`v0.10`). Existing uncommitted user files were preserved. The
  Phase 1 change scope is isolated from those user files.

## Current dashboard

Source review shows a React/Vite dashboard with the top symbol/timeframe and
live controls, the Datanexis/TradingView chart tabs, evidence widgets, Model Lab,
account panel, replay, theme/layout controls and disclaimer footer. The
Antigravity conversation records live chart interaction checks passing, but
Codex could not independently repeat them after the accessibility host failed.
Narrow-viewport/accessibility review and direct visual inspection of the
cross-origin TradingView toolbar remain outstanding. A read-only
`GET /levels/key` check at the 2025-06-30T07:00:00Z cutoff returned that exact
`as_of` and May as the previous month. The embedded preview also showed a
2025-07-01T00:00:00Z marker, so its active app instance and cutoff still need
reconciliation before claiming safe-date browser validation. Do not treat the older
`docs/PLAN_60.md` browser-validation claims as validation of the later
TradingView tab.

During a desktop UI inventory on 2026-12-09, an Antigravity accessibility
snapshot unexpectedly included a stale preview containing post-cutoff content.
Inspection stopped immediately; no figures were analyzed, compared, or used in
decisions. The no-exposure gate cannot be claimed, and the preview must be
closed or replaced before any further browser verification.

## Audit process note

A broad source search used the word `final` across `backend/tests`; it may have
returned source lines from `test_final_evaluation.py`. No test was executed, no
test data was opened, and no evaluation result from that file was used in this
audit. That file is excluded from further inspection.
