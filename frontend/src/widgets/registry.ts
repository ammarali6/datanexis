import type { WidgetDescriptor } from "./types";

type WidgetModule = {
  default?: WidgetDescriptor;
  widget?: WidgetDescriptor;
};

const discovered = import.meta.glob<WidgetModule>("./*.tsx", { eager: true });

const widgetsById = new Map<string, WidgetDescriptor>();

for (const [path, mod] of Object.entries(discovered)) {
  const entry = mod.default ?? mod.widget;
  if (!entry || typeof entry.id !== "string") {
    throw new Error(`Invalid widget module: ${path}`);
  }
  widgetsById.set(entry.id, entry);
}

export function listWidgets(): WidgetDescriptor[] {
  return Array.from(widgetsById.values()).sort(
    (a, b) => a.defaultOrder - b.defaultOrder,
  );
}

export function getWidget(id: string): WidgetDescriptor | undefined {
  return widgetsById.get(id);
}
