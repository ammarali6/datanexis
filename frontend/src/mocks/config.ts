export type MockScenarioId =
  | "success"
  | "missing-5m"
  | "api-error"
  | "expired-session"
  | "no-account"
  | "authenticated-user"
  | "admin"
  | "model-missing"
  | "model-validation";

export type MockScenarioDescriptor = {
  id: MockScenarioId;
  label: string;
  description: string;
};

export const MOCK_SCENARIOS: MockScenarioDescriptor[] = [
  {
    id: "success",
    label: "Dashboard success",
    description: "Synthetic BTC/ETH closed candles, evidence, zones, analogs, and indicators.",
  },
  {
    id: "missing-5m",
    label: "Missing 5m history (404)",
    description: "Simulates absent local 5m parquet partition returning explicit 404.",
  },
  {
    id: "api-error",
    label: "API error (500)",
    description: "Simulates an explicit backend 500 error without silent fallback.",
  },
  {
    id: "expired-session",
    label: "Expired session (401)",
    description: "Simulates expired bearer session requiring fresh sign-in.",
  },
  {
    id: "no-account",
    label: "Signed out / no account",
    description: "Simulates unauthenticated session with bootstrap/login forms.",
  },
  {
    id: "authenticated-user",
    label: "Signed-in user",
    description: "Simulates owner-scoped workspace for fictional user demo_researcher.",
  },
  {
    id: "admin",
    label: "Signed-in admin",
    description: "Simulates admin workspace for fictional admin demo_admin.",
  },
  {
    id: "model-missing",
    label: "Model artifacts missing (503)",
    description: "Simulates 503 Service Unavailable when local model artifacts are absent.",
  },
  {
    id: "model-validation",
    label: "Model validation success",
    description: "Simulates validation-only metrics and 1h model prediction.",
  },
];

export function isMockModeEnabled(): boolean {
  if (import.meta.env.PROD) {
    return false;
  }
  return import.meta.env.VITE_USE_MOCKS === "true";
}
