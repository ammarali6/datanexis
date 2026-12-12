import {
  formatTimeframeBounds,
  getMissingTimeframes,
  getSymbolAvailability,
  getTimeframeAvailability,
} from "../api/availability";
import { KlineChartCanvas } from "../chart/KlineChartCanvas";
import { TradingViewAdvancedChart } from "../chart/TradingViewAdvancedChart";
import { StatePanel } from "../components/StatePanel";
import { DrawingPanel } from "../features/drawings/DrawingPanel";
import { getIndicatorAdapter } from "../indicators/registry";
import { type KeyboardEvent, useRef, useState } from "react";
import type { WidgetDescriptor, WidgetRenderContext } from "./types";

function DatanexisChart({
  symbol,
  timeframe,
  symbolsAvailability,
  onSelectTimeframe,
  mockEnabled,
  candles,
  candlesLoading,
  candlesError,
  candlesAsOfUtc,
  onRetryMarket,
  liveBar,
  liveActive,
  activeIndicators,
  indicatorSeries,
  indicatorLoading,
  indicatorError,
  onRetryIndicators,
  activeDrawingTool,
  onSelectDrawingTool,
  magnetEnabled,
  onToggleMagnet,
  activeDrawings,
  selectedDrawingId,
  onSelectDrawing,
  onDrawingCreated,
  onDrawingMoved,
  onUpdateDrawing,
  onDeleteDrawing,
  onClearUnlockedDrawings,
  canUndoDrawing,
  canRedoDrawing,
  onUndoDrawing,
  onRedoDrawing,
  signedIn,
  drawingSaveStatus,
  drawingSaveBusy,
  onSaveDrawings,
  onImportDrawings,
  drawingImportError,
  onSetDrawingImportError,
  canvasTheme,
  candlePreset,
  evidence,
  showZonesOnChart,
  heightPx,
}: WidgetRenderContext) {
  const symAvail = getSymbolAvailability(symbolsAvailability, symbol);
  const tfAvail = getTimeframeAvailability(symbolsAvailability, symbol, timeframe);
  const missingTfs = getMissingTimeframes(symbolsAvailability, symbol);
  const fallbackAvailableTf = symAvail?.available_timeframes.includes("1h")
    ? "1h"
    : symAvail?.available_timeframes[0] ?? (timeframe === "5m" ? "1h" : null);
  const showSwitchFallback =
    fallbackAvailableTf !== null &&
    fallbackAvailableTf !== timeframe &&
    (timeframe === "5m" || (tfAvail !== null && !tfAvail.available));

  return (
    <div className="evidence-panel-body">
      <div className="panel-meta">
        Closed As-of (UTC): {candlesAsOfUtc} ·{" "}
        {candles.length > 0 ? `${candles.length} bars` : "0 bars"}
      </div>

      {symbolsAvailability && (
        <div
          className="provenance-strip"
          aria-label="Installed local history availability"
          data-testid="symbols-availability-strip"
        >
          <span>
            Installed ({symbol}):{" "}
            {symAvail && symAvail.available_timeframes.length > 0
              ? symAvail.available_timeframes.join(", ")
              : "None"}
          </span>
          {missingTfs.length > 0 && (
            <span>Configured without local history: {missingTfs.join(", ")}</span>
          )}
          <span>
            {timeframe} closed bounds (UTC): {formatTimeframeBounds(tfAvail)}
          </span>
          <span>Validation cutoff (UTC): {symbolsAvailability.history_cutoff}</span>
          <span>
            Dataset: {symbolsAvailability.dataset_version ?? "unavailable"}
          </span>
        </div>
      )}

      {candlesLoading && (
        <StatePanel
          variant="loading"
          title="Loading closed historical candles"
          message={`Fetching ${symbol} ${timeframe} closed bars from ${mockEnabled ? "development mock fixtures" : "FastAPI backend"}...`}
        />
      )}

      {!candlesLoading && candlesError !== null && (
        <StatePanel
          variant="error"
          title={`Unable to load ${symbol} (${timeframe})`}
          error={candlesError}
          onRetry={onRetryMarket}
          actionLabel={
            showSwitchFallback && fallbackAvailableTf
              ? `Switch to ${fallbackAvailableTf}`
              : undefined
          }
          onAction={
            showSwitchFallback && fallbackAvailableTf
              ? () => onSelectTimeframe(fallbackAvailableTf)
              : undefined
          }
        />
      )}

      {!candlesLoading && candlesError === null && candles.length === 0 && (
        <StatePanel
          variant="empty"
          title="No closed candles available"
          message={`The API returned 0 closed candles for ${symbol} (${timeframe}).`}
        />
      )}

      {!candlesLoading && candlesError === null && candles.length > 0 && (
        <>
          <div
            className="indicator-strip"
            aria-label="Active backend indicators"
          >
            {activeIndicators.map((ind) => {
              const adapter = getIndicatorAdapter(ind.id);
              return (
                <span
                  key={ind.instance_id}
                  className={`indicator-chip ${ind.visible ? "" : "is-hidden"}`}
                >
                  {adapter ? adapter.formatSummary(ind) : ind.id} ·{" "}
                  {ind.placement}
                  {!ind.visible ? " (hidden)" : ""}
                </span>
              );
            })}
            {indicatorLoading && (
              <span className="panel-meta">
                Loading backend indicator series...
              </span>
            )}
            {!indicatorLoading && indicatorSeries && (
              <span className="panel-meta">
                Indicators as-of (UTC): {indicatorSeries.as_of} · Dataset:{" "}
                {indicatorSeries.dataset_version}
              </span>
            )}
          </div>

          {!indicatorLoading &&
            indicatorSeries &&
            candlesAsOfUtc !== "—" &&
            Date.parse(indicatorSeries.as_of) !== Date.parse(candlesAsOfUtc) && (
              <p className="panel-meta">
                Note: indicator series reflect closed-candle cutoff{" "}
                {indicatorSeries.as_of} UTC (candles as-of {candlesAsOfUtc} UTC).
              </p>
            )}

          {indicatorError !== null && (
            <StatePanel
              variant="error"
              title="Backend indicator series unavailable"
              error={indicatorError}
              onRetry={onRetryIndicators}
            />
          )}

          <KlineChartCanvas
            symbol={symbol}
            timeframe={timeframe}
            candles={candles}
            liveBar={liveBar}
            liveActive={liveActive}
            asOfUtc={candlesAsOfUtc}
            activeIndicators={activeIndicators}
            indicatorSeries={indicatorSeries}
            activeTool={activeDrawingTool}
            onCancelDrawingTool={() => onSelectDrawingTool("cursor")}
            magnet={magnetEnabled}
            drawings={activeDrawings}
            onDrawingCreated={onDrawingCreated}
            onDrawingMoved={onDrawingMoved}
            onSelectDrawing={onSelectDrawing}
            canvasTheme={canvasTheme}
            candlePreset={candlePreset}
            zones={evidence?.zones ?? []}
            showZones={showZonesOnChart}
            canvasHeightPx={heightPx}
          />

          <DrawingPanel
            symbol={symbol}
            timeframe={timeframe}
            activeTool={activeDrawingTool}
            onSelectTool={onSelectDrawingTool}
            magnet={magnetEnabled}
            onToggleMagnet={onToggleMagnet}
            drawings={activeDrawings}
            selectedId={selectedDrawingId}
            onSelectDrawing={onSelectDrawing}
            onUpdateDrawing={onUpdateDrawing}
            onDeleteDrawing={onDeleteDrawing}
            onClearUnlocked={onClearUnlockedDrawings}
            canUndo={canUndoDrawing}
            canRedo={canRedoDrawing}
            onUndo={onUndoDrawing}
            onRedo={onRedoDrawing}
            signedIn={signedIn}
            saveStatus={drawingSaveStatus}
            saveBusy={drawingSaveBusy}
            onSaveToProfile={onSaveDrawings}
            onImportDrawings={onImportDrawings}
            importError={drawingImportError}
            onSetImportError={onSetDrawingImportError}
          />
        </>
      )}
    </div>
  );
}

