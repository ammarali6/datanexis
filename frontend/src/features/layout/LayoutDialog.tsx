import { useEffect, useState } from "react";
import { createDefaultLayout, type WidgetLayoutItem } from "../../widgets/layout";
import type { WidgetDescriptor } from "../../widgets/types";

type LayoutDialogProps = {
  open: boolean;
  onClose: () => void;
  descriptors: WidgetDescriptor[];
  layoutItems: WidgetLayoutItem[];
  ignoredUnknownIds: string[];
  signedIn: boolean;
  onApply: (nextItems: WidgetLayoutItem[], saveToProfile: boolean) => void;
};

export function LayoutDialog({
  open,
  onClose,
  descriptors,
  layoutItems,
  ignoredUnknownIds,
  signedIn,
  onApply,
}: LayoutDialogProps) {
  const [draft, setDraft] = useState<WidgetLayoutItem[]>(layoutItems);
  const byId = new Map(descriptors.map((d) => [d.id, d]));

  useEffect(() => {
    if (!open) return;
    setDraft(layoutItems.map((i) => ({ ...i })));
  }, [open, layoutItems]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    const next = [...draft];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    setDraft(next);
  }

  function toggleVisible(id: string) {
    setDraft((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, visible: !item.visible } : item,
      ),
    );
  }

  function setHeight(id: string, heightPx: number) {
    setDraft((prev) =>
      prev.map((item) => (item.id === id ? { ...item, heightPx } : item)),
    );
  }

  function handleReset() {
    setDraft(createDefaultLayout(descriptors).items);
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
        aria-labelledby="layout-dialog-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="layout-dialog-title">Workspace Layout &amp; Widgets</h2>
            <p className="panel-meta">
              Add, hide, reorder, or resize auto-discovered widgets. Saved per
              user via `/account/data/layouts/default`.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close layout dialog">
            Close
          </button>
        </div>

        {ignoredUnknownIds.length > 0 && (
          <div className="notice-banner" role="status">
            Safely ignored unknown saved widget IDs:{" "}
            <code>{ignoredUnknownIds.join(", ")}</code>
          </div>
        )}

        <ul className="added-list">
          {draft.map((item, idx) => {
            const desc = byId.get(item.id);
            if (!desc) return null;
            const minH = desc.minHeightPx ?? 240;
            const maxH = desc.maxHeightPx ?? 860;
            const currentH = item.heightPx ?? desc.defaultHeightPx;

            return (
              <li key={item.id} className="added-item">
                <div className="added-item-top">
                  <div>
                    <strong>{desc.title}</strong>{" "}
                    <span className="panel-meta">
                      [{desc.id}] · {desc.defaultSlot} ·{" "}
                      {item.visible ? "Visible" : "Hidden"}
                    </span>
                    <div className="panel-meta">{desc.description}</div>
                  </div>
                  <div className="added-item-actions">
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={idx === 0}
                      aria-label={`Move ${desc.title} up`}
                      onClick={() => moveItem(idx, -1)}
                    >
                      ↑ Up
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={idx === draft.length - 1}
                      aria-label={`Move ${desc.title} down`}
                      onClick={() => moveItem(idx, 1)}
                    >
                      ↓ Down
                    </button>
                    <button
                      type="button"
                      className={
                        item.visible ? "mini-btn active-pill" : "mini-btn"
                      }
                      aria-pressed={item.visible}
                      onClick={() => toggleVisible(item.id)}
                    >
                      {item.visible ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                {currentH !== undefined && (
                  <label className="compact-field">
                    <span>Height ({currentH}px)</span>
                    <input
                      type="range"
                      min={minH}
                      max={maxH}
                      step={20}
                      value={currentH}
                      onChange={(e) =>
                        setHeight(item.id, Number(e.target.value))
                      }
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>

        <div className="modal-footer">
          <div className="added-item-actions">
            <button type="button" onClick={handleReset}>
              Reset to default
            </button>
            <span className="panel-meta">
              {signedIn
                ? "Saving stores layout to your account profile."
                : "Signed out: changes apply locally until you sign in."}
            </span>
          </div>
          <div className="added-item-actions">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draft, false);
                onClose();
              }}
            >
              Apply locally
            </button>
            <button
              type="button"
              className="primary-btn"
              disabled={!signedIn}
              onClick={() => {
                onApply(draft, true);
                onClose();
              }}
            >
              Save layout
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
