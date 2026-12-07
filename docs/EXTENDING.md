# Developer extension guide

Keep calculations in the Python backend and treat the frontend as a consumer of
validated API responses. Before changing a definition, update
[protocol.md](protocol.md) and [feature_manifest.md](feature_manifest.md), then
add focused tests for the changed behavior. Never use the locked test split to
choose thresholds, features or model variants.

## Add an indicator

1. Implement the calculation in `backend/app/services/features/indicators.py`
   (or a new feature module if it is not an indicator).
2. Wire it into `compute_features` in
   `backend/app/services/features/pipeline.py`. Keep inputs causal: only use
   closed candles available at the feature row's close.
3. If the feature enters model training, add it to the ordered schema in
   `ml/features.py` and update the model feature contracts and tests. Do not
   feed raw prices or future values into scale-free model inputs.
4. Document its definition and availability in `docs/protocol.md` and
   `docs/feature_manifest.md`.
5. Add unit tests, including a truncated-series check where applicable, then
   run `.\.venv\Scripts\python.exe -m pytest -q --ignore=backend/tests/test_final_evaluation.py`.

## Add a dashboard panel

The React dashboard's panel IDs and labels are in `WIDGETS` in
`frontend/src/App.tsx`; `renderWidget` defines each panel. Add the new ID to the
`WidgetId` union and registry, implement its view, and ensure the saved-layout
loader rejects unknown IDs. Add or adjust styles in `frontend/src/styles.css`.
If the panel uses new API data, update the matching response types and API
contract tests before wiring it into the UI.

The current layout supports show/hide, up/down ordering and vertical resizing.
Drag-and-drop is not implemented.

## Add a model family

Model serving is registered in `ml/registry.py`; API response types are in
`backend/app/schemas/model.py`, and routes are in
`backend/app/api/routes.py`. Follow the existing model adapter contracts for
loading, version/data compatibility, predictions and feature-driver evidence.
Update registry validation names, artifact paths, metadata checks, test
fixtures, and the Model Lab's `MODEL_FAMILIES` list in
`frontend/src/App.tsx` together.

Training and tuning belong on the lab PC after confirming the approved data
and GPU environment. Do not train on the laptop, alter the locked test split,
or rerun the one-time final test. Keep validation-only metrics separate from
final-test results and label probabilities with the existing research
disclaimer.

## Add a timeframe or symbol

The configured values live in `config/settings.yaml`; timeframe durations and
validation are defined in `backend/app/schemas/ohlcv.py` and
`backend/app/services/evidence_service.py`. The frontend market/timeframe
selectors are `SYMBOLS` and `TIMEFRAMES` in `frontend/src/App.tsx`.

Add a timeframe only after its UTC candle history and cleaned/derived data are
available. Update timeframe conversion, history start dates, API validation,
frontend controls, tests and data documentation consistently. Supervised model
inference remains limited to the configured primary 1h timeframe. Adding a
symbol also requires its validated data, model artifacts and validation report;
the frontend selector alone does not make it supported.

## Add a theme

Add the theme name and label to `ThemeName` and `THEMES` in
`frontend/src/App.tsx`, define its CSS variables in `frontend/src/styles.css`,
and check chart candle colors and focus indicators against the canvas and
surface colors. Preserve the existing Classic, Blue / orange, Dark and
Monochrome choices. Theme changes are account preferences when signed in.

## Add an explainer topic

Add reviewed terminology to `docs/explainer_glossary.yaml` and, when needed,
add deterministic templates in `backend/app/services/narration/explainer.py`.
Templates may describe validated evidence but must not calculate model or
market values, invent numeric claims, or provide trading advice. Add tests for
accepted evidence, unsupported numbers, and the safe fallback.

## Verify changes

From the repository root, run backend tests:

```powershell
.\.venv\Scripts\python.exe -m pytest -q --ignore=backend/tests/test_final_evaluation.py
```

From `frontend`, run:

```powershell
npm run typecheck
npm run build
```

The same backend and frontend checks run in GitHub Actions. For local setup
problems, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
