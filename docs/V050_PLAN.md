# DATANEXIS v0.50 plan

**Status:** owner approved the plan with `continue`; backend Phases 1 and 2 are
complete, and the Phase 3 baseline/Bias Check, Phase 4 Fractal Finder baseline,
Phase 5 deterministic Explainer, and Phase 6 generic indicator-set persistence
slices are implemented; Phase 7's Antigravity specification package is updated.
Phase 8 packaging is prepared in development-only form; v0.50 is not release
ready. Daily classifier training, idea-history persistence, Antigravity UI
work, and data downloads remain separately gated. The audit is in
[`V050_AUDIT.md`](V050_AUDIT.md); candidate training work is in
[`TRAINING_PLAN.md`](TRAINING_PLAN.md).

## Proposed release roadmap

| Version | Proposed name | Scope |
| --- | --- | --- |
| v0.50 | Evidence Foundations | Complete the approved two-symbol statistics, bias/Bias Check, P1/P2, labelled profile/Fibonacci levels, fractal baseline-vs-learned comparison, validated explainer, scoped persistence, and Antigravity API/spec package. This is the current requested milestone. |
| v0.75 | Expanded Research Coverage | Add approved symbol/history coverage, evaluate robustness by volatility/session and symbol, improve data availability reporting, and incorporate only models that beat validation baselines. |
| v0.90 | Release Candidate | Freeze API/protocol decisions, complete frontend integration and browser/accessibility QA, audit third-party terms/licences, harden install/recovery docs, and verify reproducible release artifacts. |
| v1.00 | Stable Educational Dashboard | Publish the approved, tested feature set with stable versioned contracts, documented data scope/limitations, clean user storage/export, and release/rollback procedures. |

Please confirm these names/scopes in Question 10. v0.50 definition-of-done
remains the one from the request; the roadmap does not downgrade it.

## Ordered implementation phases after approval

Effort estimates are engineering effort for one developer, excluding waiting on
owner decisions, browser-agent access, large downloads, and GPU queue/runtime
availability. Each phase will get a fresh estimate in the progress report before
work starts, then a checkpoint after focused tests. Per the request, successful
phase work is committed in small commits and pushed to `release/v0.50`.

