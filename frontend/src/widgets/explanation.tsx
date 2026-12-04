import { ExplainPanel } from "../features/explain/ExplainPanel";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function ExplanationWidget({
  explanation,
  evidenceLoading,
  indicatorExplain,
  indicatorExplainLoading,
  indicatorExplainError,
  onExplainIndicators,
  activeIndicators,
}: WidgetRenderContext) {
  return (
    <ExplainPanel
      explanation={explanation}
      loading={evidenceLoading}
      indicatorExplain={indicatorExplain}
      indicatorExplainLoading={indicatorExplainLoading}
      indicatorExplainError={indicatorExplainError}
      onExplainIndicators={onExplainIndicators}
      hasActiveIndicators={activeIndicators.length > 0}
    />
  );
}

export const widget: WidgetDescriptor = {
  id: "explanation",
  title: "Backend Explanation",
  description:
    "Deterministic backend-authored evidence narrative, glossary, and indicator explain.",
  defaultSlot: "sidebar",
  defaultVisible: true,
  defaultOrder: 5,
  requiredData: ["explanation"],
  Component: ExplanationWidget,
};

export default widget;
