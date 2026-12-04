import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function WatchlistWidget({
  symbols,
  symbol,
  timeframe,
  onSelectSymbol,
}: WidgetRenderContext) {
  return (
    <div className="evidence-panel-body">
      <p className="panel-meta">
        Configured pairs from `GET /symbols` (click to switch workspace):
      </p>
      <ul className="list-plain">
        {symbols.map((pair) => {
          const isActive = pair === symbol;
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