| Phase | Deliverables and owner boundary | Acceptance checks | Rough effort / risks |
| --- | --- | --- | --- |
| 1. Data contracts and statistics engine | Backend: add causal daily direction, weekday/month, time-of-high/low, open-to-range distance, target-time and session statistics; volatility filters; typed response schemas. Reuse local two-symbol data first. Frontend: define only in API contract/mock spec. | Synthetic edge cases; truncation-at-as-of leakage tests; counts/date ranges and Wilson interval on every rate; `N < 30` returns insufficient evidence; changing filters never changes underlying split; explicit multiple-comparison warning. | 4–7 days. Main risk: precise session/target/regime definitions and current missing 5m/15m-derived data. |
| 2. Pivot zones, volume profile and Fibonacci | Backend: P1/P2 per confirmed definition; deterministic lower-timeframe volume distribution across candle price ranges; POC/VAH/VAL/high-low volume nodes and previous week/month, swing and Fibonacci levels; 70% default configurable value area/range; explicit source/range labels; selectable level types. Default Fib set is 0.5/0.618/0.75; 0.236/0.382/0.786 are optional. Add a reaction score only after its label is approved. | Unit tests compare profile conservation (allocated volume equals source volume within stated precision), bin edges, VAH/VAL, no future pivots, and level labels. Protocol documents that range-distributed candle volume is an approximation. | 4–7 days. Main risk: approximate profiles and non-causal P1/P2/reaction interpretations. |
| 3. Daily bias and Bias Check | Backend: compare daily base-rate/persistence baselines with a calibrated classifier using only features known at UTC day open; add user-entered idea history, hit/resolution time, adverse excursion and current-path/invalidation assessment. Persist bias notes only after owner-scoped API design. | As-of truncation tests; no current-day high/low/close leakage; validation-only calibration; bootstrap intervals, sample N and insufficient-evidence handling; synthetic target/invalidation outcomes cover ties/gaps/unresolved cases. | 4–6 days. Main risk: ambiguous entry, target, invalidation and daily-label defaults. |
| 4. Fractal Finder | Backend: implement z-normalized window retrieval (DTW sensitivity comparison), a small learned path model if approved, grouped bullish/bearish historical paths, top analog resolution and median/quantile path payloads. The chart draws backend path data only. | Train/validation-only chronological comparison; purge path horizon; compare predeclared normalized path error and interval coverage; keep whichever validation method wins, including baseline; confidence/analog counts and label say estimates describe historical analogs, not forecasts. | 5–9 days. Main risk: small/overlapping effective sample count and horizon choice. GPU job remains separately gated. |
| 5. Explainer | Backend: extend deterministic templates/glossary over validated statistics/levels/bias payloads, preserving the numeric validator and fallback. Optionally evaluate a small LoRA model only if Question 9 approves. | Test that every numeric claim exists in the payload, unsupported/incomplete outputs fall back, advice wording is rejected, and no model computes evidence. If the learned narrator fails to improve clarity without reducing safety, keep templates. | 2–4 days without LoRA; extra GPU/training time is in `TRAINING_PLAN.md`. |
| 6. Per-user persistence | Backend: add only approved storage categories/migrations (indicator sets, selected levels, bias notes/history as needed) with payload limits and owner scoping. Frontend contract documents API; do not build frontend UI here. | Two-user isolation tests, CRUD/export tests, malformed/oversize payload rejection, migration-upgrade test, deletion/export semantics, mock mode visibly never implies a server save. | 3–5 days. Main risk: storage schema churn while features are still being defined. |
| 7. API and Antigravity specification package | Update `docs/frontend/FRONTEND_SPEC.md`, `API_CONTRACT.md` with typed shapes and explicit mock fixtures, `BACKEND_REQUESTS.md`, `.agent/rules/datanexis-frontend.md`, `.agent/workflows/verify-ui.md`, and `ANTIGRAVITY_PROMPT.md`. Include F1–F10, current-vs-proposed endpoints, source/UTC/as-of/version/N states and the TradingView display-only boundary. Print the final prompt in chat. | Cross-check every endpoint against FastAPI schemas; mock data is opt-in and labelled; acceptance checklist maps to response fields; TradingView spec retains its branding, exact evidence label, symbol/timeframe/theme only, no Datanexis payload, and current widget-terms review reminder. | 3–5 days. Main risk: old frontend documents explicitly prohibit TradingView and must be reconciled with the newer approved request. |
| 8. Release packaging and review | Create `VERSION`, `CHANGELOG.md`, release checklist, small commits on `release/v0.50`, update CI as needed (pytest already exists), open the requested PR, and publish a GitHub v0.50 release/tag only after acceptance gates pass. | CI runs backend pytest plus frontend typecheck/build; release checklist complete; exact tag points to reviewed commit; no secrets/data/models committed; docs and code match. Never move/overwrite the existing `v0.10` tag. | 1–3 days plus review time. Main risk: release is not ready until definitions, validation evidence and terms review are done. |

## Phase 1 checkpoint

- Implemented the backend `GET /statistics/daily` contract and service, added
  synthetic tests, recorded the definitions in protocol version 0.5, and added
  the frontend API contract. The statistics remain API-only; Antigravity UI is
  still required.
- Verification: 91 backend tests passed with
  `backend/tests/test_final_evaluation.py` excluded. That guarded file was not
  run or inspected. No model training or data download occurred.
- The Phase 1 change scope is isolated from existing unrelated working-tree
  files, which remain unstaged.

## Phase 2 checkpoint

- Implemented `GET /levels/key` and `GET /levels/profile`: P1/P2 zones, previous
  week/month and confirmed swing references, gap-safe Fibonacci retracements,
  and deterministic 4h/1d volume profiles with POC/VAH/VAL, local volume nodes,
  source completeness, and volume conservation reporting. Protocol version 0.6
  records the definitions; the frontend API contract now includes typed shapes.
- Verification: 100 backend tests passed with
  `backend/tests/test_final_evaluation.py` excluded. That guarded file was not
  run or inspected. No model training or data download occurred.
- Frontend rendering remains for the Antigravity specification phase. A trained
  level-reaction score remains pending a separately approved training job.

## Phase 3 checkpoint (API baseline slice)

- Added `GET /bias/daily` with a causal daily feature builder and validation
  accuracy for the train-fitted majority and previous-day persistence
  baselines. The response marks the daily classifier unavailable and returns
  no probability because no validated model artifact exists yet.
- Added `GET /bias/check` with the approved 1h, 1 ATR target, 1 ATR invalidation,
  and 24-bar defaults; reports resolution time, excursions, ambiguous bars,
  data gaps, and a same-session historical comparison. User ideas are not saved;
  that work remains in Phase 6.
- Focused bias/Colab/statistics tests passed (22 tests). The full backend suite
  passed 115 tests with `backend/tests/test_final_evaluation.py` excluded; the guarded
  file was not run or inspected. The later separately approved Colab run
  evaluated a calibrated classifier, but it failed the retention rule and no
  artifact was kept. The API therefore continues to report the model as
  unavailable; baseline accuracy has Wilson and bootstrap intervals. At this
  API checkpoint, no training or data download had occurred.

