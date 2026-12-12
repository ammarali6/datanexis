import { useState } from "react";
import type {
  ExplanationResponse,
  IndicatorExplanationResponse,
} from "../../api/types";
import { StatePanel } from "../../components/StatePanel";

type ExplainPanelProps = {
  explanation: ExplanationResponse | null;
  loading: boolean;
  indicatorExplain: IndicatorExplanationResponse | null;
  indicatorExplainLoading: boolean;
  indicatorExplainError: unknown;
  onExplainIndicators: () => void;
  hasActiveIndicators: boolean;
};

export function ExplainPanel({
  explanation,
  loading,
  indicatorExplain,
  indicatorExplainLoading,
  indicatorExplainError,
  onExplainIndicators,
  hasActiveIndicators,
}: ExplainPanelProps) {
  const [showGlossary, setShowGlossary] = useState(false);

  if (loading && !explanation) {
    return (
      <StatePanel
        variant="loading"
        title="Loading backend explanation"
        message="Fetching deterministic narrative sections from GET /explain..."
      />
    );
  }

  if (!explanation) {
    return (
      <p className="panel-meta">
        Backend explanation is unavailable for the current market selection.
      </p>
    );
  }

  const glossaryEntries = Object.entries(explanation.glossary ?? {});

  return (
    <div className="evidence-panel-body">
      <div className="provenance-strip">
        <span>
          Generator:{" "}
          {explanation.used_fallback ? "Fallback template" : "Backend template"}
        </span>
        <span>As-of (UTC): {explanation.as_of ?? "—"}</span>
        <span>Schema v{explanation.schema_version}</span>
      </div>

      {explanation.used_fallback && (
        <div className="notice-banner" role="status">
          Fallback explanation active: backend narration fell back to safe
          summary text.
        </div>
      )}

      <ul className="list-plain">
        {explanation.sections.map((section) => (
          <li key={section.title}>
            <div>
              <strong>{section.title}</strong>
              <div className="panel-meta">{section.text}</div>
            </div>
          </li>
        ))}
      </ul>

      <div className="subpanel-block">
        <div className="panel-header-inline">
          <h4>Selected Indicators Explanation</h4>
          <button
            type="button"
            className="mini-btn"
            disabled={!hasActiveIndicators || indicatorExplainLoading}
            onClick={onExplainIndicators}
          >
            {indicatorExplainLoading
              ? "Requesting..."
              : "Explain active indicators"}
          </button>
        </div>

        {indicatorExplainError !== null && (
          <StatePanel
            variant="error"
            title="Indicator explanation unavailable"
            error={indicatorExplainError}
          />
        )}

        {indicatorExplain && (
          <div className="evidence-panel-body">
            <div className="provenance-strip">
              <span>
                {indicatorExplain.symbol} · {indicatorExplain.timeframe}
              </span>
              <span>As-of (UTC): {indicatorExplain.as_of}</span>
            </div>
            <ul className="list-plain">
              {indicatorExplain.sections.map((sec, idx) => (
                <li key={`${sec.indicator_id}-${idx}`}>
                  <div>
                    <strong>{sec.indicator_id.toUpperCase()}</strong>
                    <div className="panel-meta">{sec.text}</div>
                  </div>
                </li>
              ))}
            </ul>
            <p className="panel-meta">{indicatorExplain.disclaimer}</p>
          </div>
        )}
      </div>

      {glossaryEntries.length > 0 && (
        <div className="subpanel-block">
          <button
            type="button"
            className="mini-btn"
            aria-expanded={showGlossary}
            onClick={() => setShowGlossary((v) => !v)}
          >
            {showGlossary
              ? `Hide glossary (${glossaryEntries.length})`
              : `Show glossary (${glossaryEntries.length})`}
          </button>

          {showGlossary && (
            <ul className="list-plain">
              {glossaryEntries.map(([term, def]) => (
                <li key={term}>
                  <div>
                    <strong>{term}</strong>
                    <div className="panel-meta">{def}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="panel-meta">{explanation.disclaimer}</p>
    </div>
  );
}
