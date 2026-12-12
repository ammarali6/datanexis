import {
  computePositionGeometryFromPoints,
  formatAnchorPrice,
  formatPositionGeometrySummary,
  formatRewardToRisk,
  formatSignedDelta,
  isPositionDrawingTool,
} from "../../drawings/geometry";
import {
  DRAWING_SWATCHES,
  DRAWING_TOOLS,
  MAX_DRAWING_IMPORT_BYTES,
  drawingToolLabel,
  validateDrawingsPayload,
  type ActiveDrawingTool,
  type DrawingLineStyle,
  type DrawingRecord,
} from "../../drawings/types";

type DrawingPanelProps = {
  symbol: string;
  timeframe: string;
  activeTool: ActiveDrawingTool;
  onSelectTool: (tool: ActiveDrawingTool) => void;
  magnet: boolean;
  onToggleMagnet: () => void;
  drawings: DrawingRecord[];
  selectedId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onUpdateDrawing: (id: string, patch: Partial<DrawingRecord>) => void;
  onDeleteDrawing: (id: string) => void;
  onClearUnlocked: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  signedIn: boolean;
  saveStatus: string;
  saveBusy: boolean;
  onSaveToProfile: () => void;
  onImportDrawings: (drawings: DrawingRecord[]) => void;
  importError: string;
  onSetImportError: (msg: string) => void;
};