## Daily-bias Colab experiment checkpoint

- Recorded the owner's Google AI Pro report of 200 Colab compute units and
  approval to use Colab as an alternative to the lab PC. The laptop remains
  training-prohibited; the daily-bias experiment is CPU-only. The owner
  approved one daily-bias run on 2026-12-08 after the signed-in Colab account
  showed 200 units available and a CPU usage rate of approximately 0 units/hour.
- Added a train/validation-only engineered-feature exporter with a SHA-256
  metadata sidecar, a Colab CPU notebook with a false-by-default approval gate,
  and a runner that refuses execution outside Colab or without the explicit
  job flag. The test-date guard uses synthetic input only.
- A private train/validation export was generated outside Git: 1,168 training
  rows and 365 validation rows for each symbol. The notebook, engineered CSV,
  metadata sidecar and runner were uploaded to Colab; no raw candles were sent.
- The separately approved job ran once on a standard CPU, with no GPU/TPU. The
  training cell took 37 seconds. It used train data through 2024-06-30, the
  first half of validation for calibration (N=182), and the second half for
  evaluation (N=183 through 2025-06-30). The locked test was not accessed.
- The model failed the predeclared retention rule for both symbols. BTC Brier
  was 0.253528 versus 0.250516 for the training base rate and 0.252010 for
  persistence; the paired 95% upper bounds for model-minus-baseline Brier were
  +0.012602 and +0.011718. ETH Brier was 0.253241 versus 0.250279 and 0.248281;
  upper bounds were +0.011769 and +0.012488. ECE passed 0.10 for both, but the
  paired Brier criterion did not. No model artifact was retained. The result
  JSON is in the ignored local path
  `ml/results/daily_bias_20261207T192232Z-fe234890.json`.
