import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveApiClient } from "../api/client";
import type { AuthTokens } from "../api/types";

describe("LiveApiClient auth refresh and error handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries once after single-flight token refresh on 401", async () => {
    const initial: AuthTokens = {
      access_token: "expired-access",
      refresh_token: "valid-refresh-token-12345678901234567890",
      token_type: "bearer",
      expires_in: 900,
    };
    const rotated: AuthTokens = {
      access_token: "fresh-access",
      refresh_token: "fresh-refresh-token-12345678901234567890",
      token_type: "bearer",
      expires_in: 900,
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      // First /auth/me -> 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Token expired" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      )
      // /auth/refresh -> 200 rotated
      .mockResolvedValueOnce(
        new Response(JSON.stringify(rotated), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      // Retry /auth/me -> 200
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: 1, username: "alice", role: "user" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    let latestTokens: AuthTokens | null = initial;
    const client = new LiveApiClient(initial, (t) => {
      latestTokens = t;
    });

    const user = await client.getMe();
    expect(user.username).toBe("alice");
    expect(latestTokens?.access_token).toBe("fresh-access");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("clears tokens when refresh fails instead of falling back to mocks", async () => {
    const initial: AuthTokens = {
      access_token: "expired-access",
      refresh_token: "revoked-refresh-token-12345678901234567890",
      token_type: "bearer",
      expires_in: 900,
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Token expired" }), {
          status: 401,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Refresh token revoked" }), {
          status: 401,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    let latestTokens: AuthTokens | null = initial;
    const client = new LiveApiClient(initial, (t) => {
      latestTokens = t;
    });

    await expect(client.getMe()).rejects.toThrow("Refresh token revoked");
    expect(latestTokens).toBeNull();
  });
});
