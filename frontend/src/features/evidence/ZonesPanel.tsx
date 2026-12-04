import type { Zone } from "../../api/types";

type ZonesPanelProps = {
  zones: Zone[];
  asOfUtc: string;
  showOnChart: boolean;
  onToggleOnChart: () => void;
};

function fmtPrice(val: number): string {
  return val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function ZonesPanel({
  zones,
  asOfUtc,
  showOnChart,
  onToggleOnChart,
}: ZonesPanelProps) {
  return (
    <div className="evidence-panel-body">
      <div className="panel-header-inline">
        <span className="panel-meta">As-of (UTC): {asOfUtc}</span>
        <button
          type="button"
          className={showOnChart ? "mini-btn active-pill" : "mini-btn"}
          aria-pressed={showOnChart}
          onClick={onToggleOnChart}
        >
          {showOnChart ? "Zones on chart: ON" : "Zones on chart: OFF"}
        </button>
      </div>

      {zones.length === 0 ? (
        <p className="panel-meta">No active support/resistance zones at this instant.</p>
      ) : (
        <ul className="list-plain">
          {zones.map((zone, idx) => (
            <li key={`${zone.type}-${zone.lower}-${idx}`}>
              <div>
                <strong className={`zone-tag zone-${zone.type}`}>
                  {zone.type.toUpperCase()}
                </strong>
                <div className="panel-meta">
                  Touches: {zone.touch_count} · Last:{" "}
                  {zone.last_touch_time ?? "—"}
                </div>
              </div>
              <strong>
                {fmtPrice(zone.lower)} – {fmtPrice(zone.upper)}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
