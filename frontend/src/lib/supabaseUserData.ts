import type {
  AccountDataCategory,
  AccountDataItem,
  AccountDataList,
} from "../api/types";
import { getSupabaseClient } from "./supabase";

type JsonObject = Record<string, unknown>;
type StorageTable =
  | "user_preferences"
  | "drawings"
  | "indicator_sets"
  | "layouts"
  | "watchlist"
  | "notes";

const USER_DATA_LIMIT_BYTES = 256 * 1024;
const ITEM_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failIfSupabaseError(error: { message: string } | null): void {
  if (error) {
    throw new Error("Could not access your saved account data. Check your connection and try again.");
  }
}

async function currentUserId(): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error || !data.session?.user.id) {
    throw new Error("Sign in to access saved account data.");
  }
  return data.session.user.id;
}

function tableFor(category: AccountDataCategory): StorageTable {
  switch (category) {
    case "preferences": return "user_preferences";
    case "drawings": return "drawings";
    case "indicator_sets": return "indicator_sets";
    case "layouts": return "layouts";
    case "watchlists": return "watchlist";
    case "notes": return "notes";
    default:
      throw new Error(`Supabase storage does not support the ${category} category yet.`);
  }
}

function itemFromRow<T>(category: AccountDataCategory, row: JsonObject): AccountDataItem<T> {
  if (category === "preferences") {
    const theme = isObject(row.theme) ? row.theme : {};
    return {
      item_id: "default",
      data: {
        canvasTheme: theme.canvasTheme,
        candlePreset: theme.candlePreset,
        defaultSymbol: row.default_symbol,
        defaultTimeframe: row.default_timeframe,
      } as T,
    };
  }
  return {
    item_id: typeof row.item_id === "string" ? row.item_id : "",
    data: (isObject(row.data) ? row.data : {}) as T,
  };
}

function marketFor(itemId: string, data: JsonObject): {
  symbol: string;
  timeframe: string;
} {
  const response = isObject(data.response) ? data.response : {};
  const symbolCandidate = data.symbol ?? response.symbol;
  const timeframeCandidate = data.timeframe ?? response.source_timeframe ?? response.timeframe;
  if (
    (symbolCandidate === "BTC/USDT" || symbolCandidate === "ETH/USDT") &&
    ["5m", "15m", "1h", "4h", "1d"].includes(String(timeframeCandidate))
  ) {
    return { symbol: symbolCandidate, timeframe: String(timeframeCandidate) };
  }
  const match = /^(BTCUSDT|ETHUSDT)-?(5m|15m|1h|4h|1d)$/.exec(itemId);
  if (!match) {
    throw new Error("Saved chart data needs a valid symbol and timeframe.");
  }
  return {
    symbol: match[1] === "BTCUSDT" ? "BTC/USDT" : "ETH/USDT",
    timeframe: match[2],
  };
}

function optionalNoteMarket(itemId: string, data: JsonObject): {
  symbol: string | null;
  timeframe: string | null;
} {
  const response = isObject(data.response) ? data.response : {};
  const hasMarketContext =
    data.symbol !== undefined ||
    data.timeframe !== undefined ||
    response.symbol !== undefined ||
    response.source_timeframe !== undefined ||
    response.timeframe !== undefined ||
    /^(BTCUSDT|ETHUSDT)-?(5m|15m|1h|4h|1d)$/.test(itemId);
  return hasMarketContext
    ? marketFor(itemId, data)
    : { symbol: null, timeframe: null };
}

function toDatabaseRow(
  category: AccountDataCategory,
  itemId: string,
  data: JsonObject,
  userId: string,
): JsonObject {
  if (!ITEM_ID_RE.test(itemId)) throw new Error("Saved item ID is invalid.");
  if (new TextEncoder().encode(JSON.stringify(data)).byteLength > USER_DATA_LIMIT_BYTES) {
    throw new Error("Saved data exceeds the 256 KiB limit.");
  }

  const base: JsonObject = { user_id: userId, item_id: itemId, data };
  switch (category) {
    case "preferences":
      if (itemId !== "default") throw new Error("Preferences use the default item ID.");
      return {
        user_id: userId,
        theme: {
          canvasTheme: data.canvasTheme,
          candlePreset: data.candlePreset,
        },
        default_symbol: data.defaultSymbol ?? "BTC/USDT",
        default_timeframe: data.defaultTimeframe ?? "1h",
      };
    case "drawings":
    case "indicator_sets":
      return { ...base, ...marketFor(itemId, data) };
    case "layouts":
      return {
        ...base,
        name: typeof data.name === "string" ? data.name.slice(0, 100) : itemId,
        is_default: itemId === "default",
      };
    case "watchlists": {
      const symbol = data.symbol ?? itemId;
      if (symbol !== "BTC/USDT" && symbol !== "ETH/USDT") {
        throw new Error("Watchlist entries must use a supported market symbol.");
      }
      return { ...base, symbol };
    }
    case "notes": {
      const market = optionalNoteMarket(itemId, data);
      const savedAt = typeof data.saved_at === "string" ? data.saved_at : new Date().toISOString();
      return {
        ...base,
        ...market,
        ts: savedAt,
        text: typeof data.text === "string" ? data.text.slice(0, 12000) : "",
      };
    }
    default:
      throw new Error(`Supabase storage does not support the ${category} category yet.`);
  }
}

export async function listSupabaseUserData<T = JsonObject>(
  category: AccountDataCategory,
): Promise<AccountDataList<T>> {
  const client = getSupabaseClient();
  const userId = await currentUserId();
  const table = tableFor(category);
  const columns = category === "preferences" ? "theme,default_symbol,default_timeframe" : "item_id,data,updated_at";
  const { data, error } = await client
    .from(table)
    .select(columns)
    .eq("user_id", userId)
    .order(category === "notes" ? "ts" : "updated_at", { ascending: false });
  failIfSupabaseError(error);
  const rows = (data ?? []) as unknown as JsonObject[];
  return { category, items: rows.map((row) => itemFromRow<T>(category, row)) };
}

export async function saveSupabaseUserData<T = JsonObject>(
  category: AccountDataCategory,
  itemId: string,
  value: T,
): Promise<AccountDataItem<T>> {
  const client = getSupabaseClient();
  const userId = await currentUserId();
  const data = isObject(value) ? value : null;
  if (!data) throw new Error("Saved data must be a JSON object.");
  const table = tableFor(category);
  const row = toDatabaseRow(category, itemId, data, userId);
  const conflict = category === "preferences"
    ? "user_id"
    : category === "indicator_sets"
      ? "user_id,symbol,timeframe"
      : category === "watchlists"
        ? "user_id,symbol"
        : "user_id,item_id";
  const { error } = await client.from(table).upsert(row, { onConflict: conflict });
  failIfSupabaseError(error);
  return { item_id: itemId, data: value };
}

export async function deleteSupabaseUserData(
  category: AccountDataCategory,
  itemId: string,
): Promise<void> {
  if (!ITEM_ID_RE.test(itemId)) throw new Error("Saved item ID is invalid.");
  const client = getSupabaseClient();
  const userId = await currentUserId();
  const table = tableFor(category);
  if (category === "preferences") {
    const { error } = await client.from(table).delete().eq("user_id", userId);
    failIfSupabaseError(error);
    return;
  }
  const { error } = await client
    .from(table)
    .delete()
    .eq("user_id", userId)
    .eq("item_id", itemId);
  failIfSupabaseError(error);
}
