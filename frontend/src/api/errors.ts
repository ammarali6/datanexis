import type { ApiErrorBody } from "./types";

export type ApiErrorKind =
  | "missing-dataset"
  | "unsupported-market"
  | "not-implemented"
  | "validation"
  | "unauthorized"
  | "forbidden"
  | "conflict"
  | "rate-limited"
  | "unavailable"
  | "backend-error"
  | "network-error";

export class DatanexisApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly detail: string;
  readonly path: string;

  constructor(options: {
    kind: ApiErrorKind;
    status: number | null;
    detail: string;
    path: string;
  }) {
    super(options.detail);
    this.name = "DatanexisApiError";
    this.kind = options.kind;
    this.status = options.status;
    this.detail = options.detail;
    this.path = options.path;
  }
}

export function extractApiDetail(
  body: unknown,
  fallbackStatus: number,
  fallbackStatusText: string,
): string {
  if (typeof body === "object" && body !== null && "detail" in body) {
    const detail = (body as ApiErrorBody).detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail) && detail.length > 0) {
      return detail
        .map((item) => {
          const field = item.loc.filter((part) => part !== "body").join(".");
          return field ? `${field}: ${item.msg}` : item.msg;
        })
        .join("; ");
    }
  }
  return fallbackStatusText
    ? `Request failed (${fallbackStatus}: ${fallbackStatusText})`
    : `Request failed (${fallbackStatus})`;
}

export function classifyHttpError(
  status: number,
  detail: string,
  path: string,
): DatanexisApiError {
  const normalizedPath = path.split("?")[0] ?? path;
  const lowerDetail = detail.toLowerCase();

  let kind: ApiErrorKind = "backend-error";
  if (status === 401) {
    kind = "unauthorized";
  } else if (status === 403) {
    kind = "forbidden";
  } else if (status === 404) {
    if (
      normalizedPath === "/indicators" ||
      normalizedPath === "/indicators/series" ||
      normalizedPath === "/explain/indicators"
    ) {
      kind = "not-implemented";
    } else if (
      lowerDetail.includes("unsupported") ||
      lowerDetail.includes("unknown symbol") ||
      lowerDetail.includes("unknown timeframe")
    ) {
      kind = "unsupported-market";
    } else {
      kind = "missing-dataset";
    }
  } else if (status === 409) {
    kind = "conflict";
  } else if (status === 422) {
    kind = "validation";
  } else if (status === 429) {
    kind = "rate-limited";
  } else if (status === 503) {
    kind = "unavailable";
  } else if (status >= 500) {
    kind = "backend-error";
  }

  return new DatanexisApiError({
    kind,
    status,
    detail,
    path: normalizedPath,
  });
}

export function isDatanexisApiError(error: unknown): error is DatanexisApiError {
  return error instanceof DatanexisApiError;
}
