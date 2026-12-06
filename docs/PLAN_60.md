# DATANEXIS 60% Implementation Plan

**Status:** P-A through P-E complete; P-F prototype is partially implemented and browser-validated; Antigravity redesign preparation is complete but implementation has not started; P-G setup, extension, troubleshooting and CI work is complete
**Prepared:** 2026-11-30
**Updated:** 2026-12-04
**Scope:** Reach the agreed 60% milestone without claiming that milestone until its acceptance checks pass.

## 1. Verified baseline

The implementation and validation pass verified:

- Historical Binance spot OHLCV for BTC/USDT and ETH/USDT is present at 15m, 1h, 4h and 1d. The 5m timeframe and an in-app safe update action are not present.
- The project has validation, cleaning, manifests and a feature engine for indicators, candle geometry, confirmed pivots, market structure, previous-week levels, fair value gaps, equal levels and support/resistance zones.
- Historical analogue retrieval, spacing rules, Wilson intervals, an ML dataset with 35 scale-free features and chronological split helpers exist.
- The project has FastAPI evidence endpoints, a Streamlit dashboard, and a Vite/React/TypeScript dashboard with a candle chart, evidence panels, replay controls, themes, account access including admin user creation, Model Lab, drawing templates, and saved panel order/visibility. React's production build and typecheck pass.
- The dashboard was browser-checked against the local API and saved artifacts: evidence and the BTC/USDT 1h Model Lab populated; 4h data loaded; replay disabled live mode; theme selection applied; and the public Binance live feed connected. Live mode was turned off after the check.
- Trained supervised models and a final evaluation report remain local-only. Model prediction and validation routes are covered by tests and previously smoke-tested against copied real artifacts for both symbols and all three model families. No training or locked test rerun was performed.
- The full backend suite reports **88 passed**, with one non-blocking Starlette/httpx deprecation warning.
- Dependencies and local run instructions are documented; GitHub Actions now runs backend tests and frontend typecheck/build on Windows runners.
- The 5m dataset still needs separate confirmation/backfill; a selector entry does not imply local 5m history is present. CUDA was verified on the lab PC, not used during this frontend work.
- 2026-12-04: Frontend redesign planning documents and an Antigravity prompt were prepared under `docs/frontend/`. No frontend or backend implementation changes were made for this preparation.
- Binance's official USDⓈ-M Futures open-interest-statistics endpoint currently documents only the latest 30 days. Futures data is therefore deferred from training; reconsider display-only use if requested and verify retention at implementation time.

### Current milestone estimate

The 60% acceptance checklist contains 11 deliverables. Counting each deliverable equally, with complete = 1, partial = 0.5 and missing = 0, the current status is:

| Checklist deliverable | Audit state | Score |
|---|---|---:|
| Five-timeframe data and safe update action | Partial: UI/API support five timeframes, but local 5m history and an in-app safe update action are not verified/implemented | 0.5 |
| Baselines, LightGBM and GRU trained and compared | Complete: train/validation and authorized final holdout evaluation completed | 1 |
| Saved models served by the API | Complete: local artifacts load and return valid predictions for both symbols and all three model families | 1 |
| TreeSHAP and permutation importance | Complete: explanation adapters pass synthetic tests and return feature evidence with real artifacts | 1 |
| Indicator explainer and numerical validator | Complete: reviewed glossary, deterministic templates, numeric/advice validation, safe fallback and dashboard/API integration | 1 |
| Login and per-user stored data | Complete: Argon2id auth, admin bootstrap, rotating sessions, rate limits, scoped storage, export and deletion | 1 |
| Interactive chart, drawings, live data and themes | Partial: chart, replay, drawing edits/import/export, a latest-bar drawing template, four themes and a successful live-feed connection are present | 0.5 |
| Customizable dashboard layout and widget registry | Partial: typed panel registry, account-saved show/hide/up-down ordering and vertical resizing work; drag-and-drop is absent | 0.5 |
| Model Lab page | Partial: validation comparisons, prediction, expected-calibration-error comparison bars and feature-impact bars work; reliability curves are absent | 0.5 |
| Tests green | Complete: 88 passing | 1 |
| Extension documentation | Complete: extension guide and troubleshooting guide added; README and CI updated | 1 |
| **Total** | **9.5 / 11** | **about 86% checklist coverage** |

