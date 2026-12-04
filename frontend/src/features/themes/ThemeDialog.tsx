import { useEffect, useState } from "react";
import {
  DEFAULT_CANDLE_PRESET_ID,
  DEFAULT_CANVAS_THEME_ID,
  getCandlePreset,
  getCanvasTheme,
  listCandlePresets,
  listCanvasThemes,
} from "../../themes/registry";
import { resolveCandleColors } from "../../themes/types";

type ThemeDialogProps = {
  open: boolean;
  canvasThemeId: string;
  candlePresetId: string;
  onPreviewChange: (canvasId: string, candleId: string) => void;
  onApply: (canvasId: string, candleId: string) => void;
  onClose: () => void;
  signedIn: boolean;
};

export function ThemeDialog({
  open,
  canvasThemeId,
  candlePresetId,
  onPreviewChange,
  onApply,
  onClose,
  signedIn,
}: ThemeDialogProps) {
  const [draftCanvas, setDraftCanvas] = useState(canvasThemeId);
  const [draftCandle, setDraftCandle] = useState(candlePresetId);

  const canvasThemes = listCanvasThemes();
  const candlePresets = listCandlePresets();

  useEffect(() => {
    if (!open) return;
    setDraftCanvas(canvasThemeId);
    setDraftCandle(candlePresetId);
  }, [open, canvasThemeId, candlePresetId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onPreviewChange(canvasThemeId, candlePresetId);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, canvasThemeId, candlePresetId, onPreviewChange, onClose]);

  if (!open) return null;

  const activeCanvas = getCanvasTheme(draftCanvas);
  const activeCandle = getCandlePreset(draftCandle);
  const resolvedColors = resolveCandleColors(
    activeCandle,
    activeCanvas.colorScheme,
  );

  function selectCanvas(id: string) {
    setDraftCanvas(id);
    onPreviewChange(id, draftCandle);
  }

  function selectCandle(id: string) {
    setDraftCandle(id);
    onPreviewChange(draftCanvas, id);
  }

  function handleReset() {
    setDraftCanvas(DEFAULT_CANVAS_THEME_ID);
    setDraftCandle(DEFAULT_CANDLE_PRESET_ID);
    onPreviewChange(DEFAULT_CANVAS_THEME_ID, DEFAULT_CANDLE_PRESET_ID);
  }

  function handleCancel() {
    onPreviewChange(canvasThemeId, candlePresetId);
    onClose();
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleCancel();
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="theme-dialog-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="theme-dialog-title">Canvas &amp; Candle Themes</h2>
            <p className="panel-meta">
              Preview combinations live across the workspace and chart. Up/down
              candles use hollow vs solid fill in addition to color.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close theme dialog"
          >
            Close
          </button>
        </div>

        <div className="indicators-dialog-body">
          <div className="indicators-catalog">
            <h3>Canvas presets ({canvasThemes.length})</h3>
            <div className="theme-grid" role="radiogroup" aria-label="Canvas preset">
              {canvasThemes.map((item) => {
                const selected = item.id === draftCanvas;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={
                      selected ? "theme-option-card is-selected" : "theme-option-card"
                    }
                    onClick={() => selectCanvas(item.id)}
                  >
                    <span
                      className="theme-swatch-preview"
                      style={{
                        background: item.tokens["--canvas"],
                        borderColor: item.tokens["--accent"],
                        color: item.tokens["--text"],
                      }}
                    >
                      Aa
                    </span>
                    <div>
                      <strong>{item.name}</strong>
                      <div className="panel-meta">{item.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="indicators-added">
            <h3>Candle presets ({candlePresets.length})</h3>
            <div className="theme-grid" role="radiogroup" aria-label="Candle preset">
              {candlePresets.map((item) => {
                const selected = item.id === draftCandle;
                const colors = resolveCandleColors(
                  item,
                  activeCanvas.colorScheme,
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={
                      selected ? "theme-option-card is-selected" : "theme-option-card"
                    }
                    onClick={() => selectCandle(item.id)}
                  >
                    <svg
                      width="36"
                      height="32"
                      viewBox="0 0 36 32"
                      aria-hidden="true"
                    >
                      <line
                        x1="10"
                        y1="3"
                        x2="10"
                        y2="29"
                        stroke={colors.upWickColor}
                        strokeWidth="1.5"
                      />
                      <rect
                        x="6"
                        y="8"
                        width="8"
                        height="14"
                        fill={activeCanvas.tokens["--canvas"]}
                        stroke={colors.upBorderColor}
                        strokeWidth="2"
                      />
                      <line
                        x1="25"
                        y1="3"
                        x2="25"
                        y2="29"
                        stroke={colors.downWickColor}
                        strokeWidth="1.5"
                      />
                      <rect
                        x="21"
                        y="10"
                        width="8"
                        height="13"
                        fill={colors.downColor}
                        stroke={colors.downBorderColor}
                        strokeWidth="1.5"
                      />
                    </svg>
                    <div>
                      <strong>{item.name}</strong>
                      <div className="panel-meta">{item.directionCue}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="theme-accessibility-card">
              <strong>Active preview check</strong>
              <p className="panel-meta">
                {activeCanvas.name} ({activeCanvas.colorScheme}) ·{" "}
                {activeCandle.name} · {activeCandle.directionCue}
              </p>
              <div className="theme-preview-chips">
                <span
                  className="mini-btn"
                  style={{
                    borderColor: resolvedColors.upBorderColor,
                    color: resolvedColors.upColor,
                  }}
                >
                  ▲ Bullish (hollow)
                </span>
                <span
                  className="mini-btn"
                  style={{
                    background: resolvedColors.downColor,
                    borderColor: resolvedColors.downBorderColor,
                    color: "#ffffff",
                  }}
                >
                  ▼ Bearish (solid)
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <div className="added-item-actions">
            <button type="button" onClick={handleReset}>
              Reset to default
            </button>
            <span className="panel-meta">
              {signedIn
                ? "Applies and saves to your account preferences."
                : "Sign in on Account tab to persist theme across sessions."}
            </span>
          </div>
          <div className="added-item-actions">
            <button type="button" onClick={handleCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                onApply(draftCanvas, draftCandle);
                onClose();
              }}
            >
              Apply theme
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
