import type { DataService } from "./client";
import { LiveApiClient } from "./client";
import { isMockModeEnabled, type MockScenarioId } from "./../mocks/config";
import { MockDataService } from "../mocks/mockClient";
import type { SupabaseAccessTokenProvider } from "../lib/supabase";

export type { DataService };

export function createDataService(options: {
  accessTokenProvider: SupabaseAccessTokenProvider;
  initialScenario?: MockScenarioId;
}): DataService {
  if (isMockModeEnabled()) {
    return new MockDataService(options.initialScenario ?? "success");
  }
  return new LiveApiClient(options.accessTokenProvider);
}
