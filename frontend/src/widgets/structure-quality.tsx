import { StatePanel } from "../components/StatePanel";
import { StructureQualityPanel } from "../features/evidence/StructureQualityPanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function StructureQualityWidget({
  evidence,
  evidenceLoading,
  evidenceError,
}: WidgetRenderContext) {
  if (evidenceLoading) {
    return (
      <StatePanel
        variant="loading"
        title="Computing historical evidence"
        message="Loading structure, pivots, levels, and data quality..."
      />
    );
  }
  if (evidenceError !== null) {
    return (
      <StatePanel
        variant="error"
        title="Evidence unavailable"
        error={evidenceError}
      />
    );
  }
  if (!evidence) {
    return <p className="panel-meta">Waiting for backend evidence.</p>;
  }
  return <StructureQualityPanel evidence={evidence} />;
}

export const widget: WidgetDescriptor = {
  id: "structure-quality",
  title: "Structure & Data Quality",
  description:
    "Market structure pivots, BOS flags, previous-week levels, FVGs, liquidity, and data quality.",
  defaultSlot: "sidebar",
  defaultVisible: true,
  defaultOrder: 2,
  requiredData: ["evidence"],
  Component: StructureQualityWidget,
};

export default widget;
