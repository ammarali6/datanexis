import { isDatanexisApiError } from "../api/errors";

type StatePanelProps = {
  variant: "loading" | "empty" | "error";
  title: string;
  message?: string;
  error?: unknown;
  onRetry?: () => void;
  actionLabel?: string;
  onAction?: () => void;
};

function errorBadgeLabel(error: unknown): string {
  if (!isDatanexisApiError(error)) return "ERROR";
  switch (error.kind) {
    case "missing-dataset":
      return "MISSING LOCAL HISTORY (404)";
    case "unsupported-market":
      return "UNSUPPORTED MARKET (404)";
    case "not-implemented":
      return "BACKEND NOT IMPLEMENTED";
    case "unauthorized":
      return "SESSION EXPIRED / UNAUTHORIZED (401)";
    case "forbidden":
      return "FORBIDDEN (403)";
    case "unavailable":
      return "SERVICE / ARTIFACT UNAVAILABLE (503)";
    case "validation":
      return "VALIDATION LIMIT (422)";
    case "rate-limited":
      return "RATE LIMITED (429)";
    case "conflict":
      return "CONFLICT (409)";
    case "network-error":
      return "NETWORK OFFLINE";
    default:
      return error.status ? `BACKEND ERROR (${error.status})` : "BACKEND ERROR";
  }
}

export function StatePanel({
  variant,
  title,
  message,
  error,
  onRetry,
  actionLabel,
  onAction,
}: StatePanelProps) {
  const detail =
    message ??
    (isDatanexisApiError(error)
      ? error.detail
      : error instanceof Error
        ? error.message
        : "Unexpected error.");

  return (
    <div
      className={`state-panel state-${variant}`}
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "error" ? "assertive" : "polite"}
    >
      <div className="state-panel-header">
        <span className="state-pill">
          {variant === "loading"
            ? "LOADING"
            : variant === "empty"
              ? "NO DATA"
              : errorBadgeLabel(error)}
        </span>
        <h3>{title}</h3>
      </div>
      <p className="state-panel-detail">{detail}</p>
      <div className="state-panel-actions">
        {onRetry && (
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        )}
        {onAction && actionLabel && (
          <button type="button" className="primary-btn" onClick={onAction}>
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
