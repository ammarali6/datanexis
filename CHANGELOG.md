# Changelog

All notable DATANEXIS changes are recorded here. This file tracks development;
an unreleased entry is not evidence that a milestone is complete.

## Unreleased - 0.50.0-dev

### Added

- Closed-candle daily statistics, key levels/Fibonacci, daily-bias baselines and
  Bias Check, plus validation-capped historical fractal path groups.
- A deterministic `/explain` context for validated statistics, levels and daily
  bias payloads, with numeric grounding checks and safe fallback.
- Owner-scoped generic `indicator_sets` account storage and account export.
- The approved free TradingView Advanced Chart tab, with visible attribution and
  an explicit boundary from Datanexis evidence.
- Frontend API/spec handoff updates and synthetic research-panel fixture shapes.

### Changed

- Bumped the evidence protocol to version 0.9 for the Fractal Finder path
  definitions.
- CI and the documented local pytest command explicitly exclude the spent,
  locked final-evaluation file.

### Validation and release status

- One approved daily-bias Colab CPU experiment failed the predeclared retention
  rule; no model artifact was retained.
- v0.50 is not release-ready. See [the release checklist](docs/V050_RELEASE_CHECKLIST.md)
  for unmet requirements and owner review gates.
- No v0.50 tag, GitHub Release, or pull request has been created.
