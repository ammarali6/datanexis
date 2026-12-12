import type { AccountDataCategory, AccountDataItem, UserResponse } from "../../api/types";

export const MOCK_USERS: Record<string, UserResponse> = {
  user: { id: 101, username: "demo_researcher", role: "user" },
  admin: { id: 1, username: "demo_admin", role: "admin" },
};

export function createEmptyAccountStore(): Record<
  AccountDataCategory,
  AccountDataItem[]
> {
  return {
    preferences: [
      {
        item_id: "default",
        data: { canvasTheme: "midnight", candlePreset: "classic" },
      },
    ],
    drawings: [],
    layouts: [],
    watchlists: [],
    notes: [],
    reading_history: [],
    indicator_sets: [],
  };
}
