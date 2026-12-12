# DATANEXIS v0.50 release checklist

**Status: HOLD - development package only.** `VERSION` is `0.50.0-dev`; no
release tag, GitHub Release, or pull request is authorized by this checklist.
The only existing version tag is `v0.10`.

## Product and validation gates

- [x] Complete the bounded train/validation Fractal Finder comparison. The CNN
  failed the retention rule for both symbols; no weights were kept, and the
  deterministic Euclidean/DTW baseline remains. Do not revisit using the locked
  test.
- [ ] Resolve the daily-bias model requirement. The first Colab run failed
  retention and kept no artifact. Its predeclared train/validation evaluation
  has been used, so another run on that same split cannot provide an independent
  result. Do not train on the laptop or inspect the spent locked holdout. A new
  candidate needs an untouched validation dataset/split and a bounded plan.
- [ ] Complete browser/accessibility checks in Google Antigravity using
  `.agent/workflows/verify-ui.md`. Since the Antigravity browser host is
  unavailable, a fresh direct Chrome preview was started at
  `http://127.0.0.1:5181/` with `VITE_USE_MOCKS=true`. Its mock as-of was
  `2025-06-29T21:00:00Z` and validation cutoff was
  `2025-06-30T23:00:00Z`; all visible panel as-ofs stayed within the cutoff.
  In this fresh preview, manual mouse checks passed for pan, cursor zoom,
  price-axis scaling, fit recent/all, reset and fullscreen enter/exit. The
  explicit missing-5m scenario showed an unavailable-history state without
  candles. Geometry-only Long and Short annotations rendered the expected
  entry/stop/target anchors, distances and R:R (1.50:1 and 0.67:1); both test
  annotations were deleted afterward. At 175% browser zoom (about 467 CSS px
  wide), the header wrapped and chart/readout controls remained visible; Tab
  showed a visible focus ring. These are direct Chrome checks, not an
  Antigravity browser-agent report. Full narrow-device, keyboard/accessibility,
  console/network and assistive-technology review remains pending. TradingView
  runtime/offline-script checks also remain pending: the TradingView tab was
  not opened, so no widget output was read.
  The earlier stale preview containing post-cutoff content remains excluded;
  no figures from it were analyzed or used. A fresh Vite preview is currently
  running at `http://127.0.0.1:5181/` with synthetic mock data for owner review.
- [x] Keep missing 5m candle history and 15m derived-feature partitions as
  explicit path-free 404 states. `GET /symbols/availability` now also reports
  installed timeframe/bounds metadata through validation; synthetic tests cover
  missing history and a post-validation partition sentinel. No data expansion
  or download was started. Frontend integration remains part of browser review.
- [x] Freeze the F7 volume-reaction rule and add its backend diagnostic. Protocol
  v1.2 defines the causal snapshot/touch/outcome rules; frontend rendering and
  browser review are tracked by the browser gate above.
- [x] The owner accepted the deterministic Explainer plus validator as the F9
  v0.50 default. A trained narrator remains optional and is not a release
  dependency.
- [x] The owner approved geometry-only Long/Short drawings: entry/stop/target
  anchors, distances, and reward-to-risk ratio. No order, quantity, sizing or
  advice behavior is permitted. Antigravity implemented the frontend and
  focused tests pass; direct Chrome interaction verified both Long and Short
  annotations. Formal browser review remains part of the browser gate above.
- [x] The owner approved the recommended v0.50 scope and definitions with
  `continue` on 2026-12-07; preserve insufficient-evidence and historical-only
  labels.
- [x] The owner accepted the proposed v0.50/v0.75/v0.90/v1.00 roadmap defaults
  with the plan approval on 2026-12-07.
- [x] The owner reviewed and accepted TradingView's current widget terms on
  2026-12-08 and reconfirmed acceptance on 2026-12-09. The technical release
  check remains: confirm widget branding,
  attribution, exact boundary label, symbol/interval/theme-only inputs, strict
  data isolation, and offline fallback.

## Engineering and data gates

- [x] Full local backend suite passed: 155 tests, with
  `backend/tests/test_final_evaluation.py` explicitly excluded. The locked file
  was not run or inspected.
- [ ] CI checks pass for the current worktree. GitHub Actions succeeded on
  branch HEAD `8a23260` in the [latest recorded push run](https://github.com/ammarali6/datanexis/actions/runs/47916590287),
  but that run predates the current uncommitted changes. Re-run CI after the
  reviewed phase changes are committed and pushed. CI must continue excluding
  `backend/tests/test_final_evaluation.py`.
- [x] Frontend `npm run typecheck`, `npm test -- --run` (47 tests across 11
  files), and `npm run build` pass. The production build reports a 675.36 kB
  main JavaScript chunk, above Vite's 500 kB advisory threshold; review code
  splitting before release.
- [ ] Holdout isolation gate is satisfied. During a desktop UI inventory on
  2026-12-09, an Antigravity accessibility snapshot unexpectedly included a
  stale preview with post-cutoff content. Inspection stopped immediately; no
  figures were analyzed, compared, or used for decisions. Treat the no-exposure
  gate as unmet and do not use content from that preview.
- [ ] Verify API/spec shapes against the current FastAPI schemas. BR-1 through
  BR-3 (`/indicators`, `/indicators/series`, `/explain/indicators`) are
  implemented with focused synthetic-data coverage and live safe-cutoff smoke
  checks. The frontend consumes these routes; independent browser verification
  remains.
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
