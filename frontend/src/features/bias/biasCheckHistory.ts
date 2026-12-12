import type {
  AccountDataItem,
  BiasCheckComparison,
  BiasCheckHistoryRecord,
  BiasCheckResponse,
  BootstrapInterval,
  RateStatistic,
} from "../../api/types";

export const BIAS_CHECK_NOTE_PREFIX = "bias-check:";
export const BIAS_CHECK_HISTORY_SCHEMA_VERSION = 1;

const VALID_BIAS_CHECK_STATUSES = new Set<BiasCheckResponse["status"]>([
  "target_hit",
  "invalidation_hit",
  "ambiguous_same_bar",
  "unresolved",
  "in_progress",
  "data_gap",
  "insufficient_history",
]);

export type SavedBiasCheckEntry = {
  item_id: string;
  record: BiasCheckHistoryRecord;
};

export type ParsedBiasCheckHistory = {
  entries: SavedBiasCheckEntry[];
  skippedMalformedCount: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isValidRateStatistic(value: unknown): value is RateStatistic {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.n) &&
    Number.isInteger(value.n) &&
    value.n >= 0 &&
    isFiniteNumber(value.events) &&
    Number.isInteger(value.events) &&
    value.events >= 0 &&
    isNullableFiniteNumber(value.rate) &&
    isNullableFiniteNumber(value.ci_low) &&
    isNullableFiniteNumber(value.ci_high) &&
    (value.status === "ok" || value.status === "insufficient_evidence")
  );
}

function isValidBootstrapInterval(value: unknown): value is BootstrapInterval {
  if (!isRecord(value)) return false;
  return isNullableFiniteNumber(value.low) && isNullableFiniteNumber(value.high);
}

function isValidComparison(value: unknown): value is BiasCheckComparison {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.session) &&
    isFiniteNumber(value.n) &&
    isFiniteNumber(value.target_hits) &&
    isFiniteNumber(value.invalidations) &&
    isFiniteNumber(value.ambiguous) &&
    isFiniteNumber(value.unresolved) &&
    isFiniteNumber(value.data_gaps) &&
    isValidRateStatistic(value.target_rate) &&
    isValidBootstrapInterval(value.target_rate_bootstrap_95) &&
    isNullableFiniteNumber(value.median_bars_to_resolution) &&
    isNullableFiniteNumber(value.median_adverse_excursion_atr) &&
    typeof value.definition === "string"
  );
}

export function isValidBiasCheckResponse(
  value: unknown,
): value is BiasCheckResponse {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.symbol) &&
    value.source_timeframe === "1h" &&
    (value.direction === "long" || value.direction === "short") &&
    isNonEmptyString(value.entered_at) &&
    isFiniteNumber(value.entry_price) &&
    value.entry_price > 0 &&
    isNullableFiniteNumber(value.atr_at_entry) &&
    isFiniteNumber(value.target_atr) &&
    value.target_atr > 0 &&
    isFiniteNumber(value.invalidation_atr) &&
    value.invalidation_atr > 0 &&
    isFiniteNumber(value.horizon_bars) &&
    Number.isInteger(value.horizon_bars) &&
    value.horizon_bars >= 1 &&
    isNullableFiniteNumber(value.target_price) &&
    isNullableFiniteNumber(value.invalidation_price) &&
    typeof value.status === "string" &&
    VALID_BIAS_CHECK_STATUSES.has(value.status as BiasCheckResponse["status"]) &&
    isNullableString(value.resolved_at) &&
    isFiniteNumber(value.bars_observed) &&
    Number.isInteger(value.bars_observed) &&
    value.bars_observed >= 0 &&
    isNullableFiniteNumber(value.favorable_excursion_atr) &&
    isNullableFiniteNumber(value.adverse_excursion_atr) &&
    isValidComparison(value.comparison) &&
    isNonEmptyString(value.dataset_version) &&
    isNonEmptyString(value.as_of) &&
    typeof value.note === "string" &&
    typeof value.disclaimer === "string"
  );
}

export function createBiasCheckNoteItemId(): string {
  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${BIAS_CHECK_NOTE_PREFIX}${randomId}`;
}

export function buildBiasCheckHistoryRecord(
  response: BiasCheckResponse,
  savedAtUtc = new Date().toISOString(),
): BiasCheckHistoryRecord {
  return {
    schema_version: BIAS_CHECK_HISTORY_SCHEMA_VERSION,
    kind: "bias_check",
    saved_at: savedAtUtc,
    response: {
      ...response,
      comparison: {
        ...response.comparison,
        target_rate: { ...response.comparison.target_rate },
        target_rate_bootstrap_95: {
          ...response.comparison.target_rate_bootstrap_95,
        },
      },
    },
  };
}

export function isBiasCheckHistoryRecord(
  value: unknown,
): value is BiasCheckHistoryRecord {
  if (!isRecord(value)) return false;
  return (
    value.schema_version === BIAS_CHECK_HISTORY_SCHEMA_VERSION &&
    value.kind === "bias_check" &&
    isNonEmptyString(value.saved_at) &&
    isValidBiasCheckResponse(value.response)
  );
}

/**
 * Filters and validates owner-scoped `notes` items into typed historical
 * Bias Check snapshots. Unrelated user notes are ignored cleanly; malformed
 * `bias_check` entries are counted separately and never rendered as valid data.
 */
export function parseBiasCheckHistoryItems(
  items: AccountDataItem[],
): ParsedBiasCheckHistory {
  const entries: SavedBiasCheckEntry[] = [];
  let skippedMalformedCount = 0;

  for (const item of items) {
    const data = item.data;
    const isBiasCheckCandidate =
      item.item_id.startsWith(BIAS_CHECK_NOTE_PREFIX) ||
      (isRecord(data) && data.kind === "bias_check");

    if (!isBiasCheckCandidate) {
      continue;
    }

    if (isBiasCheckHistoryRecord(data)) {
      entries.push({
        item_id: item.item_id,
        record: buildBiasCheckHistoryRecord(data.response, data.saved_at),
      });
    } else {
      skippedMalformedCount += 1;
    }
  }

  entries.sort((a, b) => {
    const ta = Date.parse(a.record.saved_at);
    const tb = Date.parse(b.record.saved_at);
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
      return tb - ta;
    }
    return b.item_id.localeCompare(a.item_id);
  });

  return { entries, skippedMalformedCount };
}
