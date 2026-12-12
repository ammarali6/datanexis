import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  from: vi.fn(),
  query: {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../lib/supabase", () => ({
  getSupabaseClient: () => ({
    auth: { getSession: mocks.getSession },
    from: mocks.from,
  }),
}));

import {
  deleteSupabaseUserData,
  listSupabaseUserData,
  saveSupabaseUserData,
} from "../lib/supabaseUserData";

describe("Supabase per-user storage adapter", () => {
  afterEach(() => vi.clearAllMocks());

  it("reads only the active user's rows and maps stored preferences", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-a" } } },
      error: null,
    });
    mocks.query.select.mockReturnValue(mocks.query);
    mocks.query.eq.mockReturnValue(mocks.query);
    mocks.query.order.mockResolvedValue({
      data: [{ theme: { canvasTheme: "paper", candlePreset: "monochrome" }, default_symbol: "ETH/USDT", default_timeframe: "4h" }],
      error: null,
    });
    mocks.from.mockReturnValue(mocks.query);

    const result = await listSupabaseUserData("preferences");
    expect(mocks.from).toHaveBeenCalledWith("user_preferences");
    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(result.items[0]).toEqual({
      item_id: "default",
      data: {
        canvasTheme: "paper",
        candlePreset: "monochrome",
        defaultSymbol: "ETH/USDT",
        defaultTimeframe: "4h",
      },
    });
  });

  it("upserts notes with the authenticated owner for Postgres RLS validation", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-a" } } },
      error: null,
    });
    mocks.query.upsert.mockResolvedValue({ error: null });
    mocks.from.mockReturnValue(mocks.query);

    await saveSupabaseUserData("notes", "bias-check:test", {
      schema_version: 1,
      kind: "bias_check",
      saved_at: "2026-12-12T00:00:00Z",
      response: {
        symbol: "BTC/USDT",
        source_timeframe: "1h",
        comparison: {},
      },
    });

    expect(mocks.from).toHaveBeenCalledWith("notes");
    expect(mocks.query.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-a",
        item_id: "bias-check:test",
        symbol: "BTC/USDT",
        timeframe: "1h",
        data: expect.objectContaining({ kind: "bias_check" }),
      }),
      { onConflict: "user_id,item_id" },
    );
  });

  it("allows general notes without forcing market metadata", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-a" } } },
      error: null,
    });
    mocks.query.upsert.mockResolvedValue({ error: null });
    mocks.from.mockReturnValue(mocks.query);

    await saveSupabaseUserData("notes", "research-note", { text: "Read later" });

    expect(mocks.query.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-a",
        item_id: "research-note",
        symbol: null,
        timeframe: null,
        text: "Read later",
      }),
      { onConflict: "user_id,item_id" },
    );
  });

  it("deletes with both the active user and the selected item ID", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "user-a" } } },
      error: null,
    });
    mocks.query.delete.mockReturnValue(mocks.query);
    mocks.query.eq.mockReturnValue(mocks.query);
    mocks.query.eq.mockReturnValueOnce(mocks.query).mockResolvedValueOnce({ error: null });
    mocks.from.mockReturnValue(mocks.query);

    await deleteSupabaseUserData("drawings", "BTCUSDT-1h");
    expect(mocks.query.eq).toHaveBeenNthCalledWith(1, "user_id", "user-a");
    expect(mocks.query.eq).toHaveBeenNthCalledWith(2, "item_id", "BTCUSDT-1h");
  });
});
