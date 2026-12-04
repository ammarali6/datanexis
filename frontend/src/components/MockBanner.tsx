import { MOCK_SCENARIOS, type MockScenarioId } from "../mocks/config";

type MockBannerProps = {
  scenario: MockScenarioId;
  onChangeScenario: (next: MockScenarioId) => void;
};

export function MockBanner({ scenario, onChangeScenario }: MockBannerProps) {
  const active = MOCK_SCENARIOS.find((item) => item.id === scenario);

  return (
    <aside
      className="mock-banner"
      role="region"
      aria-label="Development mock data controls"
    >
      <div className="mock-banner-left">
        <span className="mock-badge" data-testid="mock-data-badge">
          MOCK DATA
        </span>
        <span className="mock-banner-text">
          Development fixtures active ({active?.description ?? scenario})
        </span>
      </div>
      <label className="mock-scenario-select">
        <span>Scenario</span>
        <select
          aria-label="Mock scenario"
          value={scenario}
          onChange={(event) =>
            onChangeScenario(event.target.value as MockScenarioId)
          }
        >
          {MOCK_SCENARIOS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
    </aside>
  );
}
