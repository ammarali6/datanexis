# DATANEXIS v0.50 training plan

**Status:** Colab use is owner-approved as an alternative to the lab PC. The
daily-bias CPU run was approved on 2026-12-08 but has not started. The local
machine has CPU-only PyTorch; the confirmed Colab account shows 200 compute
units available and a CPU usage rate of approximately 0 units/hour. The
historical final holdout run is spent, so comparisons use training/validation
only.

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
- Colab budget: **200 units available by owner report**. Reserve at most 105
  provisionally for the two possible GPU experiments below and keep at least 95
  unallocated. CPU jobs and confirmed lab-GPU jobs use 0 Colab units.
- Colab does not guarantee a specific GPU and says hardware/resource limits can
  vary; treat the unit bands below as planning reserves, not quoted consumption.
  Before any run, check the actual accelerator and the unit estimate shown in
  the runtime, revise this table, and ask the owner before starting. [Colab FAQ](https://research.google.com/colaboratory/faq.html)
  explains that GPU availability and resource limits vary over time.

## Candidate jobs

| Job / model | Why it may be needed | Baseline to beat | Data and split | Features | Where / estimated time | Estimated Colab units | Success criterion | Artifact to save | Recommendation |
| --- | --- | --- | --- | --- | --- | ---: | --- | --- | --- |
| Daily bias: logistic regression with Platt calibration; no challenger in this run | Produce the requested calibrated bullish/bearish probability from conditions available at the UTC day open | Implemented training base-rate and previous-day persistence baselines evaluated on the same late-validation days | Existing BTC/ETH 1h history aggregated causally to UTC day; training through 2024-06-30, validation 2024-07-01 through 2025-06-30; first validation half calibrates, later half evaluates | Only prior closed-day features; no same-day high/low/close or forming candle | Colab CPU runtime; under 1 hour. No GPU or TPU. Stop if the selected accelerator or displayed rate changes from CPU / approximately 0 units per hour. | Approximately 0 units/hour shown 2026-12-08; 200 units available | Retain only if paired 95% seven-observation moving-block bootstrap upper bound for Brier(candidate-baseline) is below 0 against both baselines and evaluation ECE <= 0.10; report balanced accuracy, Brier, log loss, calibration and bootstrap intervals. | Unique `ml/results/daily_bias_<symbol>_<run-id>.json` plus config, seed 42, dataset version, data SHA-256 and commit; model artifact only if retained | Owner approved one CPU run on 2026-12-08. No runtime started yet. Do not train on this laptop. |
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
  SHA-256 and split boundaries. The notebook code was uploaded to the confirmed
  Colab Drive and remains unexecuted; the CSV, sidecar and runner have not been
  uploaded.
- The owner approved this CPU-only job on 2026-12-08. Colab shows 200 units
  available, CPU usage approximately 0 units/hour, zero active sessions, and
  no connected runtime. No model has been trained and no compute units have
  been spent. The notebook run gate remains false until runtime review.
