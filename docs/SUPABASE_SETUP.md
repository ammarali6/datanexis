# Supabase setup for DATANEXIS

This setup keeps email/password identity in Supabase Auth and saved user data
in Supabase Postgres with per-row RLS. The frontend uses a publishable key;
FastAPI validates access tokens using public asymmetric signing keys. Neither
application needs a service-role key or database password.

## 1. Apply the database schema

In the Supabase project dashboard, open **SQL Editor**, paste the contents of
[`supabase/migrations/0001_user_data.sql`](../supabase/migrations/0001_user_data.sql),
and run it as the project owner. Review that all seven tables have RLS enabled
and policies for each operation are limited to the matching `auth.uid()`.
Do not put a service key or database password into the SQL file.

## 2. Configure Auth URLs and email

In **Authentication → URL Configuration**:

- Set the local site URL to `http://localhost:5173`.
- Add `http://localhost:5173/auth/callback` as a signup confirmation redirect.
- Add `http://localhost:5173/reset-password` as a password recovery redirect.
- Before hosting, add the real HTTPS site URL and its exact callback/recovery
  paths. Do not use a broad wildcard in production.

In **Authentication → Sign In / Providers → Email** (dashboard wording can
vary):

- Enable email/password sign-in and email confirmation.
- Set the minimum password length to at least 12 characters, matching the UI.
- Configure the project's SMTP provider before public use. For Brevo SMTP,
  use host `smtp-relay.brevo.com`, port `587`, and the SMTP login and key from
  the Brevo account. Enter credentials only in the Supabase dashboard, verify
  the sender domain/address, and check the provider's current sending limits.
- Keep Supabase's email request rate limits enabled. DATANEXIS also applies a
  60-second client cooldown for confirmation and recovery requests.

Optional CAPTCHA protection uses Cloudflare Turnstile. Create a Turnstile site
for each environment, enable the CAPTCHA provider in Supabase Auth settings,
and set only the public site key as `VITE_CAPTCHA_SITE_KEY`. Configure the
Turnstile secret only in Supabase. Leave the frontend variable blank if CAPTCHA
is not configured at both ends.

## 3. Configure the signing key

FastAPI accepts Supabase's asymmetric JWT algorithms (ES256, RS256, or EdDSA)
and downloads the project's public JWKS. In **Project Settings → JWT Keys**,
confirm the active signing key is asymmetric and allow the project to complete
any signing-key rotation before testing. HS256 is intentionally rejected so
the backend never needs the shared JWT signing secret. The API checks issuer,
signature, expiry, audience `authenticated`, subject, and role.

## 4. Configure local apps without sharing values

Copy `frontend/.env.example` to `frontend/.env.local` and fill in these two
values from the project's API/Connect settings:

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
VITE_API_BASE_URL=http://127.0.0.1:8000
VITE_CAPTCHA_SITE_KEY=
```

Use the **publishable** key (or a legacy anon key during migration). Do not
paste a service-role/secret key in chat, source code, a Vite variable, or a
commit. Copy the root `.env.example` to `backend/.env` and set only the project
URL:

```dotenv
SUPABASE_URL=https://<project-ref>.supabase.co
```

Run `npm run check:env` inside `frontend`; it reports set/missing status only
and never prints a value. Start FastAPI and Vite using the commands in the
repository README. The frontend must still show a configuration error when
either public client value is missing.

## 5. Verify ownership with two test accounts

1. Create two disposable accounts through the DATANEXIS signup page and confirm
   both addresses. Do not use personal or production data for this test.
2. In **Authentication → Users**, copy the two test users' UUIDs. Replace the
   two UUIDs at the top of `supabase/tests/rls_check.sql` and run the complete
   script in SQL Editor.
3. Confirm every `user_b_*_visible` count is `0` and every cross-user UPDATE
   and DELETE reports `UPDATE 0` or `DELETE 0`. The script rolls back its test
   rows.
4. Sign into the app separately as each test user. Save different preferences,
   drawings, layouts, indicator sets, watchlist entries, and notes. Verify each
   user sees only their own items. The SQL check validates database isolation;
   this app-level check validates frontend mapping and CRUD.
5. Sign out and confirm Explain/Model Lab return `401`. With a valid session,
   confirm those calls carry a bearer token and return their normal response.

Do not claim live signup, email recovery, persistence, or cross-user isolation
has been verified until these checks are completed against the actual project.
The automated test suite uses generated local RSA keys and mocked Supabase
responses; it never contacts the real project.

## Release checklist

- Review the current Supabase Auth and acceptable-use terms before release.
- Confirm the site's production URL, redirect paths, SMTP sender, CAPTCHA setup,
  asymmetric signing key, and allowed API origins.
- Test signup, confirmation, resend cooldown, login, refresh after an expired
  API token, password recovery, logout, and the two-user RLS checks.
- Check the project's current free-plan quotas and pause behavior; do not rely
  on a free-tier limit as a security or backup control.
- Keep `frontend/.env.local`, `backend/.env`, SMTP values, user exports, and any
  service keys out of Git. Do not add a service-role key to the application.
