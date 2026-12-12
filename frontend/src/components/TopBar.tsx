import {
  formatTimeframeBounds,
  getTimeframeAvailability,
} from "../api/availability";
import type {
  SymbolsAvailabilityResponse,
  Timeframe,
  UserResponse,
} from "../api/types";
import type { LiveFeedState } from "../chart/binanceLive";

export type AppRoute = "dashboard" | "model-lab" | "account";

type TopBarProps = {
  route: AppRoute;
  onChangeRoute: (route: AppRoute) => void;
  symbols: string[];
  timeframes: Timeframe[];
  symbolsAvailability: SymbolsAvailabilityResponse | null;
  symbol: string;
  timeframe: Timeframe;
  onChangeSymbol: (symbol: string) => void;
  onChangeTimeframe: (tf: Timeframe) => void;
  liveEnabled: boolean;
  onToggleLive: (enabled: boolean) => void;
  liveState: LiveFeedState;
  liveDetail: string;
  onReconnectLive: () => void;
  isReplay: boolean;
  account: UserResponse | null;
  apiHealthy: boolean | null;
  isMock: boolean;
};

function liveBadgeText(state: LiveFeedState): string {
  switch (state) {
    case "connecting":
      return "LIVE: CONNECTING";
    case "live":
      return "LIVE: STREAMING";
    case "reconnecting":
      return "LIVE: RECONNECTING";
    case "offline":
      return "LIVE: OFFLINE";
    case "paused-replay":
      return "LIVE: PAUSED (REPLAY)";
    default:
      return "LIVE: OFF";
  }
}

export function TopBar({
  route,
  onChangeRoute,
  symbols,
  timeframes,
  symbolsAvailability,
  symbol,
  timeframe,
  onChangeSymbol,
  onChangeTimeframe,
  liveEnabled,
  onToggleLive,
  liveState,
  liveDetail,
  onReconnectLive,
  isReplay,
  account,
  apiHealthy,
  isMock,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand" aria-label="DATANEXIS">
          <svg
            className="brand-mark"
            width="32"
            height="32"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="1"
              y="1"
              width="30"
              height="30"
              rx="8"
              fill="url(#dnx-grad)"
              stroke="rgba(148,163,184,0.35)"
            />
            <path
              d="M8 21V15M13 21V10M18 21V13M23 21V8"
              stroke="#F8FAFC"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <defs>
              <linearGradient id="dnx-grad" x1="0" y1="0" x2="32" y2="32">
                <stop stopColor="#1D4ED8" />
                <stop offset="1" stopColor="#0F766E" />
              </linearGradient>
            </defs>
          </svg>
          <div>
            <span className="brand-title">DATANEXIS</span>
            <span className="brand-subtitle">Research Workstation</span>
          </div>
        </div>

        <nav className="route-nav" aria-label="Primary views">
          <button
            type="button"
            className={route === "dashboard" ? "nav-btn active" : "nav-btn"}
            aria-current={route === "dashboard" ? "page" : undefined}
            onClick={() => onChangeRoute("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={route === "model-lab" ? "nav-btn active" : "nav-btn"}
            aria-current={route === "model-lab" ? "page" : undefined}
            onClick={() => onChangeRoute("model-lab")}
          >
            Model Lab
          </button>
          <button
            type="button"
            className={route === "account" ? "nav-btn active" : "nav-btn"}
            aria-current={route === "account" ? "page" : undefined}
            onClick={() => onChangeRoute("account")}
          >
            Account
          </button>
        </nav>
      </div>

      <div className="topbar-controls">
        <label className="compact-field">
          <span>Market</span>
          <select
            aria-label="Market symbol"
            value={symbol}
            onChange={(event) => onChangeSymbol(event.target.value)}
          >
            {symbols.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        <div className="timeframe-group" role="group" aria-label="Timeframe">
          {timeframes.map((tf) => {
            const tfAvail = getTimeframeAvailability(
              symbolsAvailability,
              symbol,
              tf,
            );
            const isMissingLocal = tfAvail !== null && !tfAvail.available;
            const boundsTitle = tfAvail
              ? tfAvail.available
                ? `${tf}: installed closed history (${formatTimeframeBounds(tfAvail)} UTC)`
                : `${tf}: configured only — no local closed history installed for ${symbol}`
              : `${tf}`;
            return (
              <button
                key={tf}
                type="button"
                className={`tf-btn${timeframe === tf ? " active" : ""}${
                  isMissingLocal ? " is-unavailable" : ""
                }`}
                aria-pressed={timeframe === tf}
                aria-label={
                  isMissingLocal
                    ? `${tf} (no local history installed)`
                    : tf
                }
                data-available={
                  tfAvail === null ? "unknown" : tfAvail.available ? "true" : "false"
                }
                title={boundsTitle}
                onClick={() => onChangeTimeframe(tf)}
              >
                <span>{tf}</span>
                {isMissingLocal && (
                  <span className="tf-avail-tag" aria-hidden="true">
                    N/A
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="live-control-group">
          <label
            className={`live-toggle ${isReplay ? "is-disabled" : ""}`}
            title={
              isReplay
                ? "Live updates are paused during historical replay"
                : "Optional Binance Spot display-only WebSocket stream"
            }
          >
            <input
              type="checkbox"
              checked={liveEnabled}
              disabled={isReplay}
              onChange={(event) => onToggleLive(event.target.checked)}
            />
            <span>Binance Live</span>
          </label>
          <span
            className={`status-chip live-state-${liveState}`}
            title={liveDetail || liveBadgeText(liveState)}
            data-testid="live-feed-status"
          >
            <span className="status-dot" aria-hidden="true" />
            {liveBadgeText(liveState)}
          </span>
          {liveState === "offline" && !isReplay && (
            <button
              type="button"
              className="mini-btn"
              onClick={onReconnectLive}
            >
              Reconnect
            </button>
          )}
        </div>

        <span
          className={`status-chip ${
            apiHealthy === true
              ? "status-ok"
              : apiHealthy === false
                ? "status-err"
                : "status-idle"
          }`}
          title={
            isMock
              ? "Mock data source active"
              : apiHealthy
                ? "FastAPI backend reachable"
                : "FastAPI backend unreachable"
          }
        >
          <span className="status-dot" aria-hidden="true" />
          {isMock
            ? "FIXTURES"
            : apiHealthy === true
              ? "API ONLINE"
              : apiHealthy === false
                ? "API OFFLINE"
                : "CHECKING"}
        </span>

        <button
          type="button"
          className="account-chip"
          onClick={() => onChangeRoute("account")}
        >
          {account ? `${account.username} (${account.role})` : "Signed out"}
        </button>
      </div>
    </header>
  );
}
