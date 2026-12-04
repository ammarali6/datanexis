import {
  classifyHttpError,
  DatanexisApiError,
  extractApiDetail,
} from "./errors";
import type {
  AccountDataCategory,
  AccountDataItem,
  AccountDataList,
  AccountExport,
  AnalogsResponse,
  AuthTokens,
  BootstrapAdminRequest,
  Candle,
  CredentialsRequest,
  DeleteAccountRequest,
  EvidenceResponse,
  ExplanationResponse,
  FeatureRow,
  HealthResponse,
  IndicatorExplanationRequest,
  IndicatorExplanationResponse,
  IndicatorRegistryResponse,
  IndicatorSeriesRequest,
  IndicatorSeriesResponse,
  ModelPrediction,
  ModelValidation,
  RowsResponse,
  SymbolsResponse,
  Timeframe,
  UserResponse,
  ZonesResponse,
} from "./types";

export const AUTH_SESSION_STORAGE_KEY = "datanexis-session";

export function readStoredTokens(): AuthTokens | null {
  try {
    const raw = sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthTokens>;
    if (
      typeof parsed.access_token === "string" &&
      parsed.access_token.length > 0 &&
      typeof parsed.refresh_token === "string" &&
      parsed.refresh_token.length > 0
    ) {
      return {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        token_type: "bearer",
        expires_in: typeof parsed.expires_in === "number" ? parsed.expires_in : 900,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredTokens(tokens: AuthTokens | null): void {
  try {
    if (!tokens) {
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(tokens));
  } catch {
    // Ignore storage quota / privacy-mode failures; in-memory tokens still work.
  }
}

export function buildQueryString(
  values: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") {
      params.set(key, String(value));
    }
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

export function toUtcIso(input: string): string | undefined {
  if (!input.trim()) return undefined;
  const parsed = new Date(input);
  if (Number.isNaN(parsed.valueOf())) return undefined;
  return parsed.toISOString();
}

export interface DataService {
  readonly isMock: boolean;
  getHealth(): Promise<HealthResponse>;
  getSymbols(): Promise<SymbolsResponse>;
  getCandles(params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    end?: string;
  }): Promise<RowsResponse<Candle>>;
  getFeatures(params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    end?: string;
  }): Promise<RowsResponse<FeatureRow>>;
  getZones(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<ZonesResponse>;
  getAnalogs(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<AnalogsResponse>;
  getEvidence(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<EvidenceResponse>;
  getExplain(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<ExplanationResponse>;
  getModelPredict(params: {
    symbol: string;
    timeframe: Timeframe;
    family?: string;
    t?: string;
  }): Promise<ModelPrediction>;
  getModelValidation(params: { symbol: string }): Promise<ModelValidation>;
  getIndicators(): Promise<IndicatorRegistryResponse>;
  postIndicatorSeries(
    payload: IndicatorSeriesRequest,
  ): Promise<IndicatorSeriesResponse>;
  postExplainIndicators(
    payload: IndicatorExplanationRequest,
  ): Promise<IndicatorExplanationResponse>;
  bootstrapAdmin(payload: BootstrapAdminRequest): Promise<UserResponse>;
  login(payload: CredentialsRequest): Promise<AuthTokens>;
  refresh(refreshToken: string): Promise<AuthTokens>;
  logout(): Promise<void>;
  getMe(): Promise<UserResponse>;
  adminCreateUser(payload: CredentialsRequest): Promise<UserResponse>;
  deleteMe(payload: DeleteAccountRequest): Promise<void>;
  exportAccount(): Promise<AccountExport>;
  listAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
  ): Promise<AccountDataList<T>>;
  saveAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
    itemId: string,
    data: T,
  ): Promise<AccountDataItem<T>>;
  deleteAccountData(
    category: AccountDataCategory,
    itemId: string,
  ): Promise<void>;
}

type TokenListener = (tokens: AuthTokens | null) => void;

export class LiveApiClient implements DataService {
  readonly isMock = false;
  private tokens: AuthTokens | null;
  private refreshInFlight: Promise<AuthTokens> | null = null;
  private onTokensChanged: TokenListener;

  constructor(
    initialTokens: AuthTokens | null,
    onTokensChanged: TokenListener,
  ) {
    this.tokens = initialTokens;
    this.onTokensChanged = onTokensChanged;
  }

  setTokens(tokens: AuthTokens | null): void {
    this.tokens = tokens;
  }

  private updateTokens(tokens: AuthTokens | null): void {
    this.tokens = tokens;
    writeStoredTokens(tokens);
    this.onTokensChanged(tokens);
  }

  private async rawRequest<T>(
    path: string,
    options: RequestInit = {},
    accessToken?: string,
  ): Promise<T> {
    const headers = new Headers(options.headers);
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }

    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        ...options,
        headers,
      });
    } catch {
      throw new DatanexisApiError({
        kind: "network-error",
        status: null,
        detail:
          "Cannot reach the DATANEXIS API. Verify FastAPI is running on http://127.0.0.1:8000.",
        path: path.split("?")[0] ?? path,
      });
    }

    if (!response.ok) {
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      const detail = extractApiDetail(
        body,
        response.status,
        response.statusText,
      );
      throw classifyHttpError(response.status, detail, path);
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  private async requestWithAuth<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    if (!this.tokens) {
      throw new DatanexisApiError({
        kind: "unauthorized",
        status: 401,
        detail: "Authentication required. Please sign in.",
        path: path.split("?")[0] ?? path,
      });
    }

    try {
      return await this.rawRequest<T>(path, options, this.tokens.access_token);
    } catch (error) {
      if (
        error instanceof DatanexisApiError &&
        error.status === 401 &&
        this.tokens?.refresh_token
      ) {
        const refreshed = await this.performSingleFlightRefresh();
        return await this.rawRequest<T>(path, options, refreshed.access_token);
      }
      throw error;
    }
  }

  private async performSingleFlightRefresh(): Promise<AuthTokens> {
    if (!this.tokens?.refresh_token) {
      this.updateTokens(null);
      throw new DatanexisApiError({
        kind: "unauthorized",
        status: 401,
        detail: "Session expired. Please sign in again.",
        path: "/auth/refresh",
      });
    }

    if (!this.refreshInFlight) {
      const refreshToken = this.tokens.refresh_token;
      this.refreshInFlight = this.rawRequest<AuthTokens>("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refresh_token: refreshToken }),
      })
        .then((nextTokens) => {
          this.updateTokens(nextTokens);
          return nextTokens;
        })
        .catch((err: unknown) => {
          this.updateTokens(null);
          throw err;
        })
        .finally(() => {
          this.refreshInFlight = null;
        });
    }

    return this.refreshInFlight;
  }

  getHealth(): Promise<HealthResponse> {
    return this.rawRequest<HealthResponse>("/health");
  }

  getSymbols(): Promise<SymbolsResponse> {
    return this.rawRequest<SymbolsResponse>("/symbols");
  }

  getCandles(params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    end?: string;
  }): Promise<RowsResponse<Candle>> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      limit: params.limit,
      end: params.end,
    });
    return this.rawRequest<RowsResponse<Candle>>(`/candles${query}`);
  }

  getFeatures(params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    end?: string;
  }): Promise<RowsResponse<FeatureRow>> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      limit: params.limit,
      end: params.end,
    });
    return this.rawRequest<RowsResponse<FeatureRow>>(`/features${query}`);
  }

  getZones(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<ZonesResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
    });
    return this.rawRequest<ZonesResponse>(`/zones${query}`);
  }

  getAnalogs(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<AnalogsResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
    });
    return this.rawRequest<AnalogsResponse>(`/analogs${query}`);
  }

  getEvidence(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<EvidenceResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
    });
    return this.rawRequest<EvidenceResponse>(`/evidence${query}`);
  }

  getExplain(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<ExplanationResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
    });
    return this.rawRequest<ExplanationResponse>(`/explain${query}`);
  }

  getModelPredict(params: {
    symbol: string;
    timeframe: Timeframe;
    family?: string;
    t?: string;
  }): Promise<ModelPrediction> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      family: params.family,
      t: params.t,
    });
    return this.rawRequest<ModelPrediction>(`/model/predict${query}`);
  }

  getModelValidation(params: { symbol: string }): Promise<ModelValidation> {
    const query = buildQueryString({ symbol: params.symbol });
    return this.rawRequest<ModelValidation>(`/model/validation${query}`);
  }

  async getIndicators(): Promise<IndicatorRegistryResponse> {
    try {
      return await this.rawRequest<IndicatorRegistryResponse>("/indicators");
    } catch (error) {
      if (error instanceof DatanexisApiError && error.status === 404) {
        throw new DatanexisApiError({
          kind: "not-implemented",
          status: 404,
          detail:
            "GET /indicators is not yet implemented on the backend (see docs/frontend/BACKEND_REQUESTS.md BR-1).",
          path: "/indicators",
        });
      }
      throw error;
    }
  }

  async postIndicatorSeries(
    payload: IndicatorSeriesRequest,
  ): Promise<IndicatorSeriesResponse> {
    try {
      return await this.rawRequest<IndicatorSeriesResponse>(
        "/indicators/series",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
    } catch (error) {
      if (error instanceof DatanexisApiError && error.status === 404) {
        throw new DatanexisApiError({
          kind: "not-implemented",
          status: 404,
          detail:
            "POST /indicators/series is not yet implemented on the backend (see docs/frontend/BACKEND_REQUESTS.md BR-2).",
          path: "/indicators/series",
        });
      }
      throw error;
    }
  }

  async postExplainIndicators(
    payload: IndicatorExplanationRequest,
  ): Promise<IndicatorExplanationResponse> {
    try {
      return await this.rawRequest<IndicatorExplanationResponse>(
        "/explain/indicators",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
    } catch (error) {
      if (error instanceof DatanexisApiError && error.status === 404) {
        throw new DatanexisApiError({
          kind: "not-implemented",
          status: 404,
          detail:
            "POST /explain/indicators is not yet implemented on the backend (see docs/frontend/BACKEND_REQUESTS.md BR-3).",
          path: "/explain/indicators",
        });
      }
      throw error;
    }
  }

  bootstrapAdmin(payload: BootstrapAdminRequest): Promise<UserResponse> {
    return this.rawRequest<UserResponse>("/auth/bootstrap", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async login(payload: CredentialsRequest): Promise<AuthTokens> {
    const tokens = await this.rawRequest<AuthTokens>("/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    this.updateTokens(tokens);
    return tokens;
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const tokens = await this.rawRequest<AuthTokens>("/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    this.updateTokens(tokens);
    return tokens;
  }

  async logout(): Promise<void> {
    try {
      await this.requestWithAuth<void>("/auth/logout", { method: "POST" });
    } finally {
      this.updateTokens(null);
    }
  }

  getMe(): Promise<UserResponse> {
    return this.requestWithAuth<UserResponse>("/auth/me");
  }

  adminCreateUser(payload: CredentialsRequest): Promise<UserResponse> {
    return this.requestWithAuth<UserResponse>("/auth/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async deleteMe(payload: DeleteAccountRequest): Promise<void> {
    await this.requestWithAuth<void>("/auth/me", {
      method: "DELETE",
      body: JSON.stringify(payload),
    });
    this.updateTokens(null);
  }

  exportAccount(): Promise<AccountExport> {
    return this.requestWithAuth<AccountExport>("/account/export");
  }

  listAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
  ): Promise<AccountDataList<T>> {
    return this.requestWithAuth<AccountDataList<T>>(
      `/account/data/${category}`,
    );
  }

  saveAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
    itemId: string,
    data: T,
  ): Promise<AccountDataItem<T>> {
    return this.requestWithAuth<AccountDataItem<T>>(
      `/account/data/${category}/${encodeURIComponent(itemId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ data }),
      },
    );
  }

  deleteAccountData(
    category: AccountDataCategory,
    itemId: string,
  ): Promise<void> {
    return this.requestWithAuth<void>(
      `/account/data/${category}/${encodeURIComponent(itemId)}`,
      { method: "DELETE" },
    );
  }
}
