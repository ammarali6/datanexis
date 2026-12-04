import { ZonesPanel } from "../features/evidence/ZonesPanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function ZonesWidget({
  evidence,
  showZonesOnChart,
  onToggleZonesOnChart,
}: WidgetRenderContext) {
  if (!evidence) {
    return (
      <p className="panel-meta">Zones load alongside backend evidence.</p>
    );
  }
  return (
    <ZonesPanel
      zones={evidence.zones}
      asOfUtc={evidence.as_of}
      showOnChart={showZonesOnChart}
      onToggleOnChart={onToggleZonesOnChart}
    />
  );
}

export const widget: WidgetDescriptor = {
  id: "zones",
  title: "Support & Resistance Zones",
  description:
    "Backend-detected price zones with touch counts and chart band overlay toggle.",
  defaultSlot: "sidebar",
  defaultVisible: true,
  defaultOrder: 3,
  requiredData: ["evidence"],
  Component: ZonesWidget,
};

export default widget;
