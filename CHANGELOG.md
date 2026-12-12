# Changelog

All notable DATANEXIS changes are recorded here. This file tracks development;
an unreleased entry is not evidence that a milestone is complete.

## Unreleased - 0.50.0-dev

### Added

- Closed-candle daily statistics, key levels/Fibonacci, daily-bias baselines and
  Bias Check, plus validation-capped historical fractal path groups.
- A deterministic `/explain` context for validated statistics, levels and daily
  bias payloads, with numeric grounding checks and safe fallback.
- Supabase Auth screens and session guard, RLS-backed user storage for
  preferences/drawings/indicator sets/layouts/watchlists/notes, and FastAPI
  asymmetric JWT verification for protected Explain/Model Lab routes. The old
  local `/auth/*` and `/account/*` routes are inactive; live project setup,
  account export and account deletion remain pending.
- The approved free TradingView Advanced Chart tab, with visible attribution and
  an explicit boundary from Datanexis evidence.
- Selectable backend indicator registry, closed-candle series and deterministic
  selected-indicator explanations for EMA, RSI, MACD, Bollinger Bands, ATR and
  volume; frontend integration is in progress.
- Frontend API/spec handoff updates and synthetic research-panel fixture shapes.
- A gated, CPU-only Colab package for the owner-approved Fractal Finder pilot;
  no learned path model has been trained or integrated yet.
- A train/validation-capped `GET /levels/profile/reactions` diagnostic for
  historical POC/VAH/VAL reactions, with unresolved outcomes, sample counts,
  Wilson intervals and synthetic leakage/edge-case tests.
- `GET /symbols/availability` metadata for installed candle timeframes and
  closed-candle bounds through the validation cutoff, with synthetic coverage
  that rejects post-validation partition reads.

### Changed

- Bumped the evidence protocol to version 1.2 to define historical profile
  reaction snapshots and outcomes alongside the existing Fractal Finder,
  compute-cap, and indicator warm-up definitions.
- Routed candle, feature, evidence, analog, zone, and model-prediction reads
  through validation-capped partition selectors; missing-history errors no
  longer expose local filesystem paths.
- CI and the documented local pytest command explicitly exclude the spent,
  locked final-evaluation file.

### Validation and release status

- One approved daily-bias Colab CPU experiment failed the predeclared retention
  rule; no model artifact was retained.
- The daily-bias and bounded Fractal Finder Colab experiments both completed
  and failed their predeclared retention rules. No candidate model weights were
  retained; the deterministic Fractal Finder baseline remains available.
- The profile-reaction slice passed its focused synthetic tests; no locked-test
  data was opened and no training job was run.
- v0.50 is not release-ready. See [the release checklist](docs/V050_RELEASE_CHECKLIST.md)
  for unmet requirements and owner review gates.
- No v0.50 tag, GitHub Release, or pull request has been created.
