import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";

import { isSupabaseConfigured, supabase } from "../lib/supabase";

const EMAIL_COOLDOWN_SECONDS = 60;

export type SignUpResult = { confirmationRequired: boolean };

type AuthContextValue = {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  passwordRecovery: boolean;
  emailCooldownSeconds: number;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    captchaToken?: string,
  ) => Promise<SignUpResult>;
  signIn: (
    email: string,
    password: string,
    captchaToken?: string,
  ) => Promise<void>;
  signOut: () => Promise<void>;
  resendConfirmation: (email: string, captchaToken?: string) => Promise<void>;
  requestPasswordReset: (email: string, captchaToken?: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyAuthError(message: string): Error {
  const normalized = message.toLowerCase();
  if (normalized.includes("invalid login credentials")) {
    return new Error("Email or password is incorrect.");
  }
  if (normalized.includes("email not confirmed")) {
    return new Error("Please confirm your email before signing in.");
  }
  if (normalized.includes("rate limit") || normalized.includes("too many")) {
    return new Error("Too many email requests. Wait a minute and try again.");
  }
  if (normalized.includes("captcha")) {
    return new Error("CAPTCHA verification failed. Please try again.");
  }
  if (normalized.includes("password")) {
    return new Error("Password does not meet the account requirements.");
  }
  if (normalized.includes("fetch") || normalized.includes("network")) {
    return new Error("Could not reach the sign-in service. Check your connection.");
  }
  return new Error("The account request could not be completed. Please try again.");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [emailCooldownSeconds, setEmailCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        setSession(error ? null : data.session);
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setSession(null);
          setLoading(false);
        }
      });

    const { data } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, nextSession) => {
        setSession(nextSession);
        if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
        if (event === "SIGNED_OUT") setPasswordRecovery(false);
        setLoading(false);
      },
    );

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (emailCooldownSeconds <= 0) return;
    const timer = window.setTimeout(
      () => setEmailCooldownSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [emailCooldownSeconds]);

  const ensureEmailCooldown = useCallback(() => {
    if (emailCooldownSeconds > 0) {
      throw new Error(`Please wait ${emailCooldownSeconds} seconds before requesting another email.`);
    }
    return () => setEmailCooldownSeconds(EMAIL_COOLDOWN_SECONDS);
  }, [emailCooldownSeconds]);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      captchaToken?: string,
    ): Promise<SignUpResult> => {
      const startCooldown = ensureEmailCooldown();
      if (!supabase) throw new Error("Supabase sign-up is not configured yet.");
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: { display_name: displayName.trim().slice(0, 80) },
          ...(captchaToken ? { captchaToken } : {}),
        },
      });
      if (error) {
        if (error.message.toLowerCase().includes("rate limit")) startCooldown();
        throw friendlyAuthError(error.message);
      }
      startCooldown();
      return { confirmationRequired: data.session === null };
    },
    [ensureEmailCooldown],
  );

  const signIn = useCallback(
    async (email: string, password: string, captchaToken?: string) => {
      if (!supabase) throw new Error("Supabase sign-in is not configured yet.");
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
        options: captchaToken ? { captchaToken } : undefined,
      });
      if (error) throw friendlyAuthError(error.message);
    },
    [],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw friendlyAuthError(error.message);
  }, []);

  const resendConfirmation = useCallback(
    async (email: string, captchaToken?: string) => {
      const startCooldown = ensureEmailCooldown();
      if (!supabase) throw new Error("Supabase sign-up is not configured yet.");
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          ...(captchaToken ? { captchaToken } : {}),
        },
      });
      if (error) {
        if (error.message.toLowerCase().includes("rate limit")) startCooldown();
        throw friendlyAuthError(error.message);
      }
      startCooldown();
    },
    [ensureEmailCooldown],
  );

  const requestPasswordReset = useCallback(
    async (email: string, captchaToken?: string) => {
      const startCooldown = ensureEmailCooldown();
      if (!supabase) throw new Error("Supabase password recovery is not configured yet.");
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
        ...(captchaToken ? { captchaToken } : {}),
      });
      if (error) {
        if (error.message.toLowerCase().includes("rate limit")) startCooldown();
        throw friendlyAuthError(error.message);
      }
      startCooldown();
    },
    [ensureEmailCooldown],
  );

  const updatePassword = useCallback(async (password: string) => {
    if (!supabase) throw new Error("Supabase password recovery is not configured yet.");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw friendlyAuthError(error.message);
    setPasswordRecovery(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      loading,
      session,
      user: session?.user ?? null,
      passwordRecovery,
      emailCooldownSeconds,
      signUp,
      signIn,
      signOut,
      resendConfirmation,
      requestPasswordReset,
      updatePassword,
    }),
    [
      emailCooldownSeconds,
      loading,
      passwordRecovery,
      requestPasswordReset,
      resendConfirmation,
      session,
      signIn,
      signOut,
      signUp,
      updatePassword,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
