import type { ActiveIndicatorConfig, IndicatorAdapter } from "./types";

type IndicatorModule = {
  default?: IndicatorAdapter;
  indicatorAdapter?: IndicatorAdapter;
};

const discoveredModules = import.meta.glob<IndicatorModule>(
  ["./*.ts", "!./registry.ts", "!./types.ts"],
  { eager: true },
);

const adaptersById = new Map<string, IndicatorAdapter>();

for (const [path, mod] of Object.entries(discoveredModules)) {
  const adapter = mod.default ?? mod.indicatorAdapter;
  if (!adapter || typeof adapter.id !== "string") {
    throw new Error(`Invalid indicator adapter module: ${path}`);
  }
  adaptersById.set(adapter.id, adapter);
}

export function listIndicatorAdapters(): IndicatorAdapter[] {
  return Array.from(adaptersById.values());
}

export function getIndicatorAdapter(id: string): IndicatorAdapter | undefined {
  return adaptersById.get(id);
}

export const DEFAULT_INDICATOR_SET: ActiveIndicatorConfig[] = [
  {
    id: "ema",
    instance_id: "ema-20",
    params: { period: 20 },
    visible: true,
    placement: "overlay",
  },
  {
    id: "ema",
    instance_id: "ema-50",
    params: { period: 50 },
    visible: true,
    placement: "overlay",
  },
  {
    id: "rsi",
    instance_id: "rsi-14",
    params: { period: 14 },
    visible: true,
    placement: "pane",
  },
  {
    id: "volume",
    instance_id: "volume-main",
    params: {},
    visible: true,
    placement: "pane",
  },
];
