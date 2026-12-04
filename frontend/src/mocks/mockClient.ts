import { DatanexisApiError } from "../api/errors";
import type { DataService } from "../api/service";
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
} from "../api/types";
import type { MockScenarioId } from "./config";
import {
  createEmptyAccountStore,
  MOCK_USERS,
} from "./fixtures/accounts";
import {
  buildSyntheticCandles,
  buildSyntheticFeatures,
  MOCK_AS_OF_UTC,
} from "./fixtures/candles";
import {
  buildSyntheticAnalogs,
  buildSyntheticEvidence,
  buildSyntheticExplain,
  buildSyntheticZones,
} from "./fixtures/evidence";
import {
  buildSyntheticIndicatorExplanation,
  buildSyntheticIndicatorSeries,
  MOCK_INDICATOR_REGISTRY,
} from "./fixtures/indicators";
import {
  buildSyntheticPrediction,
  buildSyntheticValidation,
} from "./fixtures/models";

const DELAY_MS = 120;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockDataService implements DataService {
  readonly isMock = true;
  private scenario: MockScenarioId = "success";
  private currentUser: UserResponse | null = null;
  private stores = new Map<string, Record<AccountDataCategory, AccountDataItem[]>>();
  private simulatedUsers: UserResponse[] = [MOCK_USERS.admin, MOCK_USERS.user];

  constructor(initialScenario: MockScenarioId = "success") {
    this.setScenario(initialScenario);
  }

  getScenario(): MockScenarioId {
    return this.scenario;
  }

  setScenario(next: MockScenarioId): void {
    this.scenario = next;
    if (next === "authenticated-user") {
      this.currentUser = MOCK_USERS.user;
    } else if (next === "admin") {
      this.currentUser = MOCK_USERS.admin;
    } else if (next === "no-account" || next === "expired-session") {
      this.currentUser = null;
    }
  }

  private getStore(username: string): Record<AccountDataCategory, AccountDataItem[]> {
    const existing = this.stores.get(username);
    if (existing) return existing;
    const created = createEmptyAccountStore();
    this.stores.set(username, created);
    return created;
  }

  private assertNotGlobalError(path: string): void {
    if (this.scenario === "api-error") {
      throw new DatanexisApiError({
        kind: "backend-error",
        status: 500,
        detail: "Simulated backend failure (mock scenario: api-error).",
        path,
      });
    }
  }

  private assertMarketAvailable(
    symbol: string,
    timeframe: Timeframe,
    path: string,
  ): void {
    this.assertNotGlobalError(path);
    if (symbol !== "BTC/USDT" && symbol !== "ETH/USDT") {
      throw new DatanexisApiError({
        kind: "unsupported-market",
        status: 404,
        detail: `Unsupported symbol: ${symbol}`,
        path,
      });
    }
    if (this.scenario === "missing-5m" && timeframe === "5m") {
      throw new DatanexisApiError({
        kind: "missing-dataset",
        status: 404,
        detail: `Local ${timeframe} candle history is not installed for ${symbol}.`,
        path,
      });
    }
  }

  private requireAuth(path: string): UserResponse {
    if (this.scenario === "expired-session") {
      throw new DatanexisApiError({
        kind: "unauthorized",
        status: 401,
        detail: "Simulated expired session (mock scenario: expired-session).",
        path,
      });
    }
    if (!this.currentUser) {
      throw new DatanexisApiError({
        kind: "unauthorized",
        status: 401,
        detail: "Not signed in (mock mode).",
        path,
      });
    }
    return this.currentUser;
  }

  async getHealth(): Promise<HealthResponse> {
    await wait(DELAY_MS);
    this.assertNotGlobalError("/health");
    return { status: "ok (mock)" };
  }

  async getSymbols(): Promise<SymbolsResponse> {
    await wait(DELAY_MS);
    this.assertNotGlobalError("/symbols");
    return {
      symbols: ["BTC/USDT", "ETH/USDT"],
      timeframes: ["5m", "15m", "1h", "4h", "1d"],
    };
  }

  async getCandles(params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    end?: string;
  }): Promise<RowsResponse<Candle>> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(params.symbol, params.timeframe, "/candles");
    const rows = buildSyntheticCandles(
      params.symbol,
      params.timeframe,
      params.limit ?? 160,
      params.end ?? MOCK_AS_OF_UTC,
    );
    return {
      symbol: params.symbol,
      timeframe: params.timeframe,
      as_of: params.end ?? MOCK_AS_OF_UTC,
      rows,
    };
  }

  async getFeatures(params: {
    symbol: string;
    timeframe: Timeframe;
    limit?: number;
    end?: string;
  }): Promise<RowsResponse<FeatureRow>> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(params.symbol, params.timeframe, "/features");
    const candles = buildSyntheticCandles(
      params.symbol,
      params.timeframe,
      params.limit ?? 160,
      params.end ?? MOCK_AS_OF_UTC,
    );
    return {
      symbol: params.symbol,
      timeframe: params.timeframe,
      as_of: params.end ?? MOCK_AS_OF_UTC,
      rows: buildSyntheticFeatures(candles),
    };
  }

  async getZones(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<ZonesResponse> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(params.symbol, params.timeframe, "/zones");
    const candles = buildSyntheticCandles(
      params.symbol,
      params.timeframe,
      60,
      params.t ?? MOCK_AS_OF_UTC,
    );
    return buildSyntheticZones(
      params.symbol,
      params.timeframe,
      candles[candles.length - 1],
      params.t ?? MOCK_AS_OF_UTC,
    );
  }

  async getAnalogs(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<AnalogsResponse> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(params.symbol, params.timeframe, "/analogs");
    return buildSyntheticAnalogs(
      params.symbol,
      params.timeframe,
      params.t ?? MOCK_AS_OF_UTC,
    );
  }

  async getEvidence(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<EvidenceResponse> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(params.symbol, params.timeframe, "/evidence");
    const candles = buildSyntheticCandles(
      params.symbol,
      params.timeframe,
      60,
      params.t ?? MOCK_AS_OF_UTC,
    );
    return buildSyntheticEvidence(
      params.symbol,
      params.timeframe,
      candles[candles.length - 1],
      params.t ?? MOCK_AS_OF_UTC,
    );
  }

  async getExplain(params: {
    symbol: string;
    timeframe: Timeframe;
    t?: string;
  }): Promise<ExplanationResponse> {
    await wait(DELAY_MS);
    const evidence = await this.getEvidence(params);
    return buildSyntheticExplain(params.symbol, params.timeframe, evidence);
  }

  async getModelPredict(params: {
    symbol: string;
    timeframe: Timeframe;
    family?: string;
    t?: string;
  }): Promise<ModelPrediction> {
    await wait(DELAY_MS);
    this.assertNotGlobalError("/model/predict");
    if (this.scenario === "model-missing") {
      throw new DatanexisApiError({
        kind: "unavailable",
        status: 503,
        detail: "Model artifacts are not installed locally (mock scenario: model-missing).",
        path: "/model/predict",
      });
    }
    if (params.timeframe !== "1h") {
      throw new DatanexisApiError({
        kind: "validation",
        status: 422,
        detail: "Model predictions require the 1h timeframe.",
        path: "/model/predict",
      });
    }
    return buildSyntheticPrediction(
      params.symbol,
      params.family ?? "gru_ensemble",
      params.t ?? MOCK_AS_OF_UTC,
    );
  }

  async getModelValidation(params: {
    symbol: string;
  }): Promise<ModelValidation> {
    await wait(DELAY_MS);
    this.assertNotGlobalError("/model/validation");
    if (this.scenario === "model-missing") {
      throw new DatanexisApiError({
        kind: "unavailable",
        status: 503,
        detail: "Validation report artifacts are missing (mock scenario: model-missing).",
        path: "/model/validation",
      });
    }
    return buildSyntheticValidation(params.symbol);
  }

  async getIndicators(): Promise<IndicatorRegistryResponse> {
    await wait(DELAY_MS);
    this.assertNotGlobalError("/indicators");
    return MOCK_INDICATOR_REGISTRY;
  }

  async postIndicatorSeries(
    payload: IndicatorSeriesRequest,
  ): Promise<IndicatorSeriesResponse> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(
      payload.symbol,
      payload.timeframe,
      "/indicators/series",
    );
    const validIds = new Set(
      MOCK_INDICATOR_REGISTRY.indicators.map((item) => item.id),
    );
    for (const sel of payload.indicators) {
      if (!validIds.has(sel.id)) {
        throw new DatanexisApiError({
          kind: "validation",
          status: 422,
          detail: `Unsupported indicator id: ${sel.id}`,
          path: "/indicators/series",
        });
      }
    }
    const candles = buildSyntheticCandles(
      payload.symbol,
      payload.timeframe,
      payload.limit ?? 160,
      payload.end ?? MOCK_AS_OF_UTC,
    );
    return buildSyntheticIndicatorSeries(
      payload,
      candles,
      payload.end ?? MOCK_AS_OF_UTC,
    );
  }

  async postExplainIndicators(
    payload: IndicatorExplanationRequest,
  ): Promise<IndicatorExplanationResponse> {
    await wait(DELAY_MS);
    this.assertMarketAvailable(
      payload.symbol,
      payload.timeframe,
      "/explain/indicators",
    );
    return buildSyntheticIndicatorExplanation(payload);
  }

  async bootstrapAdmin(payload: BootstrapAdminRequest): Promise<UserResponse> {
    await wait(DELAY_MS);
    if (this.simulatedUsers.length > 0 && this.scenario !== "no-account") {
      throw new DatanexisApiError({
        kind: "conflict",
        status: 409,
        detail: "Simulated bootstrap disabled: mock admin already exists.",
        path: "/auth/bootstrap",
      });
    }
    const user: UserResponse = {
      id: 1,
      username: payload.username.toLowerCase(),
      role: "admin",
    };
    this.simulatedUsers = [user, ...this.simulatedUsers];
    return user;
  }

  async login(payload: CredentialsRequest): Promise<AuthTokens> {
    await wait(DELAY_MS);
    const found = this.simulatedUsers.find(
      (item) => item.username === payload.username.toLowerCase(),
    );
    this.currentUser = found ?? {
      id: 202,
      username: payload.username.toLowerCase(),
      role: "user",
    };
    return {
      access_token: "mock-nonproduction-access",
      refresh_token: "mock-nonproduction-refresh",
      token_type: "bearer",
      expires_in: 900,
    };
  }

  async refresh(): Promise<AuthTokens> {
    await wait(DELAY_MS);
    this.requireAuth("/auth/refresh");
    return {
      access_token: "mock-nonproduction-access-rotated",
      refresh_token: "mock-nonproduction-refresh-rotated",
      token_type: "bearer",
      expires_in: 900,
    };
  }

  async logout(): Promise<void> {
    await wait(DELAY_MS);
    this.currentUser = null;
  }

  async getMe(): Promise<UserResponse> {
    await wait(DELAY_MS);
    return this.requireAuth("/auth/me");
  }

  async adminCreateUser(payload: CredentialsRequest): Promise<UserResponse> {
    await wait(DELAY_MS);
    const actor = this.requireAuth("/auth/admin/users");
    if (actor.role !== "admin") {
      throw new DatanexisApiError({
        kind: "forbidden",
        status: 403,
        detail: "Administrator access required.",
        path: "/auth/admin/users",
      });
    }
    const created: UserResponse = {
      id: this.simulatedUsers.length + 10,
      username: payload.username.toLowerCase(),
      role: "user",
    };
    this.simulatedUsers.push(created);
    return created;
  }

  async deleteMe(_payload: DeleteAccountRequest): Promise<void> {
    await wait(DELAY_MS);
    const actor = this.requireAuth("/auth/me");
    this.stores.delete(actor.username);
    this.currentUser = null;
  }

  async exportAccount(): Promise<AccountExport> {
    await wait(DELAY_MS);
    const actor = this.requireAuth("/account/export");
    const store = this.getStore(actor.username);
    const prefItem = store.preferences.find((item) => item.item_id === "default");
    return {
      username: actor.username,
      role: actor.role,
      preferences: prefItem?.data ?? {},
      data: {
        drawings: store.drawings.map((i) => ({ id: i.item_id, data: i.data })),
        layouts: store.layouts.map((i) => ({ id: i.item_id, data: i.data })),
        watchlists: store.watchlists.map((i) => ({ id: i.item_id, data: i.data })),
        notes: store.notes.map((i) => ({ id: i.item_id, data: i.data })),
        reading_history: store.reading_history.map((i) => ({
          id: i.item_id,
          data: i.data,
        })),
      },
    };
  }

  async listAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
  ): Promise<AccountDataList<T>> {
    await wait(DELAY_MS);
    const actor = this.requireAuth(`/account/data/${category}`);
    const store = this.getStore(actor.username);
    return {
      category,
      items: store[category] as AccountDataItem<T>[],
    };
  }

  async saveAccountData<T = Record<string, unknown>>(
    category: AccountDataCategory,
    itemId: string,
    data: T,
  ): Promise<AccountDataItem<T>> {
    await wait(DELAY_MS);
    const actor = this.requireAuth(`/account/data/${category}/${itemId}`);
    const store = this.getStore(actor.username);
    const existingIdx = store[category].findIndex((i) => i.item_id === itemId);
    const nextItem: AccountDataItem = {
      item_id: itemId,
      data: data as Record<string, unknown>,
    };
    if (existingIdx >= 0) {
      store[category][existingIdx] = nextItem;
    } else {
      store[category].push(nextItem);
    }
    return nextItem as AccountDataItem<T>;
  }

  async deleteAccountData(
    category: AccountDataCategory,
    itemId: string,
  ): Promise<void> {
    await wait(DELAY_MS);
    const actor = this.requireAuth(`/account/data/${category}/${itemId}`);
    const store = this.getStore(actor.username);
    const idx = store[category].findIndex((i) => i.item_id === itemId);
    if (idx < 0) {
      throw new DatanexisApiError({
        kind: "missing-dataset",
        status: 404,
        detail: "Account data item not found.",
        path: `/account/data/${category}/${itemId}`,
      });
    }
    store[category].splice(idx, 1);
  }
}
