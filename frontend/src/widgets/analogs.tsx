import { AnalogsPanel } from "../features/evidence/AnalogsPanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function AnalogsWidget({
  evidence,
  analogsDetail,
  analogsLoading,
  analogsError,
  onLoadAnalogs,
}: WidgetRenderContext) {
  if (!evidence) {
    return (
      <p className="panel-meta">Analogs load alongside backend evidence.</p>
    );
  }
  return (
    <AnalogsPanel
      summary={evidence.analogs}
      asOfUtc={evidence.as_of}
      analogsDetail={analogsDetail}
      analogsLoading={analogsLoading}
      analogsError={analogsError}
      onLoadAnalogs={onLoadAnalogs}
    />
  );
}

export const widget: WidgetDescriptor = {
  id: "analogs",
  title: "Historical Analogs",
  description:
    "Nearest historical market regimes, Wilson confidence interval, and match table.",
  defaultSlot: "sidebar",
  defaultVisible: true,
  defaultOrder: 4,
  requiredData: ["evidence", "analogs"],
  Component: AnalogsWidget,
};

export default widget;
