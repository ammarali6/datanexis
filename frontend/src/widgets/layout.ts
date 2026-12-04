import type { WidgetDescriptor } from "./types";

export type WidgetLayoutItem = {
  id: string;
  visible: boolean;
  heightPx?: number;
};

export type NormalizedLayout = {
  items: WidgetLayoutItem[];
  ignoredUnknownIds: string[];
};

export function createDefaultLayout(
  descriptors: WidgetDescriptor[],
): NormalizedLayout {
  const sorted = [...descriptors].sort(
    (a, b) => a.defaultOrder - b.defaultOrder,
  );
  return {
    items: sorted.map((d) => ({
      id: d.id,
      visible: d.defaultVisible,
      heightPx: d.defaultHeightPx,
    })),
    ignoredUnknownIds: [],
  };
}

function clampHeight(
  raw: unknown,
  descriptor: WidgetDescriptor,
): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return descriptor.defaultHeightPx;
  }
  const min = descriptor.minHeightPx ?? 180;
  const max = descriptor.maxHeightPx ?? 960;
  return Math.max(min, Math.min(max, Math.round(raw)));
}

export function normalizeSavedLayout(
  saved: unknown,
  descriptors: WidgetDescriptor[],
): NormalizedLayout {
  if (typeof saved !== "object" || saved === null) {
    return createDefaultLayout(descriptors);
  }
  const rawItems = (saved as { items?: unknown }).items;
  if (!Array.isArray(rawItems)) {
    return createDefaultLayout(descriptors);
  }

  const byId = new Map(descriptors.map((d) => [d.id, d]));
  const items: WidgetLayoutItem[] = [];
  const seen = new Set<string>();
  const ignoredUnknownIds: string[] = [];

  for (const entry of rawItems) {
    if (typeof entry !== "object" || entry === null) continue;
    const obj = entry as { id?: unknown; visible?: unknown; heightPx?: unknown };
    if (typeof obj.id !== "string" || !obj.id) continue;

    const descriptor = byId.get(obj.id);
    if (!descriptor) {
      if (!ignoredUnknownIds.includes(obj.id)) {
        ignoredUnknownIds.push(obj.id);
      }
      continue;
    }
    if (seen.has(obj.id)) continue;
    seen.add(obj.id);

    items.push({
      id: descriptor.id,
      visible:
        typeof obj.visible === "boolean"
          ? obj.visible
          : descriptor.defaultVisible,
      heightPx: clampHeight(obj.heightPx, descriptor),
    });
  }

  // Append newly discovered widgets not present in saved config
  const remaining = [...descriptors]
    .filter((d) => !seen.has(d.id))
    .sort((a, b) => a.defaultOrder - b.defaultOrder);
  for (const desc of remaining) {
    items.push({
      id: desc.id,
      visible: desc.defaultVisible,
      heightPx: desc.defaultHeightPx,
    });
  }

  return { items, ignoredUnknownIds };
}
