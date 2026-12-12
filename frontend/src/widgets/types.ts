import type { ComponentType } from "react";
import type { DataService } from "../api/service";
import type {
  AnalogsResponse,
  Candle,
  EvidenceResponse,
  ExplanationResponse,
  IndicatorExplanationResponse,
  IndicatorSeriesResponse,
  SymbolsAvailabilityResponse,
  Timeframe,
} from "../api/types";
import type { LiveCandleUpdate } from "../chart/binanceLive";
import type {
  ActiveDrawingTool,
  DrawingPoint,
  DrawingRecord,
} from "../drawings/types";
import type { ActiveIndicatorConfig } from "../indicators/types";
import type {
  CandlePresetDescriptor,
  CanvasThemeDescriptor,
} from "../themes/types";

export type WidgetSlot = "main" | "sidebar";

export type WidgetDataRequirement =
  | "candles"
  | "evidence"
  | "explanation"
  | "analogs"
  | "symbols"
  | "statistics"
  | "levels"
  | "bias"
  | "fractals";

export type WidgetRenderContext = {
  service: DataService;
  replayUtc?: string;
  refreshTick: number;
  symbol: string;
  timeframe: Timeframe;
  symbols: string[];
  symbolsAvailability: SymbolsAvailabilityResponse | null;
  onSelectSymbol: (symbol: string) => void;
  onSelectTimeframe: (timeframe: Timeframe) => void;
  mockEnabled: boolean;
  candles: Candle[];
  candlesLoading: boolean;
  candlesError: unknown;
  candlesAsOfUtc: string;
  onRetryMarket: () => void;
  liveBar: LiveCandleUpdate | null;
  liveActive: boolean;
  activeIndicators: ActiveIndicatorConfig[];
  indicatorSeries: IndicatorSeriesResponse | null;
  indicatorLoading: boolean;
  indicatorError: unknown;
  onRetryIndicators: () => void;
  activeDrawingTool: ActiveDrawingTool;
  onSelectDrawingTool: (tool: ActiveDrawingTool) => void;
  magnetEnabled: boolean;
  onToggleMagnet: () => void;
  activeDrawings: DrawingRecord[];
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onDrawingCreated: (created: DrawingRecord) => void;
  onDrawingMoved: (id: string, points: DrawingPoint[]) => void;
  onUpdateDrawing: (id: string, patch: Partial<DrawingRecord>) => void;
  onDeleteDrawing: (id: string) => void;
  onClearUnlockedDrawings: () => void;
  canUndoDrawing: boolean;
  canRedoDrawing: boolean;
  onUndoDrawing: () => void;
  onRedoDrawing: () => void;
  signedIn: boolean;
  accountUsername: string | null;
  drawingSaveStatus: string;
  drawingSaveBusy: boolean;
  onSaveDrawings: () => void;
  onImportDrawings: (drawings: DrawingRecord[]) => void;
  drawingImportError: string;
  onSetDrawingImportError: (msg: string) => void;
  canvasTheme: CanvasThemeDescriptor;
  candlePreset: CandlePresetDescriptor;
  evidence: EvidenceResponse | null;
  evidenceLoading: boolean;
  evidenceError: unknown;
  showZonesOnChart: boolean;
  onToggleZonesOnChart: () => void;
  analogsDetail: AnalogsResponse | null;
  analogsLoading: boolean;
  analogsError: unknown;
  onLoadAnalogs: () => void;
  explanation: ExplanationResponse | null;
  indicatorExplain: IndicatorExplanationResponse | null;
  indicatorExplainLoading: boolean;
  indicatorExplainError: unknown;
  onExplainIndicators: () => void;
  heightPx?: number;
};

export type WidgetDescriptor = {
  id: string;
  title: string;
  description: string;
  defaultSlot: WidgetSlot;
  defaultVisible: boolean;
  defaultOrder: number;
  defaultHeightPx?: number;
  minHeightPx?: number;
  maxHeightPx?: number;
  requiredData: WidgetDataRequirement[];
  Component: ComponentType<WidgetRenderContext>;
};
