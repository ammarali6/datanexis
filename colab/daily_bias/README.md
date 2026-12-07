# Daily bias Colab package

The owner approved Colab as an alternative training environment on 2026-12-07.
This package is prepared only: it has not started a runtime, uploaded data, or
spent compute units. The daily-bias logistic experiment uses CPU; save the
Colab GPU budget for the later Fractal pilot.

## Data preparation on the project laptop

From PowerShell, export only engineered training and validation rows. Choose a
new output path outside the repository:

```powershell
Set-Location U:\DATANEXIS_FYP\backend
..\.venv\Scripts\python.exe -m app.export_daily_bias_dataset --output "C:\Users\hp\Downloads\daily_bias_train_validation.csv"
```

The command writes a CSV and adjacent `.metadata.json` sidecar. It uses the
shared history loader, reads only partitions through the configured validation
end, and includes only engineered features and daily labels. It refuses to
overwrite an existing export. Review the sidecar's dataset version, date
boundaries, counts, and SHA-256. Keep both files private and out of Git.

## Colab procedure

1. Open `daily_bias_cpu.ipynb` in your Colab account. Select a standard CPU
   runtime; this model does not need a GPU. Check the runtime's displayed unit
   estimate before starting. Colab resources and availability can change; see
   the [official FAQ](https://research.google.com/colaboratory/faq.html).
2. Do not run cells until the separate daily-bias job approval is given. The
   first code cell is an explicit `False` gate. The approved run requires
   changing it to `True` after checking the notebook, data package, and runtime
   estimate.
3. When authorized, run the cells in order and upload the exporter CSV,
   metadata sidecar, and `ml/daily_bias_colab.py` when prompted. The notebook
   installs pinned packages, verifies the file hash/date/split, then trains one
   logistic model per symbol. It fits standardization and model weights on
   training data only, fits Platt calibration on the first half of validation,
   and compares on the untouched later half against the training base rate and
   previous-day persistence baselines.
4. The model is retained only when paired bootstrap intervals show lower Brier
   score than both baselines and evaluation expected calibration error is at
   most 0.10. Otherwise the notebook returns metrics only. It downloads a ZIP
   containing the metrics and any retained model artifact. Do not upload that
   ZIP to Git; copy it back for review and API integration.

The notebook validates that the export contains no rows after the validation
end and rejects any split other than `train` or `validation`. The locked test
is never included in the export, mounted, or read by this notebook.
