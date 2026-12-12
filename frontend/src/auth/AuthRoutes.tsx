import { useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";

import { useAuth } from "./AuthProvider";
import { useCaptchaToken } from "./useCaptchaToken";

type AuthPage = "login" | "register" | "forgot" | "reset" | "callback";

function pageFromPath(path: string): AuthPage {
  if (path === "/register") return "register";
  if (path === "/forgot-password") return "forgot";
  if (path === "/reset-password") return "reset";
  if (path === "/auth/callback") return "callback";
  return "login";
}

function goTo(path: string) {
  window.location.assign(path);
}

function AuthFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <p className="auth-eyebrow">DATANEXIS · RESEARCH DASHBOARD</p>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
        <p className="auth-disclaimer">
          Educational historical research only. Not financial advice.
        </p>
      </section>
    </main>
  );
}

function CaptchaBox({
  token,
  error,
  containerRef,
}: {
  token?: string;
  error: string;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  if (!import.meta.env.VITE_CAPTCHA_SITE_KEY) return null;
  return (
    <div className="auth-captcha" aria-label="CAPTCHA verification">
      <div ref={containerRef} />
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!error && !token && <p className="auth-hint">Complete the CAPTCHA to continue.</p>}
    </div>
  );
}

function LoginPage() {
  const auth = useAuth();
  const captchaRef = useRef<HTMLDivElement>(null);
  const captcha = useCaptchaToken(captchaRef);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await auth.signIn(email, password, captcha.token);
      goTo("/dashboard");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-in failed.");
      captcha.resetCaptcha();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Welcome back" description="Sign in to continue to your saved research workspace.">
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <CaptchaBox token={captcha.token} error={captcha.error} containerRef={captchaRef} />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-primary" type="submit" disabled={busy || (captcha.enabled && !captcha.token)}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <nav className="auth-links" aria-label="Account links">
        <a href="/forgot-password">Forgot password?</a>
        <span>New to DATANEXIS? <a href="/register">Create an account</a></span>
      </nav>
    </AuthFrame>
  );
}

function RegisterPage() {
  const auth = useAuth();
  const captchaRef = useRef<HTMLDivElement>(null);
  const captcha = useCaptchaToken(captchaRef);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmationEmail, setConfirmationEmail] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const result = await auth.signUp(email, password, displayName, captcha.token);
      if (result.confirmationRequired) {
        setConfirmationEmail(email.trim());
        setMessage(`Check ${email.trim()} for a confirmation link. You can sign in after confirming your email.`);
      } else {
        goTo("/dashboard");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-up failed.");
      captcha.resetCaptcha();
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await auth.resendConfirmation(email, captcha.token);
      setMessage("A new confirmation link was requested. Check your inbox.");
      captcha.resetCaptcha();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not resend confirmation.");
      captcha.resetCaptcha();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Create your account" description="Save your research workspace and revisit your own notes on another session.">
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <label>Name (optional)<input autoComplete="name" maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} /><span className="auth-hint">Use at least 12 characters.</span></label>
        <CaptchaBox token={captcha.token} error={captcha.error} containerRef={captchaRef} />
        {error && <p className="auth-error" role="alert">{error}</p>}
        {message && <p className="auth-success" role="status">{message}</p>}
        <button className="auth-primary" type="submit" disabled={busy || (captcha.enabled && !captcha.token)}>{busy ? "Creating account…" : "Create account"}</button>
      </form>
      {confirmationEmail && (
        <button className="auth-secondary" type="button" disabled={busy || auth.emailCooldownSeconds > 0 || (captcha.enabled && !captcha.token)} onClick={() => void resend()}>
          {auth.emailCooldownSeconds > 0 ? `Resend available in ${auth.emailCooldownSeconds}s` : "Resend confirmation email"}
        </button>
      )}
      <p className="auth-links">Already registered? <a href="/login">Sign in</a></p>
    </AuthFrame>
  );
}

function ForgotPasswordPage() {
  const auth = useAuth();
  const captchaRef = useRef<HTMLDivElement>(null);
  const captcha = useCaptchaToken(captchaRef);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await auth.requestPasswordReset(email, captcha.token);
      setMessage("If an account matches that address, a password recovery link will arrive by email.");
      captcha.resetCaptcha();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not request a reset link.");
      captcha.resetCaptcha();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Reset your password" description="We’ll email a secure link if an account exists for that address.">
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <CaptchaBox token={captcha.token} error={captcha.error} containerRef={captchaRef} />
        {error && <p className="auth-error" role="alert">{error}</p>}
        {message && <p className="auth-success" role="status">{message}</p>}
        <button className="auth-primary" type="submit" disabled={busy || auth.emailCooldownSeconds > 0 || (captcha.enabled && !captcha.token)}>
          {busy ? "Sending…" : auth.emailCooldownSeconds > 0 ? `Try again in ${auth.emailCooldownSeconds}s` : "Send reset link"}
        </button>
      </form>
      <p className="auth-links"><a href="/login">Back to sign in</a></p>
    </AuthFrame>
  );
}

function ResetPasswordPage() {
  const auth = useAuth();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await auth.updatePassword(password);
      setMessage("Password updated. You can continue to your dashboard.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Password update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Choose a new password" description="Use the recovery link from your email to set a new password.">
      {!auth.passwordRecovery ? (
        <p className="auth-hint" role="status">Open the latest password recovery email link first, or request a new one.</p>
      ) : (
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label>New password<input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          {message && <p className="auth-success" role="status">{message}</p>}
          <button className="auth-primary" type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
        </form>
      )}
      <p className="auth-links"><a href="/login">Back to sign in</a></p>
    </AuthFrame>
  );
}

function AuthCallbackPage() {
  const auth = useAuth();
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const hasError = hash.has("error") || hash.has("error_code");
  return (
    <AuthFrame title={hasError ? "This link could not be verified" : "Email confirmation"} description={hasError ? "Request a fresh email link and try again." : "Supabase is completing your sign-in link."}>
      {auth.loading ? <p role="status">Checking confirmation…</p> : auth.session ? <p className="auth-success" role="status">Your email is confirmed. <a href="/dashboard">Continue to DATANEXIS</a></p> : <p className="auth-hint">If confirmation is complete, <a href="/login">sign in</a>. Otherwise <a href="/register">request another confirmation email</a>.</p>}
    </AuthFrame>
  );
}

export function AuthRoutes() {
  const auth = useAuth();
  if (!auth.configured) {
    return (
      <AuthFrame title="Sign-in setup needed" description="The hosted account service is not configured in this local checkout.">
        <div className="auth-config-notice" role="status">
          <p>Add the Supabase project URL and publishable key to <code>frontend/.env.local</code>, then restart Vite.</p>
          <p>The API also needs <code>SUPABASE_URL</code> in <code>backend/.env</code> before Explain and Model Lab requests can authenticate.</p>
        </div>
      </AuthFrame>
    );
  }

  if (auth.passwordRecovery || pageFromPath(window.location.pathname) === "reset") {
    return <ResetPasswordPage />;
  }
  switch (pageFromPath(window.location.pathname)) {
    case "register": return <RegisterPage />;
    case "forgot": return <ForgotPasswordPage />;
    case "callback": return <AuthCallbackPage />;
    default: return <LoginPage />;
  }
}