export function DrawingPanel({
  symbol,
  timeframe,
  activeTool,
  onSelectTool,
  magnet,
  onToggleMagnet,
  drawings,
  selectedId,
  onSelectDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onClearUnlocked,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  signedIn,
  saveStatus,
  saveBusy,
  onSaveToProfile,
  onImportDrawings,
  importError,
  onSetImportError,
}: DrawingPanelProps) {
  const selected = drawings.find((d) => d.id === selectedId) ?? null;
  const selectedPositionGeometry = selected
    ? computePositionGeometryFromPoints(selected.tool, selected.points)
    : null;
  const activeToolMeta = DRAWING_TOOLS.find((t) => t.id === activeTool);

  function updatePositionAnchorPrice(
    drawing: DrawingRecord,
    anchorIndex: 0 | 1 | 2,
    rawValue: string,
  ) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const nextPoints = drawing.points.map((pt, idx) =>
      idx === anchorIndex ? { ...pt, value: parsed } : pt,
    );
    onUpdateDrawing(drawing.id, { points: nextPoints });
  }

  function handleExportJson() {
    onSetImportError("");
    const payload = JSON.stringify(
      {
        schema_version: "1",
        symbol,
        timeframe,
        drawings,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `datanexis-drawings-${symbol.replace("/", "")}-${timeframe}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportFile(file: File | undefined) {
    onSetImportError("");
    if (!file) return;
    if (file.size > MAX_DRAWING_IMPORT_BYTES) {
      onSetImportError(
        `File exceeds maximum allowed size (${Math.round(MAX_DRAWING_IMPORT_BYTES / 1024)} KiB).`,
      );
      return;
    }
    try {
      const text = await file.text();
      if (new Blob([text]).size > MAX_DRAWING_IMPORT_BYTES) {
        onSetImportError("Drawing import exceeds size limit.");
        return;
      }
      const parsedJson: unknown = JSON.parse(text);
      const validation = validateDrawingsPayload(parsedJson);
      if (!validation.ok) {
        onSetImportError(validation.error);
        return;
      }
      onImportDrawings(validation.drawings);
    } catch {
      onSetImportError("Could not parse drawing JSON file.");
    }
  }

  return (
    <section className="drawing-workspace" aria-label="Drawing tools and annotations">
      <div className="drawing-toolbar-row" role="toolbar" aria-label="Drawing tools">
        {DRAWING_TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className={
              activeTool === tool.id ? "mini-btn active-pill" : "mini-btn"
            }
            aria-pressed={activeTool === tool.id}
            title={`${tool.label} — ${tool.hint}`}
            onClick={() => onSelectTool(tool.id)}
          >
            {tool.shortLabel}
          </button>
        ))}

        <button
          type="button"
          className={magnet ? "mini-btn active-pill" : "mini-btn"}
          aria-pressed={magnet}
          title="Snap drawing points to candle OHLC"
          onClick={onToggleMagnet}
        >
          MAGNET
        </button>

        <span className="toolbar-divider" aria-hidden="true" />

        <button
          type="button"
          className="mini-btn"
          disabled={!canUndo}
          onClick={onUndo}
        >
          Undo
        </button>
        <button
          type="button"
          className="mini-btn"
          disabled={!canRedo}
          onClick={onRedo}
        >
          Redo
        </button>

        <button
          type="button"
          className="mini-btn primary-btn"
          disabled={!signedIn || saveBusy}
          title={
            signedIn
              ? "Save drawings for this market and timeframe to your profile"
              : "Sign in on Account tab to persist drawings"
          }
          onClick={onSaveToProfile}
        >
          {saveBusy ? "Saving..." : "Save drawings"}
        </button>

        <button type="button" className="mini-btn" onClick={handleExportJson}>
          Export JSON
        </button>

        <label className="file-button mini-btn">
          Import JSON
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only-input"
            onChange={(event) => {
              void handleImportFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>

        <button
          type="button"
          className="mini-btn"
          disabled={drawings.every((d) => d.locked)}
          onClick={onClearUnlocked}
        >
          Clear unlocked
        </button>
      </div>

      <div className="drawing-status-row">
        <span className="panel-meta">
          {activeTool !== "cursor"
            ? `Active tool: ${activeToolMeta?.label} (${activeToolMeta?.hint})`
            : `Drawings (${drawings.length}) · Annotations only, never trading orders.`}
        </span>
        <span className="panel-meta">
          {signedIn
            ? saveStatus || `Profile key: ${symbol.replace("/", "")}-${timeframe}`
            : "Signed out: drawings are session-only until you sign in."}
        </span>
      </div>

      {importError && (
        <p className="param-error" role="alert">
          {importError}
        </p>
      )}

      {selected && (
        <div
          className="drawing-inspector"
          role="region"
          aria-label="Selected drawing properties"
        >
          <div className="drawing-inspector-header">
            <strong>
              Selected: {drawingToolLabel(selected.tool)} ({selected.id.slice(0, 8)})
            </strong>
            <div className="added-item-actions">
              <button
                type="button"
                className="mini-btn"
                onClick={() =>
                  onUpdateDrawing(selected.id, { visible: !selected.visible })
                }
              >
                {selected.visible ? "Hide" : "Show"}
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() =>
                  onUpdateDrawing(selected.id, { locked: !selected.locked })
                }
              >
                {selected.locked ? "Unlock" : "Lock"}
              </button>
              <button
                type="button"
                className="mini-btn"
                disabled={selected.locked}
                onClick={() => onDeleteDrawing(selected.id)}
              >
                Delete
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => onSelectDrawing(null)}
              >
                Deselect
              </button>
            </div>
          </div>

          <div className="drawing-inspector-fields">
            <div className="swatch-row" role="group" aria-label="Drawing color">
              <span>Color</span>
              {DRAWING_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={
                    selected.color === swatch
                      ? "swatch-btn active"
                      : "swatch-btn"
                  }
                  style={{ backgroundColor: swatch }}
                  aria-label={`Color ${swatch}`}
                  disabled={selected.locked}
                  onClick={() =>
                    onUpdateDrawing(selected.id, { color: swatch })
                  }
                />
              ))}
              <input
                type="color"
                aria-label="Custom drawing color"
                value={selected.color}
                disabled={selected.locked}
                onChange={(e) =>
                  onUpdateDrawing(selected.id, { color: e.target.value })
                }
              />
            </div>

            <label className="compact-field">
              <span>Width</span>
              <input
                type="number"
                min={1}
                max={8}
                disabled={selected.locked}
                value={selected.lineWidth}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 1 && n <= 8) {
                    onUpdateDrawing(selected.id, { lineWidth: Math.round(n) });
                  }
                }}
              />
            </label>

            <label className="compact-field">
              <span>Style</span>
              <select
                aria-label="Line style"
                disabled={selected.locked}
                value={selected.lineStyle}
                onChange={(e) =>
                  onUpdateDrawing(selected.id, {
                    lineStyle: e.target.value as DrawingLineStyle,
                  })
                }
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
              </select>
            </label>

            {selected.tool === "simpleAnnotation" && (
              <label className="compact-field">
                <span>Note text</span>
                <input
                  type="text"
                  maxLength={500}
                  disabled={selected.locked}
                  value={selected.text ?? "Note"}
                  onChange={(e) =>
                    onUpdateDrawing(selected.id, { text: e.target.value })
                  }
                />
              </label>
            )}
          </div>

          {isPositionDrawingTool(selected.tool) && (
            <div
              className="position-geometry-summary"
              aria-label="Position annotation geometry"
            >
              <p className="panel-meta">
                Geometry-only annotation: entry/stop/target price anchors,
                distances, and reward-to-risk ratio only. No orders, quantities,
                position sizing, or trading advice.
              </p>

              <div className="research-filter-row">
                <label className="compact-field">
                  <span>Entry anchor</span>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    disabled={selected.locked}
                    value={selected.points[0]?.value ?? ""}
                    onChange={(e) =>
                      updatePositionAnchorPrice(selected, 0, e.target.value)
                    }
                    className="compact-num-input"
                  />
                </label>
                <label className="compact-field">
                  <span>Stop anchor</span>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    disabled={selected.locked}
                    value={selected.points[1]?.value ?? ""}
                    onChange={(e) =>
                      updatePositionAnchorPrice(selected, 1, e.target.value)
                    }
                    className="compact-num-input"
                  />
                </label>
                <label className="compact-field">
                  <span>Target anchor</span>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    disabled={selected.locked}
                    value={selected.points[2]?.value ?? ""}
                    onChange={(e) =>
                      updatePositionAnchorPrice(selected, 2, e.target.value)
                    }
                    className="compact-num-input"
                  />
                </label>
              </div>

              {selectedPositionGeometry && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card">
                      <span>Target Distance</span>
                      <strong>
                        {formatSignedDelta(
                          selectedPositionGeometry.target -
                            selectedPositionGeometry.entry,
                        )}{" "}
                        (
                        {selectedPositionGeometry.targetDistancePct !== null
                          ? `${selectedPositionGeometry.targetDistancePct >= 0 ? "+" : ""}${selectedPositionGeometry.targetDistancePct.toFixed(2)}%`
                          : "—"}
                        )
                      </strong>
                    </div>
                    <div className="metric-card">
                      <span>Stop Distance</span>
                      <strong>
                        {formatSignedDelta(
                          selectedPositionGeometry.stop -
                            selectedPositionGeometry.entry,
                        )}{" "}
                        (
                        {selectedPositionGeometry.stopDistancePct !== null
                          ? `${selectedPositionGeometry.stopDistancePct >= 0 ? "-" : "+"}${Math.abs(selectedPositionGeometry.stopDistancePct).toFixed(2)}%`
                          : "—"}
                        )
                      </strong>
                    </div>
                    <div className="metric-card">
                      <span>Reward-to-Risk (R:R)</span>
                      <strong>
                        {formatRewardToRisk(
                          selectedPositionGeometry.rewardToRiskRatio,
                        )}
                      </strong>
                    </div>
                  </div>
                  {selectedPositionGeometry.validationNote && (
                    <p className="param-error" role="status">
                      {selectedPositionGeometry.validationNote}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {drawings.length > 0 && (
        <ul className="drawing-list-grid" aria-label="Saved drawings list">
          {drawings.map((drawing) => {
            const posGeo = computePositionGeometryFromPoints(
              drawing.tool,
              drawing.points,
            );
            return (
              <li
                key={drawing.id}
                className={
                  drawing.id === selectedId
                    ? "drawing-row-card is-selected"
                    : "drawing-row-card"
                }
              >
                <button
                  type="button"
                  className="drawing-select-btn"
                  onClick={() => onSelectDrawing(drawing.id)}
                >
                  <span
                    className="color-dot"
                    style={{ backgroundColor: drawing.color }}
                    aria-hidden="true"
                  />
                  <span>
                    {drawingToolLabel(drawing.tool)}
                    {drawing.tool === "simpleAnnotation" && drawing.text
                      ? `: "${drawing.text}"`
                      : posGeo
                        ? ` · ${formatPositionGeometrySummary(posGeo)}`
                        : drawing.points[0]?.value !== undefined
                          ? ` · ${formatAnchorPrice(drawing.points[0].value)}`
                          : ""}
                  </span>
                  <span className="panel-meta">
                    {drawing.locked ? "Locked" : "Unlocked"} ·{" "}
                    {drawing.visible ? "Shown" : "Hidden"}
                  </span>
                </button>
                <div className="added-item-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() =>
                      onUpdateDrawing(drawing.id, { visible: !drawing.visible })
                    }
                  >
                    {drawing.visible ? "Hide" : "Show"}
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() =>
                      onUpdateDrawing(drawing.id, { locked: !drawing.locked })
                    }
                  >
                    {drawing.locked ? "Unlock" : "Lock"}
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={drawing.locked}
                    onClick={() => onDeleteDrawing(drawing.id)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
