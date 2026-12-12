import { useEffect, useState } from "react";
import { isDatanexisApiError } from "../../api/errors";
import type { DataService } from "../../api/service";
import type { Timeframe, UserResponse } from "../../api/types";
import { StatePanel } from "../../components/StatePanel";

type AccountPanelProps = {
  service: DataService;
  mockEnabled: boolean;
  account: UserResponse | null;
  accountLoading: boolean;
  accountError: unknown;
  sessionNotice: string;
  onLoginSuccess: (user: UserResponse, message: string) => void;
  onSignOut: () => Promise<void>;
  onAccountDeleted: () => void;
  canvasThemeId: string;
  candlePresetId: string;
  defaultSymbol: string;
  defaultTimeframe: Timeframe;
  savedDrawingsCount: number;
  indicatorSaveStatus: string;
  onSavePreferences: () => Promise<void>;
  prefSaveStatus: string;
};

const USERNAME_RE = /^[A-Za-z0-9._-]{3,32}$/;

export function AccountPanel({
  service,
  mockEnabled,
  account,
  accountLoading,
  accountError,
  sessionNotice,
  onLoginSuccess,
  onSignOut,
  onAccountDeleted,
  canvasThemeId,
  candlePresetId,
  defaultSymbol,
  defaultTimeframe,
  savedDrawingsCount,
  indicatorSaveStatus,
  onSavePreferences,
  prefSaveStatus,
}: AccountPanelProps) {
  const [authTab, setAuthTab] = useState<"login" | "bootstrap">("login");
  const [bootstrapAvailable, setBootstrapAvailable] = useState(true);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [formMessage, setFormMessage] = useState("");

  // Admin create user
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminMessage, setAdminMessage] = useState("");
  const [adminError, setAdminError] = useState("");

  // Export & Delete account
  const [exportBusy, setExportBusy] = useState(false);
  const [exportMessage, setExportMessage] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    setFormError("");
    setFormMessage("");
    setAdminMessage("");
    setAdminError("");
    setExportMessage("");
    setDeleteError("");
    setDeletePassword("");
  }, [account?.username]);

  function validateCredentials(u: string, p: string): string | null {
    if (!USERNAME_RE.test(u)) {
      return "Username must be 3–32 characters using letters, numbers, '.', '_' or '-'.";
    }
    if (p.length < 12 || p.length > 128) {
      return "Password must be between 12 and 128 characters.";
    }
    return null;
  }

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");
    setFormMessage("");
    const err = validateCredentials(username.trim(), password);
    if (err) {
      setFormError(err);
      return;
    }

    setAuthBusy(true);
    try {
      await service.login({
        username: username.trim(),
        password,
      });
      const profile = await service.getMe();
      setPassword("");
      onLoginSuccess(
        profile,
        mockEnabled
          ? `Simulated mock sign-in as ${profile.username} (no server account verified).`
          : `Signed in as ${profile.username}.`,
      );
    } catch (error: unknown) {
      setPassword("");
      setFormError(
        isDatanexisApiError(error)
          ? error.detail
          : error instanceof Error
            ? error.message
            : "Sign-in failed.",
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleBootstrap(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");
    setFormMessage("");
    const err = validateCredentials(username.trim(), password);
    if (err) {
      setFormError(err);
      return;
    }
    if (bootstrapToken.trim().length < 32) {
      setFormError("Bootstrap token must be at least 32 characters.");
      return;
    }

    setAuthBusy(true);
    try {
      const created = await service.bootstrapAdmin({
        username: username.trim(),
        password,
        bootstrap_token: bootstrapToken.trim(),
      });
      setBootstrapToken("");
      setPassword("");
      setAuthTab("login");
      setBootstrapAvailable(false);
      setFormMessage(
        mockEnabled
          ? `Simulated mock admin "${created.username}" created locally (no server account created).`
          : `Initial administrator "${created.username}" created. Sign in below.`,
      );
    } catch (error: unknown) {
      setBootstrapToken("");
      if (isDatanexisApiError(error) && error.status === 409) {
        setBootstrapAvailable(false);
        setAuthTab("login");
      }
      setFormError(
        isDatanexisApiError(error)
          ? error.detail
          : error instanceof Error
            ? error.message
            : "Bootstrap failed.",
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleAdminCreateUser(event: React.FormEvent) {
    event.preventDefault();
    setAdminError("");
    setAdminMessage("");
    const err = validateCredentials(newUsername.trim(), newPassword);
    if (err) {
      setAdminError(err);
      return;
    }

    setAdminBusy(true);
    try {
      const created = await service.adminCreateUser({
        username: newUsername.trim(),
        password: newPassword,
      });
      setNewUsername("");
      setNewPassword("");
      setAdminMessage(
        mockEnabled
          ? `Simulated mock user "${created.username}" added locally.`
          : `Created user "${created.username}" (${created.role}).`,
      );
    } catch (error: unknown) {
      setNewPassword("");
      setAdminError(
        isDatanexisApiError(error)
          ? error.detail
          : error instanceof Error
            ? error.message
            : "Could not create user.",
      );
    } finally {
      setAdminBusy(false);
    }
  }

  async function handleExportAccount() {
    if (!account) return;
    setExportBusy(true);
    setExportMessage("");
    try {
      const payload = await service.exportAccount();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `datanexis-account-${account.username}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setExportMessage(`Exported owner-scoped data for ${account.username}.`);
    } catch (error: unknown) {
      setExportMessage(
        isDatanexisApiError(error)
          ? error.detail
          : error instanceof Error
            ? error.message
            : "Account export failed.",
      );
    } finally {
      setExportBusy(false);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    if (!deletePassword) {
      setDeleteError("Enter your current password to confirm account deletion.");
      return;
    }
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await service.deleteMe({ password: deletePassword });
      setDeletePassword("");
      onAccountDeleted();
    } catch (error: unknown) {
      setDeletePassword("");
      setDeleteError(
        isDatanexisApiError(error)
          ? error.detail
          : error instanceof Error
            ? error.message
            : "Account deletion failed.",
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="two-col-grid">
      <section className="panel" aria-label="Account and session">
        <div className="panel-header">
          <h2>Account &amp; Session</h2>
          <span className="panel-meta">
            {mockEnabled
              ? "Simulated mock auth (no real server account)"
              : "FastAPI local auth (Argon2id + rotating refresh)"}
          </span>
        </div>

        {accountLoading && (
          <StatePanel
            variant="loading"
            title="Verifying session"
            message="Checking bearer token and refreshing if needed..."
          />
        )}

        {!accountLoading && sessionNotice && (
          <div className="notice-banner" role="status">
            {sessionNotice}
          </div>
        )}

        {!accountLoading && accountError !== null && (
          <StatePanel
            variant="error"
            title="Authentication required"
            error={accountError}
          />
        )}

        {!accountLoading && account && (
          <div className="form-stack">
            <div className="metric-grid">
              <div className="metric-card">
                <span>Username</span>
                <strong>{account.username}</strong>
              </div>
              <div className="metric-card">
                <span>Role</span>
                <strong>{account.role}</strong>
              </div>
              <div className="metric-card">
                <span>Saved Drawings (active chart)</span>
                <strong>{savedDrawingsCount}</strong>
              </div>
            </div>

            <div className="added-item-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => void onSavePreferences()}
              >
                Save preferences ({canvasThemeId} · {candlePresetId})
              </button>
              <button
                type="button"
                onClick={() => void handleExportAccount()}
                disabled={exportBusy}
              >
                {exportBusy ? "Exporting..." : "Export account JSON"}
              </button>
              <button type="button" onClick={() => void onSignOut()}>
                Sign out
              </button>
            </div>

            {prefSaveStatus && <p className="panel-meta">{prefSaveStatus}</p>}
            {exportMessage && <p className="panel-meta">{exportMessage}</p>}

            <div className="account-settings-box">
              <h3>Profile Settings Summary</h3>
              <ul className="list-plain">
                <li>
                  <span>Canvas theme</span>
                  <strong>{canvasThemeId}</strong>
                </li>
                <li>
                  <span>Candle preset</span>
                  <strong>{candlePresetId}</strong>
                </li>
                <li>
                  <span>Current workspace pair</span>
                  <strong>
                    {defaultSymbol} · {defaultTimeframe}
                  </strong>
                </li>
                <li>
                  <span>Indicator sets persistence</span>
                  <span className="panel-meta">
                    {indicatorSaveStatus ||
                      "Owner-scoped JSON (/account/data/indicator_sets)"}
                  </span>
                </li>
              </ul>
            </div>
          </div>
        )}

        {!accountLoading && !account && (
          <div className="form-stack">
            <div className="category-pills" role="tablist" aria-label="Auth mode">
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "login"}
                className={
                  authTab === "login" ? "mini-btn active-pill" : "mini-btn"
                }
                onClick={() => {
                  setAuthTab("login");
                  setFormError("");
                }}
              >
                Sign in
              </button>
              {bootstrapAvailable && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "bootstrap"}
                  className={
                    authTab === "bootstrap"
                      ? "mini-btn active-pill"
                      : "mini-btn"
                  }
                  onClick={() => {
                    setAuthTab("bootstrap");
                    setFormError("");
                  }}
                >
                  First-admin bootstrap
                </button>
              )}
            </div>

            {authTab === "login" ? (
              <form
                className="form-stack"
                onSubmit={(event) => void handleLogin(event)}
              >
                <label>
                  Username
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    required
                  />
                </label>
                <label>
                  Password (12+ chars)
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </label>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={authBusy}
                >
                  {authBusy ? "Signing in..." : "Sign in"}
                </button>
              </form>
            ) : (
              <form
                className="form-stack"
                onSubmit={(event) => void handleBootstrap(event)}
              >
                <p className="panel-meta">
                  Available only before the first account is created. Public
                  self-registration is disabled.
                </p>
                <label>
                  Admin username
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    required
                  />
                </label>
                <label>
                  Admin password (12+ chars)
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <label>
                  Bootstrap token (32+ chars)
                  <input
                    type="password"
                    value={bootstrapToken}
                    onChange={(e) => setBootstrapToken(e.target.value)}
                    autoComplete="off"
                    required
                  />
                </label>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={authBusy}
                >
                  {authBusy ? "Bootstrapping..." : "Create first admin"}
                </button>
              </form>
            )}

            {formError && (
              <p className="param-error" role="alert">
                {formError}
              </p>
            )}
            {formMessage && <p className="panel-meta">{formMessage}</p>}
          </div>
        )}
      </section>

      <div className="sidebar-stack">
        {account?.role === "admin" && (
          <section className="panel" aria-label="Administrator user creation">
            <div className="panel-header">
              <h3>Admin: Create User</h3>
              <span className="panel-meta">POST /auth/admin/users</span>
            </div>
            <form
              className="form-stack"
              onSubmit={(event) => void handleAdminCreateUser(event)}
            >
              <label>
                New username
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  required
                />
              </label>
              <label>
                Initial password (12+ chars)
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </label>
              <button
                type="submit"
                className="primary-btn"
                disabled={adminBusy}
              >
                {adminBusy ? "Creating..." : "Create user"}
              </button>
              {adminError && (
                <p className="param-error" role="alert">
                  {adminError}
                </p>
              )}
              {adminMessage && <p className="panel-meta">{adminMessage}</p>}
            </form>
          </section>
        )}

        {account && (
          <section className="panel" aria-label="Delete account">
            <div className="panel-header">
              <h3>Delete Account</h3>
              <span className="panel-meta">DELETE /auth/me</span>
            </div>
            <form
              className="form-stack"
              onSubmit={(event) => void handleDeleteAccount(event)}
            >
              <p className="panel-meta">
                Permanently deletes your account, sessions, and saved data. The
                last active administrator cannot be deleted.
              </p>
              <label>
                Confirm current password
                <input
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  required
                />
              </label>
              <button type="submit" disabled={deleteBusy}>
                {deleteBusy ? "Deleting..." : "Delete my account"}
              </button>
              {deleteError && (
                <p className="param-error" role="alert">
                  {deleteError}
                </p>
              )}
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