This is a deliverable-count estimate, not a measure of lines of code, elapsed effort or overall project quality. The existing data and feature foundation is more mature than the checklist ratio suggests.

The milestone is **not yet declared complete**: the checklist remains short of full completion. The partial items above are the remaining known P-F gaps; no missing data, model, or live-feed behavior is inferred from a UI control alone.

## 2. Decisions used for this proposal

Where interview responses were unavailable, this proposal uses the requested pragmatic defaults:

- **Frontend:** React, Vite and TypeScript for the long-term customizable UI; retain Streamlit and its Classic Plotly chart as a working fallback during migration. Node is installed on this workstation; the owner's ability to run it personally remains unconfirmed.
- **Data:** add 5m from 2023-01-01. Build features for 5m, 15m, 1h, 4h and 1d. Keep supervised prediction on 1h and the existing four-candle horizon.
- **Symbols:** keep BTC/USDT and ETH/USDT for this milestone.
- **Futures:** defer open interest/funding from training. Any initial Futures context is display-only and subject to separate source-retention checks.
- **Models:** base-rate and persistence baselines, logistic regression, LightGBM and GRU. Keep the current analogue retrieval as a comparison. LSTM is optional after the core results; Transformer is postponed.
- **Prediction display:** calibrated probability of the positive four-hour outcome with uncertainty and baseline comparison, described as research evidence, never as trade advice.
- **Training:** train/tune only on train/validation data under the predeclared limits. Verify the lab OS, GPU model, VRAM, driver and CUDA before choosing device-specific settings. Use five final seeds for recurrent results if compute/time permit and record any deviation.
- **Explainer:** English, beginner-friendly, rule-based explanation first; optional local Ollama only after hardware and quality checks. Explain on click and offer a chart summary, using only validated payload values and rejecting unsupported numbers with a template fallback.
- **Accounts:** SQLite first, SQLAlchemy and Alembic; username-based, admin-created accounts with admin/user roles; Argon2id password hashes; no email reset unless an email service is approved. Per-user profile/preferences, theme, defaults, drawings, layouts, watchlist, notes and reading history should support export and deletion.
- **Themes and drawings:** four accessible presets—classic green/red, color-blind-safe blue/orange, dark and monochrome. Include undo/redo, lock/hide, object list and saved templates; exclude position/long-short tools.
- **Dashboard:** registry-driven panels, user rearrange/resize/hide of registered panels, with developers adding tested indicator/model code. Start local-first, Docker optional and one demo user; deadlines, lab internet and expected concurrency are still unknown.

These defaults were approved as implementation assumptions where interview responses were unavailable; they are not represented as direct user selections. Revisit them if project-owner feedback changes scope.

## 3. Golden rules and boundaries

1. Python is the source of every numeric value, indicator, zone, pivot, label, prediction and confidence measure. The chart only displays validated values.
2. The forming candle is chart-only, clearly labelled **FORMING**. Features, evidence, zones, analogues and models use closed candles only.
3. Every new feature must be causal and have leakage coverage. Preserve existing leakage tests.
4. The test split is locked. Do not train, tune, compare against or inspect test results. Call `final_test_split()` only after the owner writes the exact words **“run final test”**, and then only once.
5. Hyperparameter tuning is limited to validation data and a fixed, logged search. Keep fixed seeds and report actual results, including results that fail to beat baselines.
6. No trade signals, financial advice or entry/exit language. Keep the educational disclaimer visible. Drawing tools are permitted.
7. Any protocol-definition change requires a protocol version bump and Change Log entry.
8. Never commit data, model binaries, secrets or `.env` files. Keep unrelated pre-existing untracked DOCX/report-generation files out of commits.
9. Work on `feature/60-percent` after approval and the explicit **“start”** instruction. Each phase should be small, tested, committed and pushed separately.
10. Ask before destructive changes; preserve existing tests and the Classic chart.

## 4. Phases and acceptance checks

### P-A — 5m data and safe updates

**Deliverables**

