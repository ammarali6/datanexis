export function SupabaseAccountPanel({
  email,
  onSignOut,
  canvasThemeId,
  candlePresetId,
  onSavePreferences,
  prefSaveStatus,
}: {
  email: string;
  onSignOut: () => Promise<void>;
  canvasThemeId: string;
  candlePresetId: string;
  onSavePreferences: () => Promise<void>;
  prefSaveStatus: string;
}) {
  return (
    <div className="two-col-grid">
      <section className="panel" aria-labelledby="hosted-account-heading">
        <div className="panel-header">
          <h2 id="hosted-account-heading">Your account</h2>
          <span className="panel-meta">Supabase Auth</span>
        </div>
        <div className="form-stack">
          <div className="metric-grid">
            <div className="metric-card">
              <span>Email</span>
              <strong>{email}</strong>
            </div>
            <div className="metric-card">
              <span>Saved workspace data</span>
              <strong>Private to your account</strong>
            </div>
          </div>
          <p className="panel-meta">
            Your sign-in is managed by the hosted account provider. Preferences,
            drawings, indicator sets, layouts, watchlist and notes use your
            account's RLS-protected storage.
          </p>
          <div className="added-item-actions">
            <button type="button" className="primary-btn" onClick={() => void onSavePreferences()}>
              Save current preferences ({canvasThemeId} · {candlePresetId})
            </button>
            <button type="button" onClick={() => void onSignOut()}>
              Sign out
            </button>
          </div>
          {prefSaveStatus && <p role="status" className="panel-meta">{prefSaveStatus}</p>}
        </div>
      </section>
      <section className="panel" aria-labelledby="account-security-heading">
        <div className="panel-header">
          <h2 id="account-security-heading">Account security</h2>
        </div>
        <p className="panel-meta">
          Password confirmation, email verification and account recovery are
          handled by the hosted sign-in service. Do not share account
          credentials with DATANEXIS support.
        </p>
      </section>
    </div>
  );
}
