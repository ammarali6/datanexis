import { describe, expect, it } from "vitest";
import type { AccountDataItem } from "../api/types";
import {
  BIAS_CHECK_NOTE_PREFIX,
  buildBiasCheckHistoryRecord,
  createBiasCheckNoteItemId,
  isBiasCheckHistoryRecord,
  parseBiasCheckHistoryItems,
} from "../features/bias/biasCheckHistory";
import { biasCheckHistorySynthetic } from "../mocks/fixtures/research";
import { MockDataService } from "../mocks/mockClient";

describe("Bias Check owner-scoped notes history", () => {
  it("generates backend-compatible item IDs and immutable versioned snapshots", () => {
    const itemId = createBiasCheckNoteItemId();
    expect(itemId.startsWith(BIAS_CHECK_NOTE_PREFIX)).toBe(true);
    expect(itemId).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(itemId.length).toBeLessThanOrEqual(128);

    const original = biasCheckHistorySynthetic.data.response;
    const record = buildBiasCheckHistoryRecord(
      original,
      "2025-06-30T20:00:00Z",
    );
    expect(isBiasCheckHistoryRecord(record)).toBe(true);
    expect(record.schema_version).toBe(1);
    expect(record.kind).toBe("bias_check");
    expect(record.saved_at).toBe("2025-06-30T20:00:00Z");
    expect(record.response.as_of).toBe(original.as_of);
    expect(record.response.dataset_version).toBe(original.dataset_version);
    expect(record.response).not.toBe(original);
    expect(record.response.comparison).not.toBe(original.comparison);
  });

  it("ignores unrelated notes, counts malformed bias-check records, and sorts newest first", () => {
    const older = buildBiasCheckHistoryRecord(
      biasCheckHistorySynthetic.data.response,
      "2025-06-29T10:00:00Z",
    );
    const newer = buildBiasCheckHistoryRecord(
      {
        ...biasCheckHistorySynthetic.data.response,
        symbol: "ETH/USDT",
        direction: "short",
        as_of: "2025-06-30T12:00:00Z",
      },
      "2025-06-30T15:00:00Z",
    );

    const items: AccountDataItem[] = [
      { item_id: "general-note-1", data: { title: "Unrelated note", text: "hi" } },
      { item_id: "bias-check:older", data: older },
      {
        item_id: "bias-check:broken",
        data: { schema_version: 1, kind: "bias_check", saved_at: "2025-06-30T00:00:00Z", response: null },
      },
      { item_id: "bias-check:newer", data: newer },
    ];

    const parsed = parseBiasCheckHistoryItems(items);
    expect(parsed.skippedMalformedCount).toBe(1);
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0]?.item_id).toBe("bias-check:newer");
    expect(parsed.entries[0]?.record.response.symbol).toBe("ETH/USDT");
    expect(parsed.entries[1]?.item_id).toBe("bias-check:older");
    expect(parsed.entries[1]?.record.response.as_of).toBe(
      biasCheckHistorySynthetic.data.response.as_of,
    );
  });

  it("isolates saved Bias Check notes per user and rejects unsigned access", async () => {
    const service = new MockDataService("no-account");
    await expect(service.listAccountData("notes")).rejects.toThrow(/Not signed in/);

    service.setScenario("authenticated-user");
    const itemId = "bias-check:user-only-1";
    const record = buildBiasCheckHistoryRecord(
      biasCheckHistorySynthetic.data.response,
      "2025-06-30T18:00:00Z",
    );
    await service.saveAccountData("notes", itemId, record);

    const userNotes = await service.listAccountData("notes");
    expect(parseBiasCheckHistoryItems(userNotes.items).entries).toHaveLength(1);

    // Switching to another signed-in account must never expose the first user's notes
    service.setScenario("admin");
    const adminNotes = await service.listAccountData("notes");
    expect(parseBiasCheckHistoryItems(adminNotes.items).entries).toHaveLength(0);

    // Original user can still list and delete their own snapshot
    service.setScenario("authenticated-user");
    await service.deleteAccountData("notes", itemId);
    const afterDelete = await service.listAccountData("notes");
    expect(parseBiasCheckHistoryItems(afterDelete.items).entries).toHaveLength(0);
  });
});