- Add 5m to timeframe validation/configuration and compatible ingestion, storage, cleaning and feature pipeline paths.
- Backfill from 2023-01-01 with resumable pagination, duplicate handling and closed-candle filtering.
- Add a safe update operation/button: fetch only missing closed candles, validate them, write without modifying raw history, rebuild only the selected symbol/timeframe, then atomically update manifests.
- Keep missing intervals flagged and never fabricate candles.
- Update the protocol to v0.4 (or next version if it changes first) with the 5m decision and a dated Change Log entry.

**Acceptance checks**

- Tests cover 5m duration/schema, resumability, no duplicate timestamps, only closed candles, gap detection, atomic manifest update and failure recovery.
- Existing timeframes and data remain unchanged by a 5m update.
- Existing full test suite and leakage tests pass.
- The UI displays update progress/errors and reports the resulting dataset version.

**Risks**

- Exchange rate limits, incomplete responses, large backfills and partial local writes. Use bounded retries, checkpoints and safe atomic replacement.

### P-B — Baselines and trained models

**Current state:** Training and validation comparisons completed on the lab PC for BTC/USDT and ETH/USDT (29,698 train rows and 8,752 validation rows per symbol). The five-seed GRU ensemble was marginally ahead on validation (balanced accuracy about 0.53; ROC-AUC about 0.54), which is weak evidence rather than proof of predictive reliability. After explicit authorization, the one-time final holdout evaluation was completed on 12,377 rows per symbol for 2025-07-01 through 2026-11-28 (1h candles; four-candle label horizon). The report is `ml/results/final_test_scores.json` on the lab PC and is not committed.

| Symbol | Model | Holdout balanced accuracy | Holdout ROC-AUC |
|---|---|---:|---:|
| BTC/USDT | GRU ensemble | 0.520 | 0.526 |
| ETH/USDT | GRU ensemble | 0.516 | 0.528 |
| ETH/USDT | Persistence baseline | 0.522 | 0.522 |

The holdout results are near chance and do not demonstrate a robust predictive edge; the 95% bootstrap intervals overlap those of the strongest comparison methods. LightGBM log loss was worse than the base-rate baseline for both symbols. Model selection and tuning remain based on validation only; the locked test set has been consumed and must not be rerun or used for further model selection. Training remains restricted to the lab computer (`PC-13` by default; override with `DATANEXIS_LAB_HOSTNAME`).

**Deliverables**

- Verify the locked split is never invoked by training or tuning scripts; train on train data and tune/model-select on validation only.
- Implement base-rate, persistence, logistic regression and LightGBM comparisons; keep analogue retrieval in the scorecard.
- Build sequence windows from the declared past-only 1h features, starting with the 48-candle configuration and permitted validation tuning. Drop any sequence spanning a gap; fit all scalers on training data.
- Train a GRU after lab GPU verification; implement early stopping, fixed seeds, gradient clipping and the predeclared limits. LSTM is optional after GRU.
- Log parameters/trials, seeds, environment, code hash, dataset version, settings, model metadata and validation metrics. Save model files only as untracked/local or approved artifact storage, not Git.
- Report balanced accuracy, ROC-AUC, log loss, Brier score and F1 beside baselines, plus calibration and validation bootstrap intervals.

**Acceptance checks**

- Re-running a small deterministic test fixture reproduces preprocessing and split membership.
- A guard/test proves training scripts do not import/call the locked final test split.
- Scalers and sequence builders use training-only statistics and are leakage-tested.
- Validation comparison is generated from real runs and states explicitly if advanced models do not improve on baselines.
- The authorized one-time holdout evaluation is recorded; do not rerun it or use its results for model selection or tuning.

**Risks**

- Model performance is near chance on the holdout; do not present it as a reliable predictive edge or trading signal. The lab GPU was verified as an NVIDIA RTX A4000 with CUDA available.

### P-C — Model registry, API serving and explainability

**Current state:** Configurable artifact paths, typed adapters, metadata/data-version checks, `/model/predict`, and validation-only `/model/validation` exports are implemented. LightGBM explanations use its TreeSHAP contributions; GRU explanations use deterministic within-window permutation impacts. The full test suite passes (76 tests). On 2026-12-02, the laptop smoke test loaded validation reports and produced valid predictions with feature-driver evidence for BTC/USDT and ETH/USDT using logistic regression, LightGBM and GRU. This used CPU inference only and did not retrain models or rerun the locked final test.

