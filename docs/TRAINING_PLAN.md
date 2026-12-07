# DATANEXIS v0.50 training plan

**Status:** The owner-approved daily-bias CPU experiment completed on Colab on
2026-12-08. It used one standard CPU runtime (no GPU/TPU); the training cell
ran for 37 seconds. Colab displayed 200 units before and 199.98 afterward at a
rate of about 0.08 units/hour while connected; the UI rounds the balance to
two decimals, so this is not an exact charge record. The runtime was reset after
the run and now shows 0 active sessions and 0 units/hour. The model failed the
predeclared retention rule for both symbols, so no model artifact was retained.
The local machine remains training-prohibited. The historical final holdout is
spent, so comparisons use training/validation only.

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
- Colab budget: **199.98 units currently displayed** after the bounded CPU run
  (200 before it). Reserve at most 105 provisionally for the two possible GPU
  experiments below and keep at least 95 unallocated. The displayed 0.02-unit
  change is rounded UI precision, not an exact meter reading. Keep each future
  job separately approved and bounded; do not start a job that could consume
  the remaining budget in one run.
- Colab does not guarantee a specific GPU and says hardware/resource limits can
  vary; treat the unit bands below as planning reserves, not quoted consumption.
  Before any run, check the actual accelerator and the unit estimate shown in
  the runtime, revise this table, and ask the owner before starting. [Colab FAQ](https://research.google.com/colaboratory/faq.html)
  explains that GPU availability and resource limits vary over time.

## Candidate jobs

| Job / model | Why it may be needed | Baseline to beat | Data and split | Features | Where / estimated time | Estimated Colab units | Success criterion | Artifact to save | Recommendation |
| --- | --- | --- | --- | --- | --- | ---: | --- | --- | --- |
| Daily bias: logistic regression with Platt calibration; no challenger in this run | Produce the requested calibrated bullish/bearish probability from conditions available at the UTC day open | Implemented training base-rate and previous-day persistence baselines evaluated on the same late-validation days | Existing BTC/ETH 1h history aggregated causally to UTC day; training through 2024-06-30, validation 2024-07-01 through 2025-06-30; first validation half calibrates, later half evaluates | Only prior closed-day features; no same-day high/low/close or forming candle | Colab CPU runtime; under 1 hour. No GPU or TPU. Stop if the selected accelerator or displayed rate changes from CPU / approximately 0.08 units per hour. | Completed once; balance displayed 200 before and 199.98 after (two-decimal UI precision) | Retain only if paired 95% seven-observation moving-block bootstrap upper bound for Brier(candidate-baseline) is below 0 against both baselines and evaluation ECE <= 0.10; report balanced accuracy, Brier, log loss, calibration and bootstrap intervals. | Metrics only: ignored `ml/results/daily_bias_20261207T192232Z-fe234890.json`; no model artifact passed retention | Completed 2026-12-08 with seed 42. No further run is approved; do not train on this laptop. |
| Fractal path model: compact 1D CNN/GRU quantile path head | Compare learned path estimation with the simple historical-window baseline requested by F2 | Z-normalized 48-bar Euclidean nearest-neighbour paths; DTW as a sensitivity baseline | Closed 1h windows with fully known future H=24 bars (proposed); training/validation only, purged by H; fit feature scaling on train | Scale-free returns/range/volume/structure context with price path normalized by ATR; all values closed at as-of | Lab GPU if confirmed, otherwise Colab GPU; 2–6 GPU hours (rough) | 15–35 provisional reserve | Lower validation path MAE/normalized RMSE than baseline with reasonable predeclared interval coverage and bootstrap uncertainty; choose the winner even if it is the simple baseline. No test-set selection. | Unique `ml/results/fractal_<symbol>_<run-id>.json`, model/checkpoint, scaler, config, seed, data version and commit | Worth one bounded pilot because it is explicitly required by F2; keep it only if it beats the simple baseline. |
| Key-level reaction score: logistic regression, LightGBM challenger if needed | Score the probability that a profile/pivot/weekly/Fibonacci level meets an agreed reaction rule | Per-level-type training reaction frequency and a simple distance/range rule | Event rows from training period; validation event rows from 2024-07-01–2025-06-30; purge the forward reaction horizon | Candidate type, distance in ATR, profile volume share, approach direction, volatility regime and prior touches, all known at the candidate time | Colab CPU or lab PC; <1 hour once the F7 event/label pipeline exists | 0 | Outperform the base-rate baseline on validation Brier/log loss with calibration and bootstrap intervals; report type-specific N and do not score types with inadequate cases as reliable. | Unique `ml/results/level_reaction_<symbol>_<run-id>.json` plus model/config/seed/version/commit | Worth training only after the reaction definition and candidate construction are frozen; otherwise use transparent historical statistics. |
| Explainer LoRA candidate: Qwen3-1.7B-Instruct + LoRA adapter | Test whether a small model improves plain-language clarity over the existing deterministic explainer while using only validated payloads | Current deterministic template + numeric validator + advice-wording check + fallback | Curated question/answer pairs rendered from training-period validated payloads and glossary; time-separated validation prompts; no locked-test payloads | Validated indicator/evidence fields and glossary text; the model must not calculate or invent numbers | Lab GPU if confirmed or Colab GPU; 4–10 GPU hours (rough) | 35–70 provisional reserve | Must pass the same numeric validator with zero unsupported claims and no forbidden advice; blinded clarity ratings must improve over templates. If not, do not retain the model. | Adapter, pinned training config, fixed seed, prompt/evaluation set IDs, metrics JSON, dataset version and commit; store outside Git unless policy approves artifacts | Defer for v0.50 by default: current templates already meet grounding/fallback needs and the domain is narrow. If F9 strictly requires a trained model, authorize a small experiment after examples and GPU are reviewed. |

## Method and artifact rules

- No job starts before its target/labels and acceptance criteria are frozen in the
  protocol and the owner approves the training job. Never start a Colab runtime
  or spend compute units without asking first.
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
  confirmation. Colab now displays 199.98 units, 0 active sessions and 0
  units/hour. The balance display is rounded; no second job is approved.
