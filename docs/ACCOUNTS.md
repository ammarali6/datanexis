# Accounts and saved user data

Public sign-up, sign-in, email confirmation, and password recovery use Supabase
Auth. The frontend stores only the project URL and a public publishable key in
its ignored local environment file. Saved preferences, drawings, indicator
sets, layouts, watchlist entries, and notes are stored in Supabase Postgres with
row-level security (RLS). The FastAPI API independently verifies Supabase
access tokens before serving Explain and Model Lab endpoints.

The old FastAPI/SQLite account routes are no longer registered. Their legacy
service and migration files remain in the repository but are not part of the
active runtime. Do not run the old account migrations as part of Supabase
setup. Existing SQLite account data is not copied to Supabase.

## Local configuration

1. Create `frontend/.env.local` from `frontend/.env.example` and set only:
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. A legacy `anon` JWT
   is accepted during key rotation. Never put a `service_role` or
   `sb_secret_` key in the frontend.
2. Copy the root `.env.example` to `backend/.env` and set `SUPABASE_URL`. No
   server key or database password is required by the current API.
3. Run `npm run check:env` from `frontend`. It prints only whether each value
   is set and exits with an error if required configuration is missing or a
   privileged key is detected.
4. Follow [Supabase project setup](SUPABASE_SETUP.md) to apply the migration,
   configure email and redirects, and run the two-user RLS check.

With configuration absent, public market endpoints remain available. Explain
and Model Lab require a valid Supabase bearer token; protected requests fail
closed if backend Supabase configuration is missing or its signing keys cannot
be fetched.

## Supabase data ownership

The migration `supabase/migrations/0001_user_data.sql` creates these tables:

- `user_preferences`
- `drawings`
- `indicator_sets`
- `layouts`
- `watchlist`
- `notes`
- `profiles`

Each user-data table has RLS enabled and policies scoped to `auth.uid()`. The
frontend also filters queries by the current signed-in user ID, but the database
policies are the security boundary. The schema limits saved JSON payloads to
256 KiB (preferences theme to 32 KiB) and supports BTC/USDT, ETH/USDT and the
configured chart timeframes. Account data is never sent to TradingView.

Reading history and the former FastAPI JSON export/deletion endpoints have not
been migrated. Deleting a Supabase Auth user cascades through the tables in the
new migration, but DATANEXIS does not currently expose an account-deletion
screen or server workflow. Do not promise export, deletion, cross-device email
delivery, or production hosting until those flows are configured and manually
verified.

## API token boundary

The browser sends the Supabase access token as `Authorization: Bearer <token>`
for `/explain`, `/explain/indicators`, `/model/predict`, and
`/model/validation`. FastAPI uses the project's asymmetric JWKS endpoint and
checks signature, expiry, issuer, `authenticated` audience, subject, and role.
Legacy HS256 tokens are intentionally unsupported; configure an asymmetric
Supabase signing key. Market history and public metadata endpoints remain
public. FastAPI does not accept browser-supplied user IDs or roles as authority.
