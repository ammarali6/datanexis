import { getSymbolAvailability } from "../api/availability";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function WatchlistWidget({
  symbols,
  symbolsAvailability,
  symbol,
  timeframe,
  onSelectSymbol,
}: WidgetRenderContext) {
  return (
    <div className="evidence-panel-body">
      <p className="panel-meta">
        Configured pairs from `GET /symbols` with installed closed history from
        `GET /symbols/availability`:
      </p>
      <ul className="list-plain">
        {symbols.map((pair) => {
          const isActive = pair === symbol;
          const avail = getSymbolAvailability(symbolsAvailability, pair);
          const availSummary = avail
            ? avail.available_timeframes.length > 0
              ? `Installed: ${avail.available_timeframes.join(", ")}`
              : "No local history installed"
            : null;
          return (
            <li key={pair}>
              <button
                type="button"
                className={isActive ? "mini-btn active-pill" : "mini-btn"}
                aria-pressed={isActive}
                onClick={() => onSelectSymbol(pair)}
              >
                {pair}
              </button>
              <span className="panel-meta">
                {isActive ? `Active · ${timeframe}` : "Switch"}
                {availSummary ? ` · ${availSummary}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const widget: WidgetDescriptor = {
  id: "watchlist",
  title: "Market Watchlist",
  description:
    "Quick switcher across configured DATANEXIS Spot pairs.",
  defaultSlot: "sidebar",
  defaultVisible: true,
  defaultOrder: 6,
  requiredData: ["symbols"],
  Component: WatchlistWidget,
};

export default widget;
