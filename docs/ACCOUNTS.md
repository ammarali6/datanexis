# Local accounts and saved data

The account service is intended for local development and a controlled project demo. It does not provide production hosting controls, email recovery, or multi-factor authentication. Do not expose the API to an untrusted network.

## Initial setup

1. Copy `.env.example` to `.env`.
2. Set `DATANEXIS_ADMIN_BOOTSTRAP_TOKEN` in `.env` to a private, randomly generated value with at least 32 characters. Keep `.env` private; it is ignored by Git.
3. Apply the database migration from the repository root:

   ```powershell
   .\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
   ```

The default SQLite database is `data/datanexis.sqlite3`. Set `DATANEXIS_DATABASE_URL` to a SQLAlchemy URL in `.env` to use a different local database.

Call `POST /auth/bootstrap` once with `username`, `password`, and the bootstrap token to create the first administrator. Bootstrap is disabled if the token is not configured and returns an error after the first account exists. Administrators create user accounts with `POST /auth/admin/users`; public self-registration is intentionally disabled.

## Authentication

- `POST /auth/login` accepts a username and password and returns an access token and refresh token.
- Send the access token as `Authorization: Bearer <access-token>`.
- Access tokens expire after 15 minutes. `POST /auth/refresh` accepts the refresh token and rotates both tokens; the old pair is invalidated.
- `POST /auth/logout` revokes the current token session.
- `GET /auth/me` returns the authenticated account's public profile.
- `DELETE /auth/me` requires the current password and deletes that account's sessions and saved data. The last active administrator cannot be deleted.
- Five failed logins for the same username and client address within 15 minutes are rate-limited. Attempts are stored as a hash of the username/address pair, not the raw address.

Passwords are hashed with Argon2id. Access and refresh tokens are random, and only SHA-256 token digests are stored in SQLite. Responses and logs do not include password hashes or stored token digests.

## Saved account data

All account data endpoints require a bearer access token and scope reads, writes, exports and deletes to the authenticated user:

- `GET /account/data/{category}` lists that user's items.
- `PUT /account/data/{category}/{item_id}` creates or replaces one item.
- `DELETE /account/data/{category}/{item_id}` removes one of that user's items.
- Categories: `preferences`, `drawings`, `layouts`, `watchlists`, `notes`, `reading_history`, `indicator_sets`.
- `GET /account/export` returns the current user's preferences and saved items as JSON.

An item payload is a JSON object and is limited to 256 KiB. Preference data uses the single item id `default`. `indicator_sets` uses generic JSON persistence; validation against a server indicator registry remains pending that registry's implementation.

## Backup and restore

Stop the API before making a file-level SQLite backup. From the repository root, copy `data/datanexis.sqlite3` to a private backup location. To restore, stop the API, replace the local database with the backup, then restart the API. Never upload the database to GitHub: it contains account records and user data. The authenticated JSON export is an additional per-account export, not a substitute for backing up the SQLite database.
