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
  BiasCheckResponse,
  BootstrapAdminRequest,
  Candle,
  CredentialsRequest,
  DailyBiasResponse,
  DailyStatisticsResponse,
  DeleteAccountRequest,
  EvidenceResponse,
  ExplanationResponse,
  FeatureRow,
  FractalsResponse,
  HealthResponse,
  IndicatorExplanationRequest,
  IndicatorExplanationResponse,
  IndicatorRegistryResponse,
  IndicatorSeriesRequest,
  IndicatorSeriesResponse,
  KeyLevelsResponse,
  ModelPrediction,
  ModelValidation,
  ProfileReactionsResponse,
  RowsResponse,
  SymbolsAvailabilityResponse,
  SymbolsResponse,
  Timeframe,
  UserResponse,
  VolumeProfileResponse,
  ZonesResponse,
} from "./types";
import {
  deleteSupabaseUserData,
  listSupabaseUserData,
  saveSupabaseUserData,
} from "../lib/supabaseUserData";
import type { SupabaseAccessTokenProvider } from "../lib/supabase";

export function buildQueryString(
  values: Record<string, string | number | boolean | undefined>,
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
  getSymbolsAvailability(): Promise<SymbolsAvailabilityResponse>;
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
  getFractals(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<FractalsResponse>;
  getDailyStatistics(params: {
    symbol: string;
    t?: string;
    min_volatility_pct?: number;
    max_volatility_pct?: number;
    target_atr?: number;
  }): Promise<DailyStatisticsResponse>;
  getDailyBias(params: {
    symbol: string;
    t?: string;
  }): Promise<DailyBiasResponse>;
  getBiasCheck(params: {
    symbol: string;
    direction: "long" | "short";
    entered_at: string;
    entry_price: number;
    target_atr?: number;
    invalidation_atr?: number;
    horizon?: number;
  }): Promise<BiasCheckResponse>;
  getKeyLevels(params: {
    symbol: string;
    t?: string;
    include_optional_fibonacci?: boolean;
  }): Promise<KeyLevelsResponse>;
  getVolumeProfile(params: {
    symbol: string;
    timeframe: "4h" | "1d";
    t?: string;
    lookback_days?: number;
    bin_count?: number;
    value_area_fraction?: number;
  }): Promise<VolumeProfileResponse>;
  getProfileReactions(params: {
    symbol: string;
    timeframe: "4h" | "1d";
    t?: string;
    lookback_days?: number;
    bin_count?: number;
    value_area_fraction?: number;
  }): Promise<ProfileReactionsResponse>;
  getEvidence(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<EvidenceResponse>;
  getExplain(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
    include_context?: boolean;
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

export class LiveApiClient implements DataService {
  readonly isMock = false;
  constructor(private readonly accessTokenProvider: SupabaseAccessTokenProvider) {}

  private unavailableLocalAuth(): Error {
    return new Error("Local FastAPI accounts are retired. Use Supabase sign-in.");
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
    const token = await this.accessTokenProvider();
    if (!token) {
      throw new DatanexisApiError({
        kind: "unauthorized",
        status: 401,
        detail: "Authentication required. Please sign in.",
        path: path.split("?")[0] ?? path,
      });
    }

    try {
      return await this.rawRequest<T>(path, options, token);
    } catch (error) {
      if (error instanceof DatanexisApiError && error.status === 401) {
        const refreshed = await this.accessTokenProvider(true);
        if (refreshed && refreshed !== token) {
          return this.rawRequest<T>(path, options, refreshed);
        }
      }
      throw error;
    }
  }

  getHealth(): Promise<HealthResponse> {
    return this.rawRequest<HealthResponse>("/health");
  }

  getSymbols(): Promise<SymbolsResponse> {
    return this.rawRequest<SymbolsResponse>("/symbols");
  }

  getSymbolsAvailability(): Promise<SymbolsAvailabilityResponse> {
    return this.rawRequest<SymbolsAvailabilityResponse>("/symbols/availability");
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

  getFractals(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<FractalsResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
    });
    return this.rawRequest<FractalsResponse>(`/fractals${query}`);
  }

  getDailyStatistics(params: {
    symbol: string;
    t?: string;
    min_volatility_pct?: number;
    max_volatility_pct?: number;
    target_atr?: number;
  }): Promise<DailyStatisticsResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      t: params.t,
      min_volatility_pct: params.min_volatility_pct,
      max_volatility_pct: params.max_volatility_pct,
      target_atr: params.target_atr,
    });
    return this.rawRequest<DailyStatisticsResponse>(`/statistics/daily${query}`);
  }

  getDailyBias(params: {
    symbol: string;
    t?: string;
  }): Promise<DailyBiasResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      t: params.t,
    });
    return this.rawRequest<DailyBiasResponse>(`/bias/daily${query}`);
  }

  getBiasCheck(params: {
    symbol: string;
    direction: "long" | "short";
    entered_at: string;
    entry_price: number;
    target_atr?: number;
    invalidation_atr?: number;
    horizon?: number;
  }): Promise<BiasCheckResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      direction: params.direction,
      entered_at: params.entered_at,
      entry_price: params.entry_price,
      target_atr: params.target_atr,
      invalidation_atr: params.invalidation_atr,
      horizon: params.horizon,
    });
    return this.rawRequest<BiasCheckResponse>(`/bias/check${query}`);
  }

  getKeyLevels(params: {
    symbol: string;
    t?: string;
    include_optional_fibonacci?: boolean;
  }): Promise<KeyLevelsResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      t: params.t,
      include_optional_fibonacci: params.include_optional_fibonacci,
    });
    return this.rawRequest<KeyLevelsResponse>(`/levels/key${query}`);
  }

  getVolumeProfile(params: {
    symbol: string;
    timeframe: "4h" | "1d";
    t?: string;
    lookback_days?: number;
    bin_count?: number;
    value_area_fraction?: number;
  }): Promise<VolumeProfileResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
      lookback_days: params.lookback_days,
      bin_count: params.bin_count,
      value_area_fraction: params.value_area_fraction,
    });
    return this.rawRequest<VolumeProfileResponse>(`/levels/profile${query}`);
  }

  getProfileReactions(params: {
    symbol: string;
    timeframe: "4h" | "1d";
    t?: string;
    lookback_days?: number;
    bin_count?: number;
    value_area_fraction?: number;
  }): Promise<ProfileReactionsResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
      lookback_days: params.lookback_days,
      bin_count: params.bin_count,
      value_area_fraction: params.value_area_fraction,
    });
    return this.rawRequest<ProfileReactionsResponse>(
      `/levels/profile/reactions${query}`,
    );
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
    include_context?: boolean;
  }): Promise<ExplanationResponse> {
    const query = buildQueryString({
      symbol: params.symbol,
      timeframe: params.timeframe,
      t: params.t,
      include_context: params.include_context,
    });
    return this.requestWithAuth<ExplanationResponse>(`/explain${query}`);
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
    return this.requestWithAuth<ModelPrediction>(`/model/predict${query}`);
  }

  getModelValidation(params: { symbol: string }): Promise<ModelValidation> {
    const query = buildQueryString({ symbol: params.symbol });
    return this.requestWithAuth<ModelValidation>(`/model/validation${query}`);
  }

  getIndicators(): Promise<IndicatorRegistryResponse> {
    return this.rawRequest<IndicatorRegistryResponse>("/indicators");
  }

  postIndicatorSeries(
    payload: IndicatorSeriesRequest,
  ): Promise<IndicatorSeriesResponse> {
    return this.rawRequest<IndicatorSeriesResponse>("/indicators/series", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  postExplainIndicators(
    payload: IndicatorExplanationRequest,
  ): Promise<IndicatorExplanationResponse> {
    return this.requestWithAuth<IndicatorExplanationResponse>(
      "/explain/indicators",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  bootstrapAdmin(payload: BootstrapAdminRequest): Promise<UserResponse> {
    void payload;
    return Promise.reject(this.unavailableLocalAuth());
  }

  login(payload: CredentialsRequest): Promise<AuthTokens> {
    void payload;
    return Promise.reject(this.unavailableLocalAuth());
  }

  refresh(refreshToken: string): Promise<AuthTokens> {
    void refreshToken;
    return Promise.reject(this.unavailableLocalAuth());
  }

  async logout(): Promise<void> {
    throw this.unavailableLocalAuth();
  }

  getMe(): Promise<UserResponse> {
    return Promise.reject(this.unavailableLocalAuth());
  }

  adminCreateUser(payload: CredentialsRequest): Promise<UserResponse> {
    void payload;
    return Promise.reject(this.unavailableLocalAuth());
  }

  deleteMe(payload: DeleteAccountRequest): Promise<void> {
    void payload;
    return Promise.reject(
      new Error("Account deletion must be completed through the Supabase project owner."),
    );
  }

  exportAccount(): Promise<AccountExport> {
    return Promise.reject(new Error("Account export is not available through the retired FastAPI account API."));
  }

  listAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
  ): Promise<AccountDataList<T>> {
    return listSupabaseUserData<T>(category);
  }

  saveAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
    itemId: string,
    data: T,
  ): Promise<AccountDataItem<T>> {
    return saveSupabaseUserData(category, itemId, data);
  }

  deleteAccountData(
    category: AccountDataCategory,
    itemId: string,
  ): Promise<void> {
    return deleteSupabaseUserData(category, itemId);
  }
}
