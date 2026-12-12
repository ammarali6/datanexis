# DATANEXIS Project Context

This file is the repository-wide handoff for Codex and other coding agents. The agent has access to this same working tree; do not make a duplicate copy of the project.

## What this project is

DATANEXIS is a local-first research and educational dashboard for BTC/USDT and ETH/USDT. Python/FastAPI serves historical candles, evidence, deterministic explanations and model outputs; the React/Vite/TypeScript frontend displays them. It is not a trading system and must not present financial advice.

## Current repository state

- Check `git status`, current branch and latest commits at the start of each task. `release/v0.50` remains the release target; the explicitly requested Supabase integration is being developed on `feature/supabase-auth` and must be reviewed before merging.
- The recent `feature/frontend` history contains the scaffold/mock client, KLineCharts and display-only Binance live feed, indicator dialog/adapters, drawing tools, themes, local auth, evidence/replay, Explain/Model Lab, widget/layout registry and Vitest/accessibility work. Inspect the actual source and tests before claiming any item is complete.
- The Google Antigravity handoff lives in `docs/frontend/`; its backend request log is `docs/frontend/BACKEND_REQUESTS.md`.
- `docs/PLAN_60.md` predates the latest frontend implementation commits and may describe frontend gaps that have since changed. Reconcile it with the current source/tests before using its progress estimate in a report or presentation.
- Treat committed history and actual milestone work as the record. Never fabricate dates, commits, tags, or progress. Create milestone tags only for real snapshots and only when asked.
- Do not stage or commit unrelated user files. Never use `git add -A` without first checking and explicitly selecting intended files.

## Architecture and data boundaries

- Backend numeric computations, indicators, evidence, explanations and model outputs are authoritative. Do not silently calculate analytical values in the browser or replace failed live API requests with fixtures.
- Binance WebSocket data is optional, public, display-only and distinct from closed backend history. Replay must stop live updates; live/forming candles must not alter evidence or model results.
- Indicator registry/selected-series/indicator-explanation endpoints and `indicator_sets` persistence have been documented as backend requests. Check `docs/frontend/BACKEND_REQUESTS.md` and current API schemas before integrating. Do not report proposed routes as implemented.
- Respect UTC timestamps, as-of semantics, dataset versions, missing-data states and the educational disclaimer.
- Use deterministic mocks only when explicitly enabled and visibly labelled; do not let mock mode claim real account or backend data.
- Supabase Auth is the active public identity provider. Preferences, drawings, indicator sets, layouts, watchlist entries and notes use Supabase Postgres with RLS; direct frontend queries must include the current user scope while relying on `auth.uid()` policies as the actual boundary. Never send user data to TradingView.
- FastAPI independently verifies asymmetric Supabase access JWTs for Explain and Model Lab routes. Public market/history metadata routes stay public. The retired local `/auth/*` and `/account/*` endpoints are not active; legacy service/migration files must not be re-enabled or migrated as part of Supabase setup.

## Safety and project constraints

- Never train or tune models on this project laptop. By owner direction on 2026-12-07, the owner's 200 Colab compute units available through Google AI Pro may be used instead of the lab PC for individually approved jobs. Verify the train/validation-only data package and actual runtime/unit estimate, prepare and review the notebook, and get explicit approval before starting each job. Never access the locked final test.
- Do not run or inspect the locked final test unless the project owner explicitly authorizes it using the procedure in `docs/PLAN_60.md`.
- Keep `.env`, credentials, account databases, real datasets, model artifacts and reports private and out of Git.
- Only the Supabase project URL and publishable/legacy anon key belong in the frontend environment. Only `SUPABASE_URL` is needed by the backend verifier. Never request, read aloud, log, or commit service-role keys, database passwords, SMTP credentials, or JWT signing secrets.
- Preserve existing user changes; do not reset, discard, amend commits, or force-push.
- Use the repository's existing patterns and focused tests. Explain unavailable data/artifacts rather than fabricating successful output.

## Useful commands (Windows PowerShell)

