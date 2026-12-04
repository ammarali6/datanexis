import { useEffect, useMemo, useState } from "react";
import { isDatanexisApiError } from "../../api/errors";
import type { DataService } from "../../api/service";
import type { IndicatorDefinition } from "../../api/types";
import { StatePanel } from "../../components/StatePanel";
import {
  DEFAULT_INDICATOR_SET,
  getIndicatorAdapter,
} from "../../indicators/registry";
import {
  type ActiveIndicatorConfig,
  type IndicatorCategory,
  buildDefaultParams,
  validateIndicatorParams,
} from "../../indicators/types";

type IndicatorsDialogProps = {
  open: boolean;
  onClose: () => void;
  service: DataService;
  activeIndicators: ActiveIndicatorConfig[];
  onApply: (next: ActiveIndicatorConfig[]) => void;
};

const CATEGORIES: Array<"All" | IndicatorCategory> = [
  "All",
  "Trend",
  "Momentum",
  "Volatility",
  "Volume",
];

function makeInstanceId(id: string, existing: ActiveIndicatorConfig[]): string {
  const used = new Set(existing.map((item) => item.instance_id));
  let idx = 1;
  while (used.has(`${id}-${idx}`)) {
    idx += 1;
  }
  return `${id}-${idx}`;
}

export function IndicatorsDialog({
  open,
  onClose,
  service,
  activeIndicators,
  onApply,
}: IndicatorsDialogProps) {
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryError, setRegistryError] = useState<unknown>(null);
  const [definitions, setDefinitions] = useState<IndicatorDefinition[]>([]);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<"All" | IndicatorCategory>("All");
  const [draft, setDraft] = useState<ActiveIndicatorConfig[]>(activeIndicators);
  const [editingInstanceId, setEditingInstanceId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    setDraft(activeIndicators.map((item) => ({ ...item, params: { ...item.params } })));
    setEditingInstanceId(null);

    let active = true;
    setRegistryLoading(true);
    setRegistryError(null);
    void service
      .getIndicators()
      .then((res) => {
        if (active) setDefinitions(res.indicators);
      })
      .catch((err: unknown) => {
        if (active) {
          setDefinitions([]);
          setRegistryError(err);
        }
      })
      .finally(() => {
        if (active) setRegistryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, service, activeIndicators]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const definitionById = useMemo(() => {
    const map = new Map<string, IndicatorDefinition>();
    for (const def of definitions) {
      map.set(def.id, def);
    }
    return map;
  }, [definitions]);

  const filteredDefinitions = useMemo(() => {
    const query = search.trim().toLowerCase();
    return definitions.filter((def) => {
      const adapter = getIndicatorAdapter(def.id);
      if (category !== "All" && adapter?.category !== category) {
        return false;
      }
      if (!query) return true;
      return (
        def.name.toLowerCase().includes(query) ||
        def.id.toLowerCase().includes(query) ||
        def.description.toLowerCase().includes(query)
      );
    });
  }, [definitions, search, category]);

  const validationErrors = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of draft) {
      const def = definitionById.get(item.id);
      if (!def) {
        if (definitions.length > 0) {
          map.set(
            item.instance_id,
            `Unsupported indicator "${item.id}" (not in server registry).`,
          );
        }
        continue;
      }
      const err = validateIndicatorParams(def, item.params);
      if (err) map.set(item.instance_id, err);
    }
    return map;
  }, [draft, definitionById, definitions.length]);

  if (!open) return null;

  const hasValidationErrors = validationErrors.size > 0;
  const isRegistryUnavailable = registryError !== null;

  function handleAdd(def: IndicatorDefinition) {
    const adapter = getIndicatorAdapter(def.id);
    const defaultPlacement =
      adapter?.defaultPlacement ?? def.outputs[0]?.placement ?? "overlay";
    const instanceId = makeInstanceId(def.id, draft);
    setDraft((prev) => [
      ...prev,
      {
        id: def.id,
        instance_id: instanceId,
        params: buildDefaultParams(def),
        visible: true,
        placement: defaultPlacement,
      },
    ]);
    setEditingInstanceId(instanceId);
  }

  function handleToggleVisible(instanceId: string) {
    setDraft((prev) =>
      prev.map((item) =>
        item.instance_id === instanceId
          ? { ...item, visible: !item.visible }
          : item,
      ),
    );
  }

  function handlePlacementChange(
    instanceId: string,
    placement: "overlay" | "pane",
  ) {
    setDraft((prev) =>
      prev.map((item) =>
        item.instance_id === instanceId ? { ...item, placement } : item,
      ),
    );
  }

  function handleParamChange(
    instanceId: string,
    paramId: string,
    value: number | string | boolean,
  ) {
    setDraft((prev) =>
      prev.map((item) =>
        item.instance_id === instanceId
          ? { ...item, params: { ...item.params, [paramId]: value } }
          : item,
      ),
    );
  }

  function handleRemove(instanceId: string) {
    setDraft((prev) => prev.filter((item) => item.instance_id !== instanceId));
    if (editingInstanceId === instanceId) {
      setEditingInstanceId(null);
    }
  }

  function handleResetDefaults() {
    setDraft(
      DEFAULT_INDICATOR_SET.map((item) => ({
        ...item,
        params: { ...item.params },
      })),
    );
    setEditingInstanceId(null);
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="indicators-dialog-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="indicators-dialog-title">Backend Indicators</h2>
            <p className="panel-meta">
              Registry schemas and series values come strictly from the backend
              (`GET /indicators`, `POST /indicators/series`).
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        </div>

        {registryLoading && (
          <StatePanel
            variant="loading"
            title="Loading server indicator registry"
            message="Fetching supported indicator definitions and parameter bounds..."
          />
        )}

        {!registryLoading && isRegistryUnavailable && (
          <StatePanel
            variant="error"
            title="Backend indicator registry unavailable"
            error={registryError}
            message={
              isDatanexisApiError(registryError) &&
              registryError.kind === "not-implemented"
                ? `${registryError.detail} Browser-side indicator formulas are disabled by specification; switch to explicit dev mock mode (VITE_USE_MOCKS=true) to test the registry UI until BR-1/BR-2 are built.`
                : undefined
            }
          />
        )}

        {!registryLoading && !isRegistryUnavailable && (
          <div className="indicators-dialog-body">
            <div className="indicators-catalog">
              <div className="catalog-filters">
                <input
                  type="search"
                  aria-label="Search indicators"
                  placeholder="Search indicators..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <div
                  className="category-pills"
                  role="group"
                  aria-label="Indicator categories"
                >
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={
                        category === cat ? "mini-btn active-pill" : "mini-btn"
                      }
                      aria-pressed={category === cat}
                      onClick={() => setCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <ul className="catalog-list">
                {filteredDefinitions.map((def) => {
                  const adapter = getIndicatorAdapter(def.id);
                  return (
                    <li key={def.id} className="catalog-item">
                      <div>
                        <strong>{def.name}</strong>{" "}
                        <span className="panel-meta">
                          ({adapter?.category ?? "Server"})
                        </span>
                        <p className="panel-meta">{def.description}</p>
                      </div>
                      <button
                        type="button"
                        className="mini-btn primary-btn"
                        onClick={() => handleAdd(def)}
                      >
                        Add
                      </button>
                    </li>
                  );
                })}
                {filteredDefinitions.length === 0 && (
                  <li className="panel-meta">
                    No server indicators match "{search}".
                  </li>
                )}
              </ul>
            </div>

            <div className="indicators-added">
              <div className="panel-header">
                <h3>Active set ({draft.length})</h3>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={handleResetDefaults}
                >
                  Reset defaults
                </button>
              </div>

              {draft.length === 0 && (
                <p className="panel-meta">
                  No indicators selected. Add one from the catalog on the left.
                </p>
              )}

              <ul className="added-list">
                {draft.map((item) => {
                  const def = definitionById.get(item.id);
                  const adapter = getIndicatorAdapter(item.id);
                  const err = validationErrors.get(item.instance_id);
                  const isEditing = editingInstanceId === item.instance_id;
                  const summary = adapter
                    ? adapter.formatSummary(item)
                    : `${item.id.toUpperCase()}`;

                  return (
                    <li key={item.instance_id} className="added-item">
                      <div className="added-item-top">
                        <div>
                          <strong>{summary}</strong>{" "}
                          <span className="panel-meta">
                            [{item.instance_id}] ·{" "}
                            {item.visible ? "Visible" : "Hidden"}
                          </span>
                        </div>
                        <div className="added-item-actions">
                          <select
                            aria-label={`Placement for ${item.instance_id}`}
                            value={item.placement}
                            onChange={(event) =>
                              handlePlacementChange(
                                item.instance_id,
                                event.target.value as "overlay" | "pane",
                              )
                            }
                          >
                            <option value="overlay">Overlay</option>
                            <option value="pane">Sub-pane</option>
                          </select>
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() =>
                              setEditingInstanceId(
                                isEditing ? null : item.instance_id,
                              )
                            }
                          >
                            {isEditing ? "Done" : "Configure"}
                          </button>
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() => handleToggleVisible(item.instance_id)}
                          >
                            {item.visible ? "Hide" : "Show"}
                          </button>
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() => handleRemove(item.instance_id)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      {isEditing && def && def.parameters.length > 0 && (
                        <div className="param-editor">
                          {def.parameters.map((param) => {
                            const val = item.params[param.id];
                            return (
                              <label key={param.id} className="param-field">
                                <span>
                                  {param.id}{" "}
                                  {param.min !== undefined &&
                                  param.max !== undefined
                                    ? `(${param.min}–${param.max})`
                                    : ""}
                                </span>
                                {param.type === "boolean" ? (
                                  <input
                                    type="checkbox"
                                    checked={Boolean(val)}
                                    onChange={(e) =>
                                      handleParamChange(
                                        item.instance_id,
                                        param.id,
                                        e.target.checked,
                                      )
                                    }
                                  />
                                ) : param.type === "enum" && param.options ? (
                                  <select
                                    value={String(val ?? param.default)}
                                    onChange={(e) =>
                                      handleParamChange(
                                        item.instance_id,
                                        param.id,
                                        e.target.value,
                                      )
                                    }
                                  >
                                    {param.options.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type="number"
                                    step={param.type === "integer" ? 1 : 0.1}
                                    value={
                                      typeof val === "number" &&
                                      Number.isFinite(val)
                                        ? val
                                        : ""
                                    }
                                    onChange={(e) => {
                                      const parsed =
                                        e.target.value === ""
                                          ? Number.NaN
                                          : Number(e.target.value);
                                      handleParamChange(
                                        item.instance_id,
                                        param.id,
                                        parsed,
                                      );
                                    }}
                                  />
                                )}
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {isEditing && def && def.parameters.length === 0 && (
                        <p className="panel-meta">
                          This indicator has no configurable parameters.
                        </p>
                      )}

                      {err && (
                        <p className="param-error" role="alert">
                          {err}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="panel-meta">
                Note: Per-user server saving of `indicator_sets` awaits backend
                BR-4 (`docs/frontend/BACKEND_REQUESTS.md`).
              </p>
            </div>
          </div>
        )}

        <div className="modal-footer">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={
              registryLoading || isRegistryUnavailable || hasValidationErrors
            }
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Apply indicators
          </button>
        </div>
      </div>
    </div>
  );
}