function PriceChartWidget(props: WidgetRenderContext) {
  const [activeChartTab, setActiveChartTab] = useState<
    "datanexis" | "tradingview"
  >("datanexis");
  const datanexisTabRef = useRef<HTMLButtonElement | null>(null);
  const tradingViewTabRef = useRef<HTMLButtonElement | null>(null);

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next =
        activeChartTab === "datanexis" ? "tradingview" : "datanexis";
      setActiveChartTab(next);
      if (next === "datanexis") {
        datanexisTabRef.current?.focus();
      } else {
        tradingViewTabRef.current?.focus();
      }
    }
  }

  return (
    <div className="evidence-panel-body">
      <div
        className="chart-tabs"
        role="tablist"
        aria-label="Chart source"
        onKeyDown={handleTabKeyDown}
      >
        <button
          ref={datanexisTabRef}
          type="button"
          role="tab"
          id="datanexis-chart-tab"
          tabIndex={activeChartTab === "datanexis" ? 0 : -1}
          aria-selected={activeChartTab === "datanexis"}
          aria-controls="datanexis-chart-panel"
          className={activeChartTab === "datanexis" ? "active" : ""}
          onClick={() => setActiveChartTab("datanexis")}
        >
          Datanexis chart
        </button>
        <button
          ref={tradingViewTabRef}
          type="button"
          role="tab"
          id="tradingview-chart-tab"
          tabIndex={activeChartTab === "tradingview" ? 0 : -1}
          aria-selected={activeChartTab === "tradingview"}
          aria-controls="tradingview-chart-panel"
          className={activeChartTab === "tradingview" ? "active" : ""}
          onClick={() => setActiveChartTab("tradingview")}
        >
          Full TradingView chart
        </button>
      </div>

      {activeChartTab === "datanexis" && (
        <div
          role="tabpanel"
          id="datanexis-chart-panel"
          aria-labelledby="datanexis-chart-tab"
        >
          <DatanexisChart {...props} />
        </div>
      )}

      {activeChartTab === "tradingview" && (
        <div
          role="tabpanel"
          id="tradingview-chart-panel"
          aria-labelledby="tradingview-chart-tab"
        >
          <TradingViewAdvancedChart
            symbol={props.symbol}
            timeframe={props.timeframe}
            canvasTheme={props.canvasTheme}
            heightPx={props.heightPx}
          />
        </div>
      )}
    </div>
  );
}

export const widget: WidgetDescriptor = {
  id: "price-chart",
  title: "Price Chart & Annotations",
  description:
    "Primary KLineCharts candlestick canvas, backend indicator panes, live overlay, and drawing tools.",
  defaultSlot: "main",
  defaultVisible: true,
  defaultOrder: 1,
  defaultHeightPx: 500,
  minHeightPx: 340,
  maxHeightPx: 860,
  requiredData: ["candles", "evidence"],
  Component: PriceChartWidget,
};

export default widget;