**Deliverables**

- Add a typed model interface/registry (`fit`, `predict_proba`, `explain`, `save`, `load`, metadata/version) for compatible model families.
- Load approved model artifacts from configured local paths; fail explicitly if unavailable or incompatible.
- Add `/model/predict` returning model version, validated probability, calibration note and feature-driver evidence.
- Add TreeSHAP for LightGBM and within-window permutation importance for GRU; describe these as model behavior, not causality.
- Export validation metrics and bootstrap intervals in a versioned, Model-Lab-ready schema.

**Acceptance checks**

- Unit and API tests cover missing artifacts, mismatched model/data versions, payload validation and deterministic fixture predictions.
- Explainability results refer only to the fitted model and declared feature set; they do not call the test split.
- Passed 2026-12-02: local smoke verification confirmed the configured saved artifacts load and produce valid prediction responses with feature-driver evidence for both symbols and all three model families, without retraining or rerunning the locked final test.

### P-D — Indicator and evidence explainer

**Current state:** A reviewed glossary and deterministic evidence templates are integrated into the Streamlit dashboard and `/explain` API. A numeric validator only permits values found in the validated evidence, advice wording is rejected, and incomplete or unsafe explanations fall back to a safe message. No model calculation is delegated to the explainer. The full suite passes (81 tests).

**Deliverables**

- Add a reviewed YAML glossary for EMA, RSI, ATR, Bollinger, volume, structure, zones, FVG, analogues and model outputs.
- Implement a deterministic template explainer first.
- Add a numeric validator: every number in generated text must match a number/value in the validated payload, with safe formatting rules; reject unsupported numbers and fall back to templates.
- Optionally add a local Ollama provider after verifying lab capability and reviewing quality. It receives only the validated payload and glossary.
- Keep initial UI English and beginner-friendly; add Urdu only after reviewed translations.

**Acceptance checks**

- Passed 2026-12-02: tests prove a supported payload number passes, fabricated/altered numbers are rejected, missing fields trigger fallback and disallowed trade-advice phrasing is detected and rejected.
- No model calculation is delegated to the explainer.

### P-E — Accounts and per-user storage

**Current state:** A local SQLite database with an Alembic migration stores users, Argon2id password hashes, rotating hashed-token sessions, hashed login-attempt keys, preferences and account-owned JSON data. Admin bootstrap requires a configured secret and is one-time; administrators create user accounts. Login is rate-limited, account data is owner-scoped, export and password-confirmed deletion are available, and the last administrator is protected. The account API and migration are covered by tests; all 88 tests pass. This is for controlled local/demo use, not public deployment.

**Deliverables**

- Add SQLite with SQLAlchemy and Alembic migrations for users, roles, preferences, drawings, layouts, watchlists, notes and reading history.
- Add register/admin-create, login, refresh, logout and “me” endpoints, with Argon2id hashes, validated inputs, secure token/session handling and login rate limits.
- Add account-scoped export and deletion; document local backup/restore.
- Keep development secrets in environment configuration; add `.env.example` with placeholders only.

**Acceptance checks**

- Auth tests cover valid/invalid credentials, duplicate users, role boundaries, refresh rotation/revocation, rate limiting, cross-account isolation, export, and account deletion guards.
- Passed 2026-12-02: tests confirm Argon2id password hashes and hashed token storage; no credentials or tokens are included in account responses.
- Passed 2026-12-02: a fresh Alembic migration applied and `alembic check` found no schema drift.

### P-F — React dashboard and Model Lab

**Current state:** The existing React/Vite/TypeScript prototype builds and typechecks and has been browser-validated for basic chart/evidence, model, replay, theme and live-display behavior. It does not meet the new full drawing, backend-driven configurable indicator, one-file plugin, and complete saved-layout requirements. On 2026-12-04, `docs/frontend/` and `.agent/` preparation documents were added for a Google Antigravity frontend redesign. The redesign has not started; backend source was not changed.

**Deliverables**

