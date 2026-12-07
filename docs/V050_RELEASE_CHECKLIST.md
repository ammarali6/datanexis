# DATANEXIS v0.50 release checklist

**Status: HOLD - development package only.** `VERSION` is `0.50.0-dev`; no
release tag, GitHub Release, or pull request is authorized by this checklist.
The only existing version tag is `v0.10`.

## Product and validation gates

- [ ] Finish the Fractal Finder sensitivity and baseline comparison; any learned
  path model must beat the simple baseline on the approved validation criteria.
- [ ] Resolve the daily-bias model requirement. The only approved Colab run
  failed retention and kept no artifact. Do not train again until the owner
  approves a specific bounded job, or approves a scope change that accepts the
  baseline-only result.
- [ ] Complete the approved frontend integration in Google Antigravity and the
  browser/accessibility checks in `.agent/workflows/verify-ui.md`.
- [ ] Verify missing local 5m history and 15m derived features remain explicit
  unavailable states unless the owner approves data expansion.
- [ ] Resolve the F7 volume-reaction score definition or record the owner's
  decision to defer that score from v0.50.
- [ ] Confirm whether the deterministic Explainer satisfies F9 by default or
  whether the optional trained narrator is a release requirement.
- [ ] Review the missing Long/Short position drawings and record the owner's
  scope decision. Do not add trading commands, sizing, or advice.
- [ ] Confirm the remaining product definitions and v0.50 acceptance scope in
  `docs/V050_PLAN.md`; preserve insufficient-evidence and historical-only labels.
- [ ] Confirm the proposed v0.50/v0.75/v0.90/v1.00 names and scopes or update
  the roadmap after owner review.
- [ ] Review TradingView's current widget terms and record the result. Confirm
  widget branding, attribution, exact boundary label, symbol/interval/theme-only
  inputs, data isolation, and offline fallback.

## Engineering and data gates

- [ ] Required backend and frontend checks pass. Local and CI backend pytest
  commands must keep `backend/tests/test_final_evaluation.py` excluded.
- [ ] No locked holdout data is opened, read, evaluated, or reported.
- [ ] Verify API/spec shapes against the current FastAPI schemas. Do not present
  proposed indicator registry/series APIs as implemented.
- [ ] Confirm all new docs, protocol/version notes, notices and changelog match
  the delivered code. Keep credentials, databases, datasets, metrics, model
  artifacts and report files out of Git.
- [ ] Confirm no unintended user changes are staged and the release branch is
  reviewed from its pushed commit.

## Owner approval gates

- [ ] Owner reviews the audit, plan, phase checkpoints, validation results and
  unresolved requirements; obtain explicit approval before any release action.
- [ ] Only after the definition of done is met and reviewed: change `VERSION`
  from `0.50.0-dev` to the approved release version, finalize `CHANGELOG.md`,
  create the real `v0.50` tag, and prepare the requested PR/release steps.
- [ ] Never move or overwrite the existing `v0.10` tag.
