# Bounded Fractal Finder pilot

This package supports the owner's one approved, 15-compute-unit pilot. It does
not integrate a model into the API or authorize additional training.

## Prepare the private upload

From the project root, choose a new directory outside the repository and run:

```powershell
.\.venv\Scripts\python.exe -m ml.fractal_pilot `
  --output "$env:TEMP\datanexis-fractal-pilot\fractal_path_pilot.npz" `
  --bundle-output "$env:TEMP\datanexis-fractal-pilot\fractal_path_pilot_bundle.zip"
```

The exporter uses the shared feature loader, which caps its monthly Parquet
reads at 2025-06. The ZIP contains only the NPZ, its SHA-256 sidecar and
`fractal_path_colab.py`. The NPZ contains nine closed-bar sequence features,
z-normalized 48-close shapes, ATR-normalized 24-step paths and UTC split
timestamps. It contains no raw OHLCV values. Keep the NPZ, sidecar, ZIP, result
ZIP and any candidate weights private and outside Git.

## Run in the confirmed Colab account

1. Open `fractal_path_pilot.ipynb` in the confirmed Google Colab account.
2. Select a runtime only after checking its displayed balance and usage rate.
   The notebook runs without package installation and uses a GPU if present.
3. Upload the private `fractal_path_pilot_bundle.zip` when prompted. Confirm
   the printed dataset version, split dates, row counts and SHA-256.
4. Enter the displayed available-unit balance and rate in the preflight. It
   reserves 2 units and refuses any runtime whose two-hour maximum cannot fit
   inside the 15-unit cap. Keep the owner approval gate false until preflight
   succeeds; the approval in chat applies to this pilot only.
5. Run the model cell once, download `datanexis_fractal_pilot_result.zip`, and
   restore `OWNER_APPROVED = False` in the notebook before saving it.
6. Copy the result ZIP to a private location outside the repository. Disconnect
   and delete the Colab runtime after verifying the download so no idle session
   continues to consume units.

## Copy results back

Keep the original result ZIP in a private directory. Review
`fractal_path_pilot_metrics.json`, verify its dataset SHA-256 and run ID, and
record its path and findings in `docs/TRAINING_PLAN.md`. If a candidate weights
file exists, it passed only the predeclared pilot retention rule; it still
needs independent review and a separate approval before any API integration or
additional training. Do not copy weights or real data into Git. A failed
retention rule means metrics only and the deterministic Fractal Finder remains
the selected method.

The notebook and runner never read or import a final-test partition. Do not run
`test_final_evaluation.py` or inspect the locked test data.
