# Troubleshooting

## Dashboard reports that the API is unavailable

Start FastAPI in one terminal from the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload
```

Check `http://127.0.0.1:8000/health`; it should return `{"status":"ok"}`.
Keep Vite running in a second terminal at `http://127.0.0.1:5173`. Vite proxies
the dashboard's `/api` requests to port 8000.

## Market data returns 404 or is unavailable

The API reads local cleaned and derived data from `config/settings.yaml`; large
datasets are intentionally not committed. Confirm the required symbol and
timeframe partitions are present and match the configured paths. The project
supports BTC/USDT and ETH/USDT at 5m, 15m, 1h, 4h and 1d when corresponding data
exists. A timeframe selector does not create missing data.

## Model prediction reports missing or incompatible artifacts

Model files and validation reports are local-only. Check `paths.models` in
`config/settings.yaml`, and verify that the model artifacts, validation
reports, dataset version and manifest correspond to the same approved data
build. The Model Lab only predicts on the primary 1h timeframe. Do not retrain
to work around missing laptop artifacts; training remains a lab-PC task.

## Account bootstrap or login fails

Copy `.env.example` to `.env`, set a private bootstrap secret of at least 32
characters, then apply the database migration from the project root:

```powershell
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
```

Bootstrap works only once, before the first account is created. If the
database already has an administrator, use administrator-created accounts
instead. Keep `.env` and `data/datanexis.sqlite3` private and out of Git.
See [ACCOUNTS.md](ACCOUNTS.md) for complete account and backup guidance.

## `npm ci` reports a dependency error

Run it from the `frontend` directory with Node.js 22.12 or later and npm. Stop
the Vite development server first so Windows can release native frontend files.
The
package versions are pinned in `package.json` and `package-lock.json`; use
`npm ci` rather than `npm install` to reproduce the lockfile. Do not bypass peer
dependency checks with `--force` or `--legacy-peer-deps`.

## Frontend typecheck or build fails

From `frontend`, run `npm ci`, then `npm run typecheck` and `npm run build`.
Read the first TypeScript error in the output; the build intentionally rejects
unused or invalid TypeScript before generating `dist`.

## Live candles are offline

Live mode connects directly to the public Binance spot WebSocket and is
display-only. A blocked or unavailable WebSocket leaves historical candles and
evidence available. Replay mode disables live updates. Live candles never
change the evidence calculation or stored market history.

## Tests show the Starlette/httpx warning

The current backend suite may emit a Starlette/httpx TestClient deprecation
warning even when all tests pass. Treat test failures separately from this
warning; update the test-client dependency only as a deliberate dependency
change.
