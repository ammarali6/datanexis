import { describe, expect, it } from "vitest";
import { DatanexisApiError } from "../api/errors";
import { MockDataService } from "../mocks/mockClient";

describe("MockDataService deterministic scenarios", () => {
  it("returns explicit 404 missing-dataset for missing-5m scenario", async () => {
    const svc = new MockDataService("missing-5m");
    await expect(
      svc.getCandles({ symbol: "BTC/USDT", timeframe: "5m" }),
    ).rejects.toMatchObject({
      kind: "missing-dataset",
      status: 404,
    });
  });

  it("returns 500 backend-error on api-error scenario", async () => {
    const svc = new MockDataService("api-error");
    await expect(
      svc.getCandles({ symbol: "BTC/USDT", timeframe: "1h" }),
    ).rejects.toBeInstanceOf(DatanexisApiError);
  });

  it("enforces 1h timeframe for model predictions and 503 when artifacts missing", async () => {
    const validSvc = new MockDataService("model-validation");
    const pred = await validSvc.getModelPredict({
      symbol: "BTC/USDT",
      timeframe: "1h",
    });
    expect(pred.timeframe).toBe("1h");

    await expect(
      validSvc.getModelPredict({ symbol: "BTC/USDT", timeframe: "4h" }),
    ).rejects.toMatchObject({ kind: "validation", status: 422 });

    const missingSvc = new MockDataService("model-missing");
    await expect(
      missingSvc.getModelValidation({ symbol: "BTC/USDT" }),
    ).rejects.toMatchObject({ kind: "unavailable", status: 503 });
  });

  it("isolates saved drawings per mock user account", async () => {
    const svc = new MockDataService("authenticated-user");
    await svc.saveAccountData("drawings", "BTCUSDT-1h", {
      drawings: [{ id: "u1" }],
    });
    const userDrawings = await svc.listAccountData("drawings");
    expect(userDrawings.items).toHaveLength(1);

    svc.setScenario("admin");
    const adminDrawings = await svc.listAccountData("drawings");
    expect(adminDrawings.items).toHaveLength(0);
  });
});
