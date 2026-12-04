import type {
  CandlePresetDescriptor,
  CanvasThemeDescriptor,
  ThemeModuleExport,
} from "./types";

type ThemeModule = {
  default?: ThemeModuleExport;
  theme?: CanvasThemeDescriptor;
  preset?: CandlePresetDescriptor;
};

const discovered = import.meta.glob<ThemeModule>(
  ["./*.ts", "!./registry.ts", "!./types.ts"],
  { eager: true },
);

const canvasThemes = new Map<string, CanvasThemeDescriptor>();
const candlePresets = new Map<string, CandlePresetDescriptor>();

for (const [path, mod] of Object.entries(discovered)) {
  const entry = mod.default ?? mod.theme ?? mod.preset;
  if (!entry || typeof entry.id !== "string") {
    throw new Error(`Invalid theme module: ${path}`);
  }
  if (entry.kind === "canvas") {
    canvasThemes.set(entry.id, entry);
  } else if (entry.kind === "candle") {
    candlePresets.set(entry.id, entry);
  }
}

export const DEFAULT_CANVAS_THEME_ID = "midnight";
export const DEFAULT_CANDLE_PRESET_ID = "classic";

export function listCanvasThemes(): CanvasThemeDescriptor[] {
  const order = ["midnight", "slate", "paper", "high-contrast"];
  return Array.from(canvasThemes.values()).sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name);
  });
}

export function listCandlePresets(): CandlePresetDescriptor[] {
  const order = ["classic", "color-safe", "monochrome", "teal-rose"];
  return Array.from(candlePresets.values()).sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name);
  });
}

export function getCanvasTheme(id: string): CanvasThemeDescriptor {
  return (
    canvasThemes.get(id) ??
    canvasThemes.get(DEFAULT_CANVAS_THEME_ID) ??
    listCanvasThemes()[0]
  );
}

export function getCandlePreset(id: string): CandlePresetDescriptor {
  return (
    candlePresets.get(id) ??
    candlePresets.get(DEFAULT_CANDLE_PRESET_ID) ??
    listCandlePresets()[0]
  );
}