From the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest -q --ignore=backend/tests/test_final_evaluation.py
```

From the `frontend` folder:

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

Run API and frontend as separate local processes following `README.md`. Do not start model training when starting or testing the app.

## Authoritative references

- `README.md`: installation, run commands, architecture and local data/model setup.
- `docs/PLAN_60.md`: project protocol, milestone scope and guarded evaluation/training procedures; verify its progress claims against current code.
- `docs/protocol.md` and `docs/feature_manifest.md`: data/feature definitions and causality.
- `docs/ACCOUNTS.md` and `docs/SUPABASE_SETUP.md`: active Supabase auth, RLS storage, and setup/test workflow.
- `docs/frontend/FRONTEND_SPEC.md`: frontend scope and UX acceptance criteria.
- `docs/frontend/API_CONTRACT.md`: existing versus proposed API contract and TypeScript shapes.
- `docs/frontend/BACKEND_TASKS.md` and `docs/frontend/BACKEND_REQUESTS.md`: backend gaps, proposals and acceptance criteria.
- `.agent/rules/datanexis-frontend.md` and `.agent/workflows/verify-ui.md`: Antigravity/frontend-specific constraints and browser checklist.

## v0.50 release handoff and operating rules

The active requested release target is **v0.50**, on branch `release/v0.50`. The owner approved the audit and plan with `continue` on 2026-12-07. Work in small, reviewable phases, estimate the effort before each phase, report at each checkpoint, and preserve current local changes. Data downloads and model training remain separately gated. Commit only explicitly selected project files.

### Product scope and evidence rules

- DATANEXIS is an educational, data-driven historical-statistics dashboard for BTC/USDT and ETH/USDT. Audit requested features F1–F12 against actual code and tests; use `DONE`, `PARTIAL`, or `MISSING` with file/endpoint evidence. Do not copy unverified marketing numbers or progress claims.
- Python/backend owns every analytical or evidentiary number: indicators, levels, profiles, statistics, probabilities, analog matches, paths, and explanations. The frontend renders backend results. Browser calculations are permitted only for geometry of the user's own drawings (including Long/Short drawing ratios and distances).
- Analytical features use closed candles only. A forming live candle is display-only and visibly labelled. Prevent look-ahead; fit scalers, embeddings, and thresholds on training data only; use purge gaps and extend leakage tests for every new feature.
- The test period beginning 2025-07-01 is locked. Do not read, inspect, or evaluate that split unless the owner sends the exact words `run final test`, and then run it only once. Training, tuning, and comparisons use training/validation data only.
- `docs/PLAN_60.md` records that the one-time final holdout evaluation was already completed historically, with its report kept on the lab PC. Treat that one run as spent; do not run or inspect the holdout again during v0.50.
- Report honest results with baselines, real sample counts/date ranges, and bootstrap confidence intervals. Keep negative results. Label projected paths/probabilities as historical analog estimates, not forecasts. For statistics show N and Wilson interval; fewer than 30 cases is insufficient evidence; warn about multiple comparisons when combining filters.
- Do not provide direct buy/sell commands, position sizing, or personalized advice. Suggestions may state evidence-based long/short bias with historical hit rate, interval, N, and typical invalidation; keep uncertainty and the educational disclaimer visible. If asked for literal BUY/SELL labels, obtain written confirmation and update protocol, disclaimers, and scope before implementation.
- Changes to protocol rules/definitions require a protocol version bump and Change Log entry. Every new module needs unit tests and existing tests must remain green.
- Use permissive MIT, Apache-2.0, or BSD dependencies only; keep `THIRD_PARTY_NOTICES.md` current. Never commit secrets, `.env`, account databases, real datasets, or model artifacts. Ask before destructive changes or large downloads.

### Approved chart and frontend boundary

- F1 requests two switchable chart tabs: the existing DATANEXIS chart, and the free TradingView Advanced Chart widget with branding/attribution visible and the exact label `TradingView chart for free exploration. Not part of the Datanexis evidence.` The latter may receive only the selected symbol/timeframe and display theme; never send DATANEXIS data to it or read its output. This explicit v0.50 scope supersedes older frontend instructions prohibiting any TradingView embed.
- The DATANEXIS chart should use an open-source chart library only after checking its license, backend history plus display-only live bars, stated timeframes, existing drawing/edit/undo/redo and per-user behavior, backend indicators, and theme presets. Audit the requested Long/Short drawing tools explicitly.
- The frontend remains primarily built in Google Antigravity. The owner's explicit Supabase task authorizes the required auth screens, Supabase data adapter, API bearer-token wiring, and related FastAPI JWT verification/RLS migration on `feature/supabase-auth`; this bounded exception does not change other frontend ownership. Record additional backend needs in `BACKEND_REQUESTS.md`.

### Required gated workflow

1. **STEP 0 — audit (read-only except for the requested report):** inspect repository rules, protocol/feature definitions, README/settings, backend APIs/schemas/services, ML code/data/results, tests, current plan, frontend spec package, and current dashboard. Create `docs/V050_AUDIT.md` with F1–F12 and sub-parts marked DONE/PARTIAL/MISSING with evidence and remaining work; report available datasets/models/scripts/results and actual compute availability, checking `nvidia-smi` and `torch.cuda` without training or touching the locked test.
2. **STEP 1 — plan, then stop:** create `docs/V050_PLAN.md` with ordered phases, deliverables, acceptance checks, risks, postponed work, backend/frontend responsibilities, and no more than 10 questions with recommended defaults. Create `docs/TRAINING_PLAN.md` with one row per proposed job: model, rationale, baseline, data/split, features, location, hours, Colab units, success criterion, artifact; distinguish jobs worth training from rules/statistics. Track a ~200-unit Colab budget. Propose v0.50/v0.75/v0.90/v1.00 names/scopes for confirmation. Include data history/symbol options with storage/time estimates; ask before large downloads. Stop for owner approval; do not change production code.
3. **STEP 2 — build only after `continue`:** use a branch named `release/v0.50`, implement one phase at a time in this order: data/statistics engine; key levels and Fibonacci; bias and bias check; fractal finder; explainer; accounts/storage; frontend API contract. After each approved phase run the relevant tests, make a small commit, push to the release branch, and report completion, checks, manual review points, and training jobs awaiting owner permission. Never start a Colab job without asking first; for GPU jobs prepare a pinned, seeded, early-stopping notebook under `colab/` plus copy-back instructions.

### v0.50 release requirements

The v0.50 definition of done is not presumed met: approved audit/plan; working statistics, bias, bias check, labelled key levels/Fibonacci, and Fractal Finder APIs; daily-bias model and fractal-vs-baseline validation; validated explainer fallback; per-user persistence; ready frontend spec; green tests; updated docs/protocol/CHANGELOG/VERSION/notices; and a real GitHub v0.50 tag. At each report state honestly which requirements remain incomplete. Do not create GitHub Releases or pull requests before the phase work is reviewed and approved.
