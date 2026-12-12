import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveApiClient } from "../api/client";

describe("LiveApiClient Supabase bearer handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("retries a protected request once after Supabase refresh", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Token expired" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ symbol: "BTC/USDT", metrics: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const tokenProvider = vi
      .fn<(forceRefresh?: boolean) => Promise<string | null>>()
      .mockResolvedValueOnce("expired-access")
      .mockResolvedValueOnce("fresh-access");
    const client = new LiveApiClient(tokenProvider);

    await client.getModelValidation({ symbol: "BTC/USDT" });

    expect(tokenProvider.mock.calls[0]).toEqual([]);
    expect(tokenProvider).toHaveBeenNthCalledWith(2, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Authorization"))
      .toBe("Bearer expired-access");
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("Authorization"))
      .toBe("Bearer fresh-access");
  });

  it("does not fall back to fixtures when refresh fails", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Token expired" }), { status: 401 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const tokenProvider = vi
      .fn<(forceRefresh?: boolean) => Promise<string | null>>()
      .mockResolvedValueOnce("expired-access")
      .mockResolvedValueOnce(null);
    const client = new LiveApiClient(tokenProvider);

    await expect(client.getModelValidation({ symbol: "BTC/USDT" }))
      .rejects.toThrow("Token expired");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends a Supabase bearer token to explanation endpoints", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ sections: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new LiveApiClient(async () => "supabase-access");

    await client.getExplain({
      symbol: "BTC/USDT",
      timeframe: "1h",
      include_context: false,
    });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Authorization"))
      .toBe("Bearer supabase-access");
  });
});