- Add a Vite/TypeScript frontend consuming the existing FastAPI evidence APIs; retain Streamlit/Classic Plotly as a fallback until the React paths meet parity.
- Expand the chart to 5m/15m/1h/4h/1d, with stored historical bars and public Binance live bars; closed candles remain authoritative for evidence.
- Add at most four candle-color presets and four canvas presets, including color-blind-safe options; provide preview and reset.
- Persist drawings per signed-in user and pair/timeframe; retain requested tools plus undo/redo, lock/hide, object list, templates and safe deletion.
- Add login/admin bootstrap and user creation, per-user saved panel visibility/order, Model Lab validation comparisons with ECE and feature-impact visualizations, and explainer interactions. Drag-and-drop panels and a validation reliability curve are not yet implemented.
- Redesign the frontend in `frontend/` with an original chart interface, full editable drawings, backend indicator registry/series integration, per-user indicator sets, widget/theme one-file extension, and browser-agent verification. Keep any missing API work documented in `docs/frontend/BACKEND_REQUESTS.md`; do not change backend code as part of the Antigravity frontend task.
- Keep source, UTC as-of, dataset version and disclaimer visible.

**Acceptance checks**

- The existing prototype's browser checks do not count as acceptance of the redesigned frontend. Verify every redesign phase with the browser agent using `.agent/workflows/verify-ui.md`; distinguish mock checks from API-backed checks and record unavailable backend features.
- No network calls other than approved Binance feeds and explicitly configured local services.
- Classic Streamlit/Plotly chart remains available until migration approval.

**Risks**

- React migration could consume significant time. Keep API contracts stable, deliver a minimum useful page first and retain Streamlit fallback.

### P-G — Documentation and project quality

**Current state:** README setup/run steps, developer extension guidance, troubleshooting guidance, and GitHub Actions for backend tests plus frontend typecheck/build are in place. The API already exposes `/health`, FastAPI OpenAPI docs, structured logging helpers, and explicit error responses. Full backend and frontend checks pass locally.

**Deliverables**

- Add `docs/EXTENDING.md` guides for adding an indicator, panel, model, timeframe, symbol, theme and explainer topic.
- Update README setup/run instructions for backend, frontend, lab training and demo.
- Update protocol and feature manifest whenever definitions/behavior change.
- Add centralized API error handling/logging, OpenAPI documentation guidance, loading/error states, health checks, seed/demo-user instructions, backup guidance, accessible contrast basics and GitHub Actions tests.
- Add a short troubleshooting guide.

**Acceptance checks**

- A clean-environment setup follows the docs without undocumented manual edits.
- CI runs pytest; frontend lint/typecheck/build steps are included once the React project exists.
- Every documented feature matches actual code and every report states what is not implemented.

## 5. Work sequence and review gates

1. Owner approves or edits this plan and confirms any defaults that materially change scope.
2. Owner writes **“start”** before implementation begins.
3. Create `feature/60-percent` from the agreed base branch; keep unrelated untracked files unstaged.
4. Complete P-A through P-G in dependency order. P-B depends on approved protocol/data; P-C depends on P-B artifacts; P-F integrates APIs and the account/model/explainer services.
5. At each phase gate: show the diff, run the focused tests and full `pytest`, report the completion estimate, make a small commit, and push only that phase.
6. Never run the locked final test unless the owner explicitly writes **“run final test”**.

## 6. Deferred unless time remains

- LSTM if GRU and LightGBM results and integration are complete.
- Transformer, broad ablations and extra seeds beyond the predeclared reproducibility requirement.
- Futures open-interest/funding as ML features; historical OI retention is currently documented as 30 days.
- Hosted deployment, external identity providers, email password reset and multi-tenant scaling.
- Audit logging beyond the minimum security/diagnostic events needed for the demo.
- Any further use of the locked test set; its one-time evaluation has been completed.

## 7. Unresolved planning risks

- Mid-term/defense deadlines and demo acceptance criteria were unavailable.
- Lab OS version remains unverified; the RTX A4000 and CUDA availability were confirmed.
- Owner's ability to run Node and lab-internet availability remain unverified.
- The React migration, accounts and model training compete for limited project time. If the schedule is short, prioritize reproducible LightGBM results and explainability before optional deep learning or a polished multi-widget editor.
