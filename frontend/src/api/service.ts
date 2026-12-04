import type { DataService } from "./client";
import { LiveApiClient, readStoredTokens } from "./client";
import { isMockModeEnabled, type MockScenarioId } from "./../mocks/config";
import { MockDataService } from "../mocks/mockClient";
import type { AuthTokens } from "./types";

export type { DataService };

export function createDataService(options: {
  onTokensChanged: (tokens: AuthTokens | null) => void;
  initialScenario?: MockScenarioId;
}): DataService {
  if (isMockModeEnabled()) {
    return new MockDataService(options.initialScenario ?? "success");
  }
  return new LiveApiClient(readStoredTokens(), options.onTokensChanged);
}
