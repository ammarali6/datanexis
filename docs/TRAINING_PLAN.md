# DATANEXIS v0.50 training plan

**Status:** The owner-approved daily-bias CPU experiment completed on Colab on
2026-12-08. It used one standard CPU runtime (no GPU/TPU); the training cell
ran for 37 seconds. Colab displayed 200 units before and 199.98 afterward at a
rate of about 0.08 units/hour while connected; the UI rounds the balance to
two decimals, so this is not an exact charge record. The runtime was reset after
the run and now shows 0 active sessions and 0 units/hour. The model failed the
predeclared retention rule for both symbols, so no model artifact was retained.
The owner-approved bounded Fractal Finder CPU pilot also completed on Colab on
2026-12-08. It ran for 123 seconds, and its runner estimated 0.0027 compute
units for the training cell. The CNN failed the predeclared retention rule for
both symbols; metrics only were saved and no weights were retained. Colab now
displays 199.95 units, zero active sessions and approximately 0 units/hour
after the runtime was deleted with the owner's confirmation. The balance
display is rounded. The local machine remains training-prohibited.
The historical final holdout is spent, so comparisons use training/validation
only. The daily-bias candidate failed its predeclared retention rule, and its
train/calibration/validation evaluation has already been used. Do not tune
another candidate against those same validation observations; a new attempt
needs a newly approved, untouched validation split. No current candidate has
such a split, so the daily-bias model remains unavailable and no Colab job is
queued.

## Data, splits, and compute budget

- Dataset version observed locally: `2026-11-28` (BTCUSDT and ETHUSDT). Current
  configured primary timeframe is 1h. Configured chronological split: train
  through `2024-06-30`; validation `2024-07-01` through `2025-06-30`; locked test
  begins `2025-07-01`. Purge the label horizon at each boundary. Fit scalers,
  thresholds, calibration and model-selection decisions using training/validation
  only as appropriate; never evaluate or tune against the locked test.
- Available local artifacts: logistic regression, LightGBM, five-seed GRU
  checkpoints per existing symbol, validation JSON reports, and analog scalers.
  Existing scores are context, not proof that a proposed daily or path target is
  solved; use baselines for each new target.
- Colab budget: the daily-bias run previously displayed 199.98 units after its
  run. The Fractal Finder pilot started with 199.97; the UI later displayed
  199.96 while its session was active and 199.95 after deletion. The final view
  showed zero sessions and approximately 0 units/hour. These two-decimal
  readings are rounded, not an exact charge record. The training
  cell ran 122.665 seconds; its runner estimated 0.0027 units. The pilot's hard
  cap was 15 units, with two reserved for setup/shutdown. Keep at least 95 units
  unallocated unless the owner approves another scoped job.
