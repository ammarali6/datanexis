// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listeners: [] as Array<(event: string, session: unknown) => void>,
  getSession: vi.fn(),
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  resend: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
}));

const testSession = {
  access_token: "mock-supabase-access-token",
  refresh_token: "mock-supabase-refresh-token",
  user: { id: "00000000-0000-4000-8000-000000000001", email: "reader@example.test" },
};

vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        mocks.listeners.push(listener);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signUp: mocks.signUp,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      resend: mocks.resend,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      updateUser: mocks.updateUser,
    },
  },
}));

vi.mock("../mocks/config", () => ({ isMockModeEnabled: () => false }));

import { AuthProvider, useAuth } from "../auth/AuthProvider";
import { RequireAuth } from "../auth/RequireAuth";

function Wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

describe("Supabase AuthProvider and route guard", () => {
  beforeEach(() => {
    mocks.listeners = [];
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
    mocks.signInWithPassword.mockResolvedValue({ data: { session: testSession }, error: null });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.resend.mockResolvedValue({ error: null });
    mocks.resetPasswordForEmail.mockResolvedValue({ error: null });
    mocks.updateUser.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("uses Supabase email redirects, applies cooldown, and handles recovery events", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.signUp("reader@example.test", "long-test-password", "Reader");
    });

    expect(mocks.signUp).toHaveBeenCalledWith({
      email: "reader@example.test",
      password: "long-test-password",
      options: expect.objectContaining({
        emailRedirectTo: expect.stringContaining("/auth/callback"),
        data: { display_name: "Reader" },
      }),
    });
    expect(result.current.emailCooldownSeconds).toBe(60);

    await act(async () => {
      mocks.listeners[0]?.("PASSWORD_RECOVERY", testSession);
    });
    expect(result.current.passwordRecovery).toBe(true);
    await act(async () => {
      await result.current.updatePassword("new-long-password");
    });
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: "new-long-password" });
    expect(result.current.passwordRecovery).toBe(false);
  });

  it("blocks signed-out users and shows protected content after a Supabase session", async () => {
    render(
      <AuthProvider>
        <RequireAuth>
          <p>Protected dashboard</p>
        </RequireAuth>
      </AuthProvider>,
    );

    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeTruthy();
    expect(screen.queryByText("Protected dashboard")).toBeNull();

    await act(async () => {
      mocks.listeners[0]?.("SIGNED_IN", testSession);
    });
    await waitFor(() => expect(screen.getByText("Protected dashboard")).toBeTruthy());
  });
});