- The pinned install emitted dependency-conflict warnings (Colab's bundled
  pandas versus project pandas, and numba's NumPy constraint). The job still
  completed; review compatible Colab pins before any later run.
- Colab displayed 200 units before and 199.98 afterward at about 0.08 units per
  hour while connected; the balance display is rounded to two decimals. After
  the saved notebook gate was restored to `False`, the runtime was deleted
  with owner confirmation. Colab now shows 199.98 units, 0 active sessions and
  0 units/hour. No further job is approved.
- Verification: 22 focused tests and 115 backend tests passed; the guarded
  `backend/tests/test_final_evaluation.py` was excluded. AST, notebook JSON and
  `git diff --check` validations passed.

## Phase 4 checkpoint (deterministic baseline API)

- Added `GET /fractals` with the recommended 48-candle query window and
  24-candle historical path. It ranks independently z-normalized close windows
  by Euclidean RMS distance, excludes paths that overlap the query window or
  contain gaps/warm-up rows, and spaces selected examples by the full
  window-plus-horizon length.
- The response includes each analog's ATR-normalized path mapped to backend
  price coordinates, up/down q25/median/q75 paths, per-group sample counts and
  insufficient-evidence status, dataset version, and the label that these are
  historical analog estimates rather than forecasts.
- Added a derived-feature loader that caps queries at `val_end + 1 day` and
  selects no post-validation partition, updated the frontend API contract, and
  bumped protocol to 0.9 with the path definitions. No actual holdout data was
  read or used; the focused loader test uses synthetic partitions.
- Focused verification: 17 tests passed across `test_fractals.py`,
  `test_analogs.py`, and `test_api.py`. One existing Starlette/httpx
  deprecation warning was emitted. No actual holdout rows were opened or used.
  DTW sensitivity validation, learned-path comparison/training, and Antigravity
  chart rendering remain. No model training or Colab job is part of this slice.

## Phase 5 checkpoint (deterministic Explainer)

- Extended `/explain` to include validated daily statistics, key-level/Fibonacci,
  and daily-bias research sections for 1h requests. `include_context=false`
  skips the added summaries; other timeframes remain evidence-only.
- Every section passes the numeric allow-list check against its source payload;
  schema-invalid or symbol/as-of-mismatched context uses the existing safe
  fallback. Advice wording checks, glossary, and educational disclaimer remain.
  No language model training or new evidence calculation was added.
- The frontend API contract and glossary now describe the additional sections.
  Focused verification passed: 8 explainer tests cover grounded numbers,
  mismatch fallback, endpoint composition, and the context opt-out. One existing
  Starlette/httpx deprecation warning was emitted. No locked-test data was read.

## Phase 6 checkpoint (per-user indicator-set persistence)

- Added `indicator_sets` to the authenticated generic account-data category and
  included it in JSON export. It reuses existing owner-scoped create/list/replace/
  delete behavior, item-ID validation, 256 KiB JSON limit, and account-deletion
  cascade. The current `user_data` table already stores arbitrary categories, so
  no database schema migration was needed.
- Focused verification passed: all 8 `backend/tests/test_auth_api.py` tests,
  including same-ID isolation across two users, update/list/export/delete,
  malformed JSON, and oversized payload rejection. One existing
  Starlette/httpx deprecation warning was emitted. No locked-test data was read.
- Updated the account/API contracts and Antigravity handoff. Payloads remain
  generic JSON until the indicator registry and its validation contract exist;
  frontend integration remains part of the Antigravity specification phase.

## Phase 7 checkpoint (API and Antigravity specification package)

- Reconciled `FRONTEND_SPEC.md`, `API_CONTRACT.md`, `BACKEND_REQUESTS.md`,
  `BACKEND_TASKS.md`, `.agent/rules/datanexis-frontend.md`,
  `.agent/workflows/verify-ui.md`, and `ANTIGRAVITY_PROMPT.md` with the current
  backend schemas, release branch, implemented `indicator_sets` storage, and
  remaining proposed indicator APIs.
- Added explicitly synthetic typed fixtures for low-sample daily statistics,
  unavailable daily bias, and insufficient Fractal Finder history. Specified
  the two chart tabs, exact TradingView symbol/interval/theme boundary, visible
  branding/attribution/toolbar, exact evidence label, and offline fallback.
- Recorded the missing Long/Short position drawings as an owner scope question;
  any later implementation remains geometry-only. TradingView's current widget
  terms review remains a final-release gate. No frontend source was changed and
  no browser claim is made in this documentation-only phase.

## Phase 8 checkpoint (development release packaging)

- Added `VERSION` as `0.50.0-dev`, an Unreleased `CHANGELOG.md`, and
  `docs/V050_RELEASE_CHECKLIST.md`. The checklist marks v0.50 HOLD and names the
  remaining validation, frontend, terms-review and owner-approval gates.
- Updated CI, `README.md`, and `AGENTS.md` so the default backend pytest command
  explicitly ignores `backend/tests/test_final_evaluation.py`. The locked file
  was not opened or run. No local full-suite or frontend build was launched for
  this documentation/package phase.
- v0.50 is not release-ready: Fractal Finder comparison, the required daily-bias
  model (the approved Colab run failed retention), frontend/browser integration,
  and TradingView terms review remain. No v0.50 tag, GitHub Release or PR was
  created; those actions remain behind owner review and approval.

## Data expansion estimates and gate

The current raw/cleaned/derived data totals about 118.3 MiB. These estimates
cover additional **1h, 4h and 1d** raw, cleaned and derived partitions only,
extrapolated from current BTC/ETH Parquet sizes and coverage; actual symbols,
volatility, retention and compression will vary.

| Option | Scope | Extra disk estimate | Download + validation/feature-build estimate |
| --- | --- | ---: | ---: |
| A — two current symbols | Extend BTC/ETH from 2021-01 back toward each Binance spot listing date | About 40–60 MiB | About 15–45 minutes |
| B — 10 total symbols (recommended first expansion) | BTC/ETH plus 8 owner-approved liquid USDT spot symbols, each from its listing date | About 0.3–0.5 GiB | About 2–5 hours |
| C — 20 total symbols | BTC/ETH plus 18 owner-approved liquid USDT spot symbols, each from its listing date | About 0.65–1.0 GiB | About 4–10 hours |

The current fetcher pages at 1,000 candles and enables CCXT rate limiting. For
an early-listed pair, 1h/4h/1d from roughly 2017 to 2026 is on the order of 100
requests per symbol; the time ranges above include validation and feature
rebuild, not model training. They are planning estimates, not a quote. No data
will be downloaded until you approve an option and its symbol list. New history
must remain inside training/validation; the historic locked test boundary stays
fixed.

For symbol selection, I recommend 10 total first. Select additional symbols by
a frozen rule such as the highest median 90-day Binance spot USDT quote volume
on the approved selection date, excluding stablecoin/stablecoin and leveraged
tokens. Record the selected list and selection date in the dataset manifest;
do not claim an unsupported fixed universe size.

## Backend and frontend responsibilities

- **Backend owns evidence:** all OHLCV-derived statistics, calibration,
  confidence intervals, level coordinates/labels, profile bins, analog matches,
  model paths and explanatory numeric content. Proposed route names/contracts
  will be documented as proposals until implemented, for example
  `/statistics/*`, `/levels/*`, `/bias/daily`, `/bias/check`, and `/fractals`.
- **Causality:** only closed bars; as-of cutoff everywhere; training-only fit
  state; chronological validation; purge at each outcome horizon. Add synthetic
  leakage tests for each new feature. A forming live bar is visibly display-only.
- **Frontend:** Google Antigravity receives the API/spec package and mock
  fixtures; Codex does not build UI for this milestone. Existing React UI is
  audited as evidence, and any mismatch is listed in the specification.
- **Libraries:** KLineCharts in the installed package reports Apache-2.0. Keep
  it and the TradingView widget attribution in `THIRD_PARTY_NOTICES.md`; review
  current TradingView widget terms before release.

## Risks and postponed work

- **Compute:** the owner reports 200 Colab compute units through Google AI Pro
  and approved Colab as an alternative to the lab PC on 2026-12-07. The local
  laptop remains training-prohibited. Colab hardware and unit costs vary, so
  check the runtime estimate and get separate approval before each job starts.
- **Locked holdout:** `docs/PLAN_60.md` records the one-time evaluation was
  already completed historically. Treat the final test as spent and do not
  inspect or rerun it for v0.50; use validation only.
- **Data coverage:** local 5m is absent, 15m derived features are absent, and
  extra symbols/history are a separate owner-approved download option. Begin
  with available BTC/ETH 1h/4h/1d data and show missing-data states honestly.
- **Definitions:** P1/P2, session windows, Bias Check resolution and F7
  reaction must be frozen in `docs/protocol.md` with a version bump and Change
  Log row before their implementation/training.
- **LLM explainer:** postpone LoRA unless it improves on the numeric-validated
  template baseline; model-generated figures are never accepted as evidence.
- **Release gates:** the prior frontend rule/spec says no TradingView embed,
  while the newer request explicitly permits the free widget under strict
  isolation. Reconcile the spec/rules. The user must check current widget terms
  before final release.

## Questions for owner (10 maximum)

The owner approved the plan with `continue` on 2026-12-07, accepting the
recommended definitions and priorities as implementation defaults. The
questions below remain a decision log; items requiring training or extra data
still need their separate gates.

1. **P1/P2 definition:** Confirm per UTC day: P1 is the first confirmed pivot high or low after the day opens; P2 is the next confirmed pivot of the opposite type. If a day has no confirmed pivot, show no P1/P2.
2. **Daily bias label:** Use bullish if UTC daily close is above that day's open and bearish otherwise; compute inputs from candles closed by the UTC day open, with model horizon one calendar day. Agree?
3. **Bias Check rules:** Default to the user's idea timestamp/price on 1h, 1 ATR favorable target, 1 ATR adverse invalidation, and a 24-bar resolution horizon; report unresolved cases separately. What target/invalidation/horizon do you prefer?
4. **Fractal shape/horizon:** Default to the last 48 closed 1h bars and a 24-bar forward path, normalized by ATR; compare learned quantile path model against z-normalized nearest-neighbour and DTW. Confirm or specify another horizon.
5. **Session windows:** Use fixed, non-overlapping UTC windows Asia 00:00–08:00, London 08:00–13:00, New York 13:00–21:00, and remainder 21:00–24:00; make them configurable. Agree?
6. **Level reaction label:** Default positive if, after first touch, price moves at least 0.5 ATR away before a 0.25 ATR close-through within 24 closed 1h candles; use ATR at touch and keep unresolved events separate. Confirm or define another rule.
7. **History/symbol option:** Default to option B: 10 total Binance spot USDT symbols, selected by frozen 90-day median quote volume, with 1h/4h/1d data to listing date. Which option (A/B/C) and symbol-selection rule do you want? No download begins until you approve it.
8. **Time priority across F2–F9:** Recommended order is F5 statistics → F7/F8 levels → F3/F4 bias → F2 fractals → F9 explainer. Which features matter most if v0.50 time is short?
9. **F9 language model:** Default to the existing deterministic template + validator for v0.50 and treat Qwen3-1.7B LoRA as an optional validation experiment, not a release dependency. Must v0.50 include a trained/fine-tuned model even if templates perform better?
10. **Version roadmap:** Confirm the proposed names/scopes for v0.50, v0.75, v0.90 and v1.00 above, or tell me what to change.

**Current gate:** continue backend work in the approved order. Do not train a
model, start a Colab job, download expanded history, or publish a release until
the corresponding separate approval and readiness checks are complete.