- Colab does not guarantee a specific GPU and says hardware/resource limits can
  vary; treat the unit bands below as planning reserves, not quoted consumption.
  Before this approved run, check the standard-CPU runtime and displayed unit
  rate; stop if the 15-unit cap cannot be honored. This job-specific approval
  applies only to the Fractal Finder pilot. Ask separately before any other
  training job. [Colab FAQ](https://research.google.com/colaboratory/faq.html)
  explains that hardware availability and resource limits vary over time.

## Candidate jobs

| Job / model | Why it may be needed | Baseline to beat | Data and split | Features | Where / estimated time | Estimated Colab units | Success criterion | Artifact to save | Recommendation |
| --- | --- | --- | --- | --- | --- | ---: | --- | --- | --- |
| Daily bias: logistic regression with Platt calibration; no challenger in this run | Produce the requested calibrated bullish/bearish probability from conditions available at the UTC day open | Implemented training base-rate and previous-day persistence baselines evaluated on the same late-validation days | Existing BTC/ETH 1h history aggregated causally to UTC day; training through 2024-06-30, validation 2024-07-01 through 2025-06-30; first validation half calibrates, later half evaluates | Only prior closed-day features; no same-day high/low/close or forming candle | Colab CPU runtime; under 1 hour. No GPU or TPU. Stop if the selected accelerator or displayed rate changes from CPU / approximately 0.08 units per hour. | Completed once; balance displayed 200 before and 199.98 after (two-decimal UI precision) | Retain only if paired 95% seven-observation moving-block bootstrap upper bound for Brier(candidate-baseline) is below 0 against both baselines and evaluation ECE <= 0.10; report balanced accuracy, Brier, log loss, calibration and bootstrap intervals. | Metrics only: ignored `ml/results/daily_bias_20261207T192232Z-fe234890.json`; no model artifact passed retention | Completed 2026-12-08 with seed 42; the validation evaluation is spent. Do not tune against that split or the locked holdout; a new attempt needs an untouched validation split. |
| Fractal path model: one-seed compact 1D CNN quantile path head | Compare learned path estimation with the deterministic Fractal Finder baseline | Existing 48-bar z-normalized Euclidean retrieval, k=50 and 72-bar spacing; top-200 shortlist with banded DTW radius-5 sensitivity | Closed 1h history; train through 2024-06-30; early and late validation blocks through 2025-06-30; 24-bar ATR-normalized path; purge each boundary | Existing nine `ml/sequences.py` features; z-normalized close shapes and ATR-normalized paths; no raw OHLCV export | Standard Colab CPU only; at most 2 hours, early stopping, no package installation | **Approved cap: 15 maximum** (2 reserved; estimated training-cell use 0.0027 units) | Retain weights for further review only if CNN median path MAE beats Euclidean with paired seven-query block-bootstrap 95% upper bound below zero and central 50% interval coverage is 0.40-0.60; otherwise metrics only. DTW is reported as sensitivity. No locked-test selection. | Metrics JSON only at ignored local path `ml/results/fractal_path_20261208T050211Z.json`; no candidate state dict passed retention. | Completed once on Colab CPU on 2026-12-08; failed retention for both symbols. Do not rerun without separate owner approval; model integration needs separate review. |
| Key-level reaction score: logistic regression, LightGBM challenger if needed | Score the probability that a profile/pivot/weekly/Fibonacci level meets an agreed reaction rule | Per-level-type training reaction frequency and a simple distance/range rule | Event rows from training period; validation event rows from 2024-07-01–2025-06-30; purge the forward reaction horizon | Candidate type, distance in ATR, profile volume share, approach direction, volatility regime and prior touches, all known at the candidate time | Colab CPU or lab PC; <1 hour once the F7 event/label pipeline exists | 0 | Outperform the base-rate baseline on validation Brier/log loss with calibration and bootstrap intervals; report type-specific N and do not score types with inadequate cases as reliable. | Unique `ml/results/level_reaction_<symbol>_<run-id>.json` plus model/config/seed/version/commit | Worth training only after the reaction definition and candidate construction are frozen; otherwise use transparent historical statistics. |
| Explainer LoRA candidate: Qwen3-1.7B-Instruct + LoRA adapter | Test whether a small model improves plain-language clarity over the existing deterministic explainer while using only validated payloads | Current deterministic template + numeric validator + advice-wording check + fallback | Curated question/answer pairs rendered from training-period validated payloads and glossary; time-separated validation prompts; no locked-test payloads | Validated indicator/evidence fields and glossary text; the model must not calculate or invent numbers | Lab GPU if confirmed or Colab GPU; 4–10 GPU hours (rough) | 35–70 provisional reserve | Must pass the same numeric validator with zero unsupported claims and no forbidden advice; blinded clarity ratings must improve over templates. If not, do not retain the model. | Adapter, pinned training config, fixed seed, prompt/evaluation set IDs, metrics JSON, dataset version and commit; store outside Git unless policy approves artifacts | Defer for v0.50 by default: current templates already meet grounding/fallback needs and the domain is narrow. If F9 strictly requires a trained model, authorize a small experiment after examples and GPU are reviewed. |

## Method and artifact rules

- No job starts before its target/labels and acceptance criteria are frozen in
  the protocol and the owner approves that specific training job. The Fractal
  Finder pilot approval was received on 2026-12-08; it does not approve any
  other run. Never start another Colab runtime or spend compute units without
  its own approval.
- If a GPU job is approved, prepare a ready-to-run notebook under `colab/` with
  pinned versions, fixed seed, train/validation-only loading, early stopping,
  checkpoints, a metrics JSON saved to Drive or downloaded, and a stop condition.
  Add instructions for accelerator, estimated duration/units, inputs, outputs, and
  copy-back. Prepare each notebook after its job design is reviewed.
- Save every result under a new, non-overwriting name in `ml/results/`, with
  metrics JSON, config, seed, dataset version and Git commit. Keep model weights
  and real data out of Git.
- Qwen3-1.7B's official model card lists 1.7B parameters and Apache-2.0. Its
  bf16 parameter weights alone are roughly 3.4 GB (1.7 billion × 2 bytes), before
  runtime/optimizer overhead. [Official Qwen3-1.7B model card](https://huggingface.co/Qwen/Qwen3-1.7B).
- Rules/statistics should remain rules/statistics: daily rates, Wilson intervals,
  session summaries, analog retrieval and deterministic levels do not need a
  neural model just because the product uses the word AI.

## Daily-bias Colab package checkpoint

- Prepared `backend/app/export_daily_bias_dataset.py` to write engineered
  training/validation rows and a hash-checked metadata sidecar. The shared
  loader caps the export at `val_end`; the locked test is not loaded.
- Prepared `colab/daily_bias/daily_bias_cpu.ipynb` and
  `ml/daily_bias_colab.py`. The notebook defaults to a false run gate, requests
  a CPU runtime, installs pinned packages only after approval, and downloads
  metrics plus a retained model artifact (if it passes the predeclared rule).
- A private export was generated outside the repository for dataset version
  `2026-11-28`: 1,168 training rows and 365 validation rows per symbol. It
  contains engineered features and labels only; its metadata records the
  SHA-256 and split boundaries. The notebook, CSV, sidecar and runner were
  uploaded to the confirmed Colab account. No raw candles were uploaded.
- One approved seed-42 run completed on a standard CPU. Training covered
  2021-01-15 through 2024-06-30 (N=1,168 per symbol); calibration used
  2024-07-01 through 2024-12-29 (N=182); evaluation used 2024-12-30 through
  2025-06-30 (N=183). The locked test period was not loaded or inspected.
- Retention failed for both symbols. BTC Brier was 0.253528 (base-rate 0.250516,
  persistence 0.252010); the paired 95% upper bounds for model-minus-baseline
  Brier were +0.012602 and +0.011718. ETH Brier was 0.253241 (base-rate
  0.250279, persistence 0.248281); the corresponding upper bounds were
  +0.011769 and +0.012488. ECE passed 0.10 for both, but the required Brier
  comparison did not. No model artifact was retained; the metrics JSON is saved
  locally at the ignored path `ml/results/daily_bias_20261207T192232Z-fe234890.json`.
- Colab's pinned-package installation reported dependency conflicts with its
  bundled Google Colab/pandas and numba/numpy requirements; the upload and
  training process nevertheless completed successfully. Resolve those
  environment conflicts before any future Colab experiment.
- After copying the result and restoring the saved notebook approval gate to
  `False`, the Colab runtime was disconnected and deleted with owner
  confirmation. Colab displayed 199.98 units, 0 active sessions and 0
  units/hour. The balance display is rounded. The owner later approved only the
  separate bounded Fractal Finder pilot described above; no other job is
  approved.

## Fractal path pilot package checkpoint

- Froze protocol 1.0 before training with the approved 48/24 definition, one
  11:00 UTC query per day, nine sequence features, early-stopping validation
  block, purged later evaluation block, Euclidean baseline and bounded DTW
  sensitivity. The model pilot is CPU-only and limited to 15 Colab units / two
  training hours.
- Added `ml/fractal_pilot.py` and `ml/fractal_path_colab.py`, focused tests,
  `colab/fractals/fractal_path_pilot.ipynb`, and copy-back instructions. No
  package installation is required. The Colab runner accepts only the
  hash-checked engineered NPZ, requires the owner-approved flag, checks split
  boundaries, and refuses a GPU runtime or a compute estimate beyond the cap.
- Generated the private dataset and upload ZIP outside Git under
  `C:\Users\hp\AppData\Local\Temp\DATANEXIS_fractal_pilot_20261208`. Dataset
  version is `2026-11-28`; SHA-256 is
  `1db5382d9d447085101a2b207755696cd9cad3da4fee40d57b48e642114a7eba`; NPZ
  size is 24,321,400 bytes. Per symbol: 1,218 daily training queries, 181
  purged early-validation queries, 182 later evaluation queries, and 38,281
  complete hourly retrieval candidates. The export cutoff is exclusive at
  `2025-07-01T00:00:00Z`. It contains no raw OHLCV.
- Focused verification passed: 9 tests across `test_fractal_pilot.py` and
  `test_fractal_path_colab.py`; notebook JSON and code cells compile; the local
  runner validated both symbols' arrays, hashes and date boundaries without
  training. The owner-approved Colab run used the standard CPU runtime, seed
  42, PyTorch 2.14.1+cpu and NumPy 2.4.6. It trained for 122.665 seconds and
  completed 28 BTC / 29 ETH epochs, with 1,218 training rows and 181 early-
  validation rows per symbol. Evaluation used 182 later-validation queries per
  symbol from 2024-12-30 through 2025-06-29; data export ended before
  2025-07-01. No raw OHLCV or locked-test data was uploaded or accessed.
- BTC path MAE (ATR units) was CNN 2.1840, Euclidean 2.1830 and DTW sensitivity
  2.1787. CNN-minus-Euclidean paired 95% block-bootstrap CI was [-0.0243,
  +0.0302]; central 50% interval coverage was 48.1%. ETH MAE was CNN 2.1263,
  Euclidean 2.1055 and DTW 2.1167; paired difference CI was [-0.0086, +0.0513]
  and coverage was 51.1%. Both CNN point estimates were worse than Euclidean;
  both confidence intervals crossed zero. The required improvement criterion
  therefore failed for both symbols. No weights were retained; the downloaded
  ZIP contains only `fractal_path_pilot_metrics.json`.
- The runner estimates 0.0027 units for the 122.665-second training cell. The
  Colab balance display moved from 199.97 at preflight to 199.96 while the
  session was active and 199.95 after deletion; these rounded values do not
  establish the exact session charge. The saved notebook gate is restored to
  `False`. The owner confirmed runtime deletion; Colab shows zero active
  sessions and approximately 0 units/hour.
