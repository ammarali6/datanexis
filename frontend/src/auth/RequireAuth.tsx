import type { ReactNode } from "react";

import { isMockModeEnabled } from "../mocks/config";
import { useAuth } from "./AuthProvider";
import { AuthRoutes } from "./AuthRoutes";

export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (isMockModeEnabled()) return children;
  if (auth.loading) {
    return (
      <main className="auth-shell" aria-live="polite">
        <section className="auth-card">
          <p className="auth-eyebrow">DATANEXIS</p>
          <h1>Checking your session</h1>
          <p>Please wait while your account is verified.</p>
        </section>
      </main>
    );
  }
  if (!auth.configured || !auth.session) return <AuthRoutes />;
  return children;
}
